import { describe, expect, it } from "vitest";
import type { FieldItem } from "../../types";
import {
  FM27_ATTR_NAME_MATCHERS,
  FM27_IP_ROLE_BY_CODE,
  FM27_IP_ROLE_BY_ID,
  FM27_IP_ROLES,
  FM27_IP_ROLES_BY_POSITION,
  FM27_OOP_ROLE_BY_ID,
  FM27_OOP_ROLES,
  FM27_OOP_ROLES_BY_POSITION,
  getFm27IpCodesForPosition,
  matchNormalizedAttrName,
  type AttrKey,
  type EditorPositionCode,
  type PlayerAttrs,
} from "../fm27Roles";
import {
  computeRoleHighlightFit,
  EDITOR_OOP_ROLE_PROFILES,
  EDITOR_POSITIONS,
  EDITOR_ROLE_PROFILES,
  findRoleProfileForHeroLabel,
  getRolesForPosition,
  pickBestRoleForPosition,
  rankRolesForPosition,
} from "../roleAttributes";
import {
  decodeFmPositionMask,
  extractLiveLineupFromGrid,
  extractRoleLabelFromGridTexts,
  FORMATIONS,
  getRolesForSlot,
  mapLiveRoleTextToRoleId,
  scorePlayerForRole,
  TACTICAL_ROLES,
  type TacticalPlayer,
} from "../tacticalFit";
import {
  ROLES_BY_GROUP,
  suggestTraitsForPlayer,
  TRAIT_LABELS,
  TRAIT_ROLE_CATALOG,
  type TraitRoleGroup,
} from "../traitSuggestions";
import { estimateAttributeLoad } from "../fieldMeta";
import { RAM_PLAYER_FIELD_TEMPLATES } from "../ramEntityHydrator";
import { normalizeSearch } from "../text";

const ALL_POSITIONS: readonly EditorPositionCode[] = [
  "GK", "CB", "FB", "WB", "DM", "CM", "WM", "CAM", "W", "ST",
];

const POSITION_TO_FM_MASK: Record<EditorPositionCode, number> = {
  GK: 0x1,
  CB: 0x100010,
  FB: 0x4,
  WB: 0x20,
  DM: 0x80,
  CM: 0x400,
  WM: 0x100,
  CAM: 0x2000,
  W: 0x800,
  ST: 0x4000,
};

const POSITION_TO_RAM_KEY: Record<EditorPositionCode, string> = {
  GK: "pos_gk",
  CB: "pos_dc",
  FB: "pos_dr",
  WB: "pos_wbr",
  DM: "pos_dm",
  CM: "pos_mc",
  WM: "pos_mr",
  CAM: "pos_amc",
  W: "pos_amr",
  ST: "pos_st",
};

const POSITION_TO_TRAIT_GROUP: Record<EditorPositionCode, TraitRoleGroup> = {
  GK: "GK",
  CB: "CB",
  FB: "FB",
  WB: "WB",
  DM: "DM",
  CM: "CM",
  WM: "WM",
  CAM: "AM",
  W: "W",
  ST: "ST",
};

const EXPECTED_FM27_IP_IDS = [
  "Goalkeeper", "BallPlayingGoalkeeper", "NoNonsenseGoalkeeper",
  "CentreBack", "BallPlayingCentreBack", "NoNonsenseCentreBack",
  "AdvancedCentreBack", "WideCentreBack", "OverlappingCentreBack",
  "FullBack", "WingBack", "AdvancedWingBack",
  "InsideFullBack", "InsideWingBack", "PlaymakingWingBack",
  "DefensiveMidfielder", "DeepLyingPlaymaker", "HalfBack",
  "BoxToBoxMidfielder", "BoxToBoxPlaymaker",
  "CentralMidfielder", "MidfieldPlaymaker", "ChannelMidfielder", "WideCentralMidfielder",
  "WideMidfielder", "Winger", "InsideWinger", "PlaymakingWinger",
  "InsideForward", "WideForward",
  "AttackingMidfielder", "AdvancedPlaymaker", "FreeRole", "SecondStriker",
  "CentreForward", "Poacher", "TargetForward", "ChannelForward",
  "FalseNine", "DeepLyingForward",
] as const;

const EXPECTED_FM27_OOP_IDS = [
  "OPGoalkeeper", "OPSweeperKeeper", "OPLineKeeper",
  "OPCentreBack", "OPStoppingCentreBack", "OPCoveringCentreBack",
  "OPWideCentreBack", "OPStoppingWideCentreBack", "OPCoveringWideCentreBack",
  "OPFullBack", "OPPressingFullBack", "OPHoldingFullBack",
  "OPWingBack", "OPPressingWingBack", "OPHoldingWingBack",
  "OPDefensiveMidfielder", "OPDroppingDefensiveMidfielder", "OPPressingDefensiveMidfielder",
  "OPScreeningDefensiveMidfielder", "OPWideCoverDefensiveMidfielder",
  "OPCentralMidfielder", "OPPressingCentralMidfielder", "OPScreeningCentralMidfielder",
  "OPWideCoverCentralMidfielder",
  "OPWideMidfielder", "OPTrackingWideMidfielder", "OPWideOutletWideMidfielder",
  "OPAttackingMidfielder", "OPTrackingAttackingMidfielder",
  "OPCentralOutletAttackingMidfielder", "OPSplittingOutletAttackingMidfielder",
  "OPWinger", "OPTrackingWinger", "OPInsideOutletWinger", "OPWideOutletWinger",
  "OPCentreForward", "OPTrackingCentreForward",
  "OPCentralOutletCentreForward", "OPSplittingOutletCentreForward",
] as const;

const REMOVED_FM24_ROLE_RX =
  /\b(Mezzala|Libero|Enganche|Regista|Carrilero|Trequartista|Raumdeuter|Segundo Volante|Complete Forward|Pressing Forward|Advanced Forward|Ball-Winning Midfielder|Anchor|Complete Wing-Back|Wide Playmaker|Wide Target Forward|Defensive Winger|No-Nonsense Full-Back)\b/i;

function makeAllAttrs(val = 14): PlayerAttrs {
  const attrs = {} as PlayerAttrs;
  for (const key of Object.keys(FM27_ATTR_NAME_MATCHERS) as AttrKey[]) {
    attrs[key] = val;
  }
  return attrs;
}

function makePlayerFields(
  pos: EditorPositionCode,
  boostAttrs: readonly AttrKey[] = []
): FieldItem[] {
  const isGk = pos === "GK";
  const naturalRamKey = POSITION_TO_RAM_KEY[pos];
  const boostSet = new Set(boostAttrs);
  const fields: FieldItem[] = [];
  let idx = 0;

  for (const tpl of RAM_PLAYER_FIELD_TEMPLATES) {
    if (isGk && tpl.audience === "outfield") continue;
    if (!isGk && tpl.audience === "gk") continue;
    idx += 1;

    let val = "12";
    if (tpl.key === "ca") val = "160";
    else if (tpl.key === "pa") val = "175";
    else if (tpl.key.startsWith("pos_")) val = tpl.key === naturalRamKey ? "20" : "1";
    else if (tpl.key === "left_foot") val = "14";
    else if (tpl.key === "right_foot") val = "20";
    else {
      const matched = matchNormalizedAttrName(normalizeSearch(tpl.name));
      if (matched && boostSet.has(matched)) val = "18";
    }

    fields.push({
      id: `f_${idx}`,
      stableKey: `${tpl.path}::${tpl.name}`,
      group: tpl.sectionGroup,
      path: tpl.path,
      name: tpl.name,
      kind: "number",
      value: val,
      displayValue: val,
      isReadOnly: false,
      semanticType: "attr20",
      min: 1,
      max: 20,
    });
  }

  for (const [, labels] of Object.entries(TRAIT_LABELS)) {
    idx += 1;
    fields.push({
      id: `t_${idx}`,
      stableKey: `Thuộc tính > Đặc điểm cầu thủ::${labels[0]}`,
      group: "PlayerAttributeSections",
      path: "Thuộc tính > Đặc điểm cầu thủ",
      name: labels[0],
      kind: "boolean",
      value: "false",
      displayValue: "false",
      isReadOnly: false,
      semanticType: "boolean",
    });
  }

  return fields;
}

describe("FM27 Exhaustive 79-Role Coverage (40 In-Possession + 39 Out-of-Possession)", () => {
  it("matches the exact 40 IP + 39 OOP FM27 game catalog with zero duplicates and zero legacy FM24 roles", () => {
    expect(FM27_IP_ROLES).toHaveLength(40);
    expect(FM27_OOP_ROLES).toHaveLength(39);

    expect(new Set(FM27_IP_ROLES.map((r) => r.id))).toEqual(new Set(EXPECTED_FM27_IP_IDS));
    expect(new Set(FM27_OOP_ROLES.map((r) => r.id))).toEqual(new Set(EXPECTED_FM27_OOP_IDS));

    // Unique IP codes and names
    expect(new Set(FM27_IP_ROLES.map((r) => r.code)).size).toBe(40);
    expect(new Set(FM27_IP_ROLES.map((r) => r.nameEn.toLowerCase())).size).toBe(40);
    expect(new Set(FM27_IP_ROLES.map((r) => r.nameVi.toLowerCase())).size).toBe(40);

    // Unique OOP names
    expect(new Set(FM27_OOP_ROLES.map((r) => r.nameEn.toLowerCase())).size).toBe(39);
    expect(new Set(FM27_OOP_ROLES.map((r) => r.nameVi.toLowerCase())).size).toBe(39);

    // Zero legacy FM24 role names anywhere in IP or OOP catalogs
    for (const r of [...FM27_IP_ROLES, ...FM27_OOP_ROLES]) {
      expect(r.nameEn, `Legacy name in ${r.id}`).not.toMatch(REMOVED_FM24_ROLE_RX);
      expect(r.nameVi, `Legacy name in ${r.id}`).not.toMatch(REMOVED_FM24_ROLE_RX);
      expect(r.keyAttrs.length, `keyAttrs empty for ${r.id}`).toBeGreaterThanOrEqual(4);
      const keySet = new Set(r.keyAttrs);
      for (const p of r.preferredAttrs) {
        expect(keySet.has(p), `Overlap attr ${p} in ${r.id}`).toBe(false);
      }
    }

    // Sweeper Keeper exists ONLY in OOP, never in IP
    expect(FM27_IP_ROLES.some((r) => /sweeper keeper/i.test(r.nameEn))).toBe(false);
    expect(FM27_OOP_ROLE_BY_ID.OPSweeperKeeper.nameEn).toBe("Sweeper Keeper");
  });

  it("covers all 40 IP roles in TACTICAL_ROLES, live role mapping (EN & VI), FM bitmasks, and scoring", () => {
    expect(Object.keys(TACTICAL_ROLES)).toHaveLength(40);

    // Helper: 6 padding teammates on non-colliding positions so extractLiveLineupFromGrid >= 7 starters
    const padTeammates = (excludeMask: number) =>
      [0x1, 0x4, 0x8, 0x100010, 0x200010, 0x80, 0x400, 0x4000]
        .filter((m) => m !== excludeMask)
        .slice(0, 6)
        .map((mask, i) => ({
          uid: 900 + i,
          name: `Pad ${i}`,
          score: 7.5,
          position: mask,
          text: "",
        }));

    for (const role of FM27_IP_ROLES) {
      expect(FM27_IP_ROLE_BY_ID[role.id]).toBe(role);
      expect(FM27_IP_ROLE_BY_CODE[role.code]).toBe(role);

      // 1. TACTICAL_ROLES entry exists and has valid weights
      const tac = TACTICAL_ROLES[role.code];
      expect(tac, `Missing TACTICAL_ROLES[${role.code}]`).toBeDefined();
      expect(tac.nameEn).toBe(role.nameEn);
      expect(tac.nameVi).toBe(role.nameVi);
      expect(Object.keys(tac.weights).length).toBeGreaterThanOrEqual(4);

      // 2. Reachable via getFm27IpCodesForPosition & decodeFmPositionMask for every allowed position
      expect(role.positions.length).toBeGreaterThanOrEqual(1);
      for (const pos of role.positions) {
        const codes = getFm27IpCodesForPosition(pos);
        expect(codes, `${role.code} missing in position ${pos}`).toContain(role.code);

        const mask = POSITION_TO_FM_MASK[pos];
        const decoded = decodeFmPositionMask(mask);
        expect(decoded, `decodeFmPositionMask failed for ${pos}`).not.toBeNull();
        expect(
          decoded!.allowedRoles,
          `${role.code} missing in decodeFmPositionMask(${pos})`
        ).toContain(role.code);

        // 3. Exact 1-to-1 live role text mapping in BOTH English and Vietnamese!
        const fallback = decoded!.allowedRoles.find((c) => c !== role.code) ?? decoded!.defaultRole;
        expect(
          mapLiveRoleTextToRoleId(role.nameEn, decoded!.allowedRoles, fallback),
          `EN live mapping failed for ${role.code} (${role.nameEn}) at ${pos}`
        ).toBe(role.code);
        expect(
          mapLiveRoleTextToRoleId(role.nameVi, decoded!.allowedRoles, fallback),
          `VI live mapping failed for ${role.code} (${role.nameVi}) at ${pos}`
        ).toBe(role.code);

        // 4. Live grid extraction parses every IP role cleanly
        const live = extractLiveLineupFromGrid(
          [
            {
              col: 2,
              row: 2,
              rating: 5,
              score: 8,
              secondary: null,
              flag: false,
              summary: "",
              players: [
                {
                  uid: 500,
                  name: "Target Player",
                  score: 8.5,
                  position: mask,
                  text: `Target Player phù hợp với vai trò ${role.nameEn} và rất thích hợp.`,
                },
                ...padTeammates(mask),
              ],
            },
          ],
          "4-2-3-1"
        );
        const extracted = live?.starters.find((s) => s.uid === 500);
        expect(extracted?.inferredRoleId, `Grid extract failed for ${role.code} @ ${pos}`).toBe(
          role.code
        );
      }

      // 5. Tactical fit scoring works cleanly for every IP role
      const boosted = makeAllAttrs(12);
      for (const k of role.preferredAttrs) boosted[k] = 15;
      for (const k of role.keyAttrs) boosted[k] = 19;
      const isGk = role.positions.includes("GK");
      const mockPlayer: TacticalPlayer = {
        refKey: `p_${role.code}`,
        uid: 1,
        name: `Test ${role.code}`,
        age: 24,
        position: tac.compatiblePositions[0],
        positions: [...tac.compatiblePositions],
        positionRatings: Object.fromEntries(tac.compatiblePositions.map((p) => [p, 20])),
        isGoalkeeper: isGk,
        ca: 165,
        pa: 175,
        condition: 98,
        sharpness: 98,
        injured: false,
        suspended: false,
        shirtNumber: 10,
        attrs: boosted,
        hasFullAttrs: true,
      };
      const fit = scorePlayerForRole(mockPlayer, role.code, tac.compatiblePositions[0]);
      expect(fit.score, `Low fit score for tailored ${role.code}`).toBeGreaterThanOrEqual(80);
      expect(fit.score).toBeLessThanOrEqual(100);
    }

    // 6. Every preset formation's slots only reference valid FM27 IP roles
    for (const [fId, formation] of Object.entries(FORMATIONS)) {
      expect(formation.slots, `Formation ${fId} must have 11 slots`).toHaveLength(11);
      for (const slot of formation.slots) {
        const slotRoles = getRolesForSlot(slot);
        expect(slotRoles.length, `No roles for ${fId}.${slot.id}`).toBeGreaterThanOrEqual(3);
        expect(slot.allowedRoles).toContain(slot.defaultRole);
        for (const code of slot.allowedRoles) {
          expect(TACTICAL_ROLES[code], `Invalid role ${code} in ${fId}.${slot.id}`).toBeDefined();
        }
      }
    }
  });

  it("covers all 40 IP + 39 OOP roles in Player Editor highlighting, ranking, and Hero Top Role lookup", () => {
    expect(EDITOR_POSITIONS).toHaveLength(10);

    // Every IP role × every eligible position has an Editor profile & works end-to-end
    const coveredIpIds = new Set<string>();
    for (const pos of ALL_POSITIONS) {
      const ipProfiles = getRolesForPosition(pos, "ip");
      const nonOverview = ipProfiles.filter((p) => !p.id.endsWith("_overview"));
      expect(nonOverview.length).toBe(FM27_IP_ROLES_BY_POSITION[pos].length);

      for (const profile of nonOverview) {
        expect(profile.phase).toBe("ip");
        expect(profile.fm27RoleId).toBeDefined();
        coveredIpIds.add(profile.fm27RoleId!);

        const fields = makePlayerFields(pos, profile.keyAttrs);
        const fit = computeRoleHighlightFit(fields, (f) => f.value, profile);
        expect(fit.matchedKey, `Unmatched key attrs for IP ${profile.id}`).toBe(
          profile.keyAttrs.length
        );
        expect(fit.keyAvg, `Unexpected keyAvg for IP ${profile.id}`).toBe(18);
        expect(fit.score, `Low tailored fit for IP ${profile.id}`).toBeGreaterThanOrEqual(70);

        // Hero Top Role click-jump resolves cleanly back to this exact profile!
        const jumped = findRoleProfileForHeroLabel(profile.nameEn, pos);
        expect(jumped?.id, `Hero jump failed for ${profile.nameEn} @ ${pos}`).toBe(profile.id);
        expect(jumped?.phase).toBe("ip");
      }

      const fields = makePlayerFields(pos);
      const rankedIp = rankRolesForPosition(pos, fields, (f) => f.value, "ip");
      expect(rankedIp).toHaveLength(ipProfiles.length);
      expect(rankedIp[0].isBestMatch).toBe(true);
      expect(pickBestRoleForPosition(pos, fields, (f) => f.value, "ip").phase).toBe("ip");
    }
    expect(coveredIpIds.size).toBe(40);
    expect(EDITOR_ROLE_PROFILES.filter((p) => !p.id.endsWith("_overview")).length).toBe(49);

    // Every OOP role × its position has an Editor OOP profile & works end-to-end
    const coveredOopIds = new Set<string>();
    for (const pos of ALL_POSITIONS) {
      const oopProfiles = getRolesForPosition(pos, "oop");
      const nonOverview = oopProfiles.filter((p) => !p.id.endsWith("_overview"));
      expect(nonOverview.length).toBe(FM27_OOP_ROLES_BY_POSITION[pos].length);

      for (const profile of nonOverview) {
        expect(profile.phase).toBe("oop");
        expect(profile.fm27RoleId).toBeDefined();
        coveredOopIds.add(profile.fm27RoleId!);

        const fields = makePlayerFields(pos, profile.keyAttrs);
        const fit = computeRoleHighlightFit(fields, (f) => f.value, profile);
        expect(fit.matchedKey, `Unmatched key attrs for OOP ${profile.id}`).toBe(
          profile.keyAttrs.length
        );
        expect(fit.keyAvg, `Unexpected keyAvg for OOP ${profile.id}`).toBe(18);
        expect(fit.score, `Low tailored fit for OOP ${profile.id}`).toBeGreaterThanOrEqual(70);
      }

      const fields = makePlayerFields(pos);
      const rankedOop = rankRolesForPosition(pos, fields, (f) => f.value, "oop");
      expect(rankedOop).toHaveLength(oopProfiles.length);
      expect(rankedOop[0].isBestMatch).toBe(true);
      expect(pickBestRoleForPosition(pos, fields, (f) => f.value, "oop").phase).toBe("oop");
    }
    expect(coveredOopIds.size).toBe(39);
    expect(EDITOR_OOP_ROLE_PROFILES.filter((p) => !p.id.endsWith("_overview")).length).toBe(39);
  });

  it("covers all 40 IP roles in Trait Suggestions and Hero Top Role scoring", () => {
    expect(Object.keys(TRAIT_ROLE_CATALOG)).toHaveLength(40);

    for (const role of FM27_IP_ROLES) {
      const def = TRAIT_ROLE_CATALOG[role.id];
      expect(def, `Missing TRAIT_ROLE_CATALOG[${role.id}]`).toBeDefined();

      // Verify reachable in ROLES_BY_GROUP for every eligible position
      for (const pos of role.positions) {
        const group = POSITION_TO_TRAIT_GROUP[pos];
        expect(
          ROLES_BY_GROUP[group],
          `Trait role ${role.id} missing in ROLES_BY_GROUP[${group}]`
        ).toContain(role.id);

        // Run suggestTraitsForPlayer for this exact role & position
        const isGk = pos === "GK";
        const fields = makePlayerFields(pos, role.keyAttrs);
        const res = suggestTraitsForPlayer(fields, {
          getValue: (f) => f.value,
          roleId: role.id,
          isGk,
        });
        expect(res.selectedRole?.id, `Trait selection failed for ${role.id} @ ${pos}`).toBe(
          role.id
        );
        expect(res.selectedRole?.fit, `Missing trait fit for ${role.id} @ ${pos}`).not.toBeNull();
        expect(res.selectedRole!.fit!).toBeGreaterThanOrEqual(65);

        // Verify estimateAttributeLoad never returns legacy FM24 role labels
        const load = estimateAttributeLoad(fields, (f) => f.value);
        expect(load.topRoles.length).toBeGreaterThan(0);
        for (const top of load.topRoles) {
          expect(top.role).not.toMatch(REMOVED_FM24_ROLE_RX);
          expect(FM27_IP_ROLES.some((r) => r.nameEn === top.role)).toBe(true);
        }
      }
    }
  });

  it("ignores generic FM27 warning sentences like 'vai trò và nhiệm vụ hiện tại' when extracting live role labels", () => {
    const dalotTexts = [
      "Diogo Dalot sẽ tìm cách bó vào trong và tác động đến lối chơi ở những vị trí trung tâm hơn.",
      "Diogo Dalot rất phù hợp với vai trò và nhiệm vụ hiện tại nhưng, do thiếu sự hỗ trợ từ phần còn lại của đội, có khả năng sẽ gặp một số vấn đề.",
      "Diogo Dalot phụ trách khu vực này trên sân và vừa phù hợp với vai trò Playmaking Wing-Back vừa phù hợp cho trận đấu tới của chúng ta.",
    ];
    const label = extractRoleLabelFromGridTexts(dalotTexts);
    expect(label).toBe("Playmaking Wing-Back");
    expect(mapLiveRoleTextToRoleId(label, ["FB", "IFB", "WB", "IWB", "PWB"], "FB")).toBe("PWB");

    const cunhaOopTexts = [
      "Matheus Cunha cung cấp khả năng phòng ngự đáng tin cậy nhưng không thường xuyên ở khu vực này khi được bố trí ở vị trí Wide Midfielder.",
    ];
    expect(extractRoleLabelFromGridTexts(cunhaOopTexts)).toBe("Wide Midfielder");
  });
});
