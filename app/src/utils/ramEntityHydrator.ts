import type {
  EntityResponse,
  FieldItem,
  RamDirectBatchEdit,
  RamDirectBatchItemResult,
  RawEntityResponse,
  RawFieldItem,
} from "../types";
import { enrichEntity } from "./fieldMeta";

// ============================================================================
// FM27 Instant RAM-First Player Hydrator (< 20ms Editor Open, Zero Skeleton!)
// Uses exact live FM27 group/path/name strings so `stableKey` (`path::name`)
// matches full IGE 1-to-1 for seamless Vault, Auto-Freeze, and Draft upgrades.
// ============================================================================

export interface RamPlayerFieldTemplate {
  key: string;
  sectionGroup: string;
  path: string;
  name: string;
  audience: "all" | "outfield" | "gk";
}

const PATH_ABILITY = "Chỉ số > Chỉ số chính > Năng lực";
const PATH_TECH = "Chỉ số > Chỉ số chính > Chỉ số chính > Kỹ thuật";
const PATH_SET_PIECE =
  "Chỉ số > Chỉ số chính > Chỉ số chính > Kỹ thuật > Tình huống cố định";
const PATH_MENTAL = "Chỉ số > Chỉ số chính > Chỉ số chính > Tinh thần";
const PATH_PHYSICAL = "Chỉ số > Chỉ số chính > Chỉ số chính > Thể chất";
const PATH_GK = "Chỉ số > Chỉ số chính > Chỉ số chính > Thủ môn";
const PATH_POSITION = "Chỉ số > Vị trí";
const PATH_HIDDEN = "Chỉ số > Chỉ số ẩn > Chỉ số ẩn > Chung";
const PATH_REPUTATION = "Chỉ số > Chỉ số ẩn > Danh tiếng";
const PATH_FITNESS = "Chỉ số > Thể lực";

const G_PLAYER = "PlayerAttributeSections";

export const RAM_PLAYER_FIELD_TEMPLATES: readonly RamPlayerFieldTemplate[] = [
  // Ability (2)
  { key: "ca", sectionGroup: G_PLAYER, path: PATH_ABILITY, name: "Năng lực hiện tại", audience: "all" },
  { key: "pa", sectionGroup: G_PLAYER, path: PATH_ABILITY, name: "Tiềm năng", audience: "all" },

  // Positions (14) + Feet (2)
  { key: "pos_gk", sectionGroup: G_PLAYER, path: PATH_POSITION, name: "Goalkeeper", audience: "all" },
  { key: "pos_dl", sectionGroup: G_PLAYER, path: PATH_POSITION, name: "Hậu vệ trái", audience: "all" },
  { key: "pos_dc", sectionGroup: G_PLAYER, path: PATH_POSITION, name: "Hậu vệ trung tâm", audience: "all" },
  { key: "pos_dr", sectionGroup: G_PLAYER, path: PATH_POSITION, name: "Hậu vệ phải", audience: "all" },
  { key: "pos_wbl", sectionGroup: G_PLAYER, path: PATH_POSITION, name: "Hậu vệ cánh trái", audience: "all" },
  { key: "pos_wbr", sectionGroup: G_PLAYER, path: PATH_POSITION, name: "Hậu vệ cánh phải", audience: "all" },
  { key: "pos_dm", sectionGroup: G_PLAYER, path: PATH_POSITION, name: "DM", audience: "all" },
  { key: "pos_ml", sectionGroup: G_PLAYER, path: PATH_POSITION, name: "Tiền vệ trái", audience: "all" },
  { key: "pos_mc", sectionGroup: G_PLAYER, path: PATH_POSITION, name: "Tiền vệ trung tâm", audience: "all" },
  { key: "pos_mr", sectionGroup: G_PLAYER, path: PATH_POSITION, name: "Tiền vệ phải", audience: "all" },
  { key: "pos_aml", sectionGroup: G_PLAYER, path: PATH_POSITION, name: "Tiền vệ tấn công trái", audience: "all" },
  { key: "pos_amc", sectionGroup: G_PLAYER, path: PATH_POSITION, name: "Tiền vệ tấn công trung tâm", audience: "all" },
  { key: "pos_amr", sectionGroup: G_PLAYER, path: PATH_POSITION, name: "Tiền vệ tấn công phải", audience: "all" },
  { key: "pos_st", sectionGroup: G_PLAYER, path: PATH_POSITION, name: "Tiền đạo", audience: "all" },
  { key: "left_foot", sectionGroup: G_PLAYER, path: PATH_POSITION, name: "Chân trái", audience: "all" },
  { key: "right_foot", sectionGroup: G_PLAYER, path: PATH_POSITION, name: "Chân phải", audience: "all" },

  // Technical (10) — Outfield
  { key: "crossing", sectionGroup: G_PLAYER, path: PATH_TECH, name: "Tạt bóng", audience: "outfield" },
  { key: "dribbling", sectionGroup: G_PLAYER, path: PATH_TECH, name: "Rê bóng", audience: "outfield" },
  { key: "finishing", sectionGroup: G_PLAYER, path: PATH_TECH, name: "Dứt điểm", audience: "outfield" },
  { key: "first_touch", sectionGroup: G_PLAYER, path: PATH_TECH, name: "Bước một", audience: "outfield" },
  { key: "heading", sectionGroup: G_PLAYER, path: PATH_TECH, name: "Đánh đầu", audience: "outfield" },
  { key: "long_shots", sectionGroup: G_PLAYER, path: PATH_TECH, name: "Sút xa", audience: "outfield" },
  { key: "marking", sectionGroup: G_PLAYER, path: PATH_TECH, name: "Kèm người", audience: "outfield" },
  { key: "passing", sectionGroup: G_PLAYER, path: PATH_TECH, name: "Chuyền bóng", audience: "outfield" },
  { key: "tackling", sectionGroup: G_PLAYER, path: PATH_TECH, name: "Tắc bóng", audience: "outfield" },
  { key: "technique", sectionGroup: G_PLAYER, path: PATH_TECH, name: "Kỹ thuật", audience: "outfield" },

  // Set Pieces (4) — Outfield
  { key: "corners", sectionGroup: G_PLAYER, path: PATH_SET_PIECE, name: "Phạt góc", audience: "outfield" },
  { key: "free_kick_taking", sectionGroup: G_PLAYER, path: PATH_SET_PIECE, name: "Đá phạt", audience: "outfield" },
  { key: "long_throws", sectionGroup: G_PLAYER, path: PATH_SET_PIECE, name: "Ném biên", audience: "outfield" },
  { key: "penalty_taking", sectionGroup: G_PLAYER, path: PATH_SET_PIECE, name: "Đá phạt đền", audience: "outfield" },

  // Goalkeeping (13) — GK
  { key: "gk_aerial_reach", sectionGroup: G_PLAYER, path: PATH_GK, name: "Tầm với trên không", audience: "gk" },
  { key: "gk_command_of_area", sectionGroup: G_PLAYER, path: PATH_GK, name: "Chỉ huy vòng cấm", audience: "gk" },
  { key: "gk_communication", sectionGroup: G_PLAYER, path: PATH_GK, name: "Giao tiếp", audience: "gk" },
  { key: "gk_eccentricity", sectionGroup: G_PLAYER, path: PATH_GK, name: "Độ lập dị", audience: "gk" },
  { key: "gk_first_touch", sectionGroup: G_PLAYER, path: PATH_GK, name: "Bước một", audience: "gk" },
  { key: "gk_handling", sectionGroup: G_PLAYER, path: PATH_GK, name: "Bắt bóng", audience: "gk" },
  { key: "gk_kicking", sectionGroup: G_PLAYER, path: PATH_GK, name: "Phát bóng", audience: "gk" },
  { key: "gk_one_on_ones", sectionGroup: G_PLAYER, path: PATH_GK, name: "Đối mặt", audience: "gk" },
  { key: "gk_passing", sectionGroup: G_PLAYER, path: PATH_GK, name: "Chuyền bóng", audience: "gk" },
  { key: "gk_punching", sectionGroup: G_PLAYER, path: PATH_GK, name: "Đấm bóng (Xu hướng)", audience: "gk" },
  { key: "gk_reflexes", sectionGroup: G_PLAYER, path: PATH_GK, name: "Phản xạ", audience: "gk" },
  { key: "gk_rushing_out", sectionGroup: G_PLAYER, path: PATH_GK, name: "Băng ra (Xu hướng)", audience: "gk" },
  { key: "gk_throwing", sectionGroup: G_PLAYER, path: PATH_GK, name: "Ném bóng", audience: "gk" },

  // Mental (14) — All players
  { key: "aggression", sectionGroup: G_PLAYER, path: PATH_MENTAL, name: "Quyết liệt", audience: "all" },
  { key: "anticipation", sectionGroup: G_PLAYER, path: PATH_MENTAL, name: "Phán đoán", audience: "all" },
  { key: "bravery", sectionGroup: G_PLAYER, path: PATH_MENTAL, name: "Dũng cảm", audience: "all" },
  { key: "composure", sectionGroup: G_PLAYER, path: PATH_MENTAL, name: "Bình tĩnh", audience: "all" },
  { key: "concentration", sectionGroup: G_PLAYER, path: PATH_MENTAL, name: "Tập trung", audience: "all" },
  { key: "decisions", sectionGroup: G_PLAYER, path: PATH_MENTAL, name: "Ra quyết định", audience: "all" },
  { key: "determination", sectionGroup: G_PLAYER, path: PATH_MENTAL, name: "Quyết tâm", audience: "all" },
  { key: "flair", sectionGroup: G_PLAYER, path: PATH_MENTAL, name: "Ngẫu hứng", audience: "all" },
  { key: "leadership", sectionGroup: G_PLAYER, path: PATH_MENTAL, name: "Thủ lĩnh", audience: "all" },
  { key: "off_the_ball", sectionGroup: G_PLAYER, path: PATH_MENTAL, name: "Chạy chỗ", audience: "all" },
  { key: "positioning", sectionGroup: G_PLAYER, path: PATH_MENTAL, name: "Chọn vị trí", audience: "all" },
  { key: "teamwork", sectionGroup: G_PLAYER, path: PATH_MENTAL, name: "Tinh thần đồng đội", audience: "all" },
  { key: "vision", sectionGroup: G_PLAYER, path: PATH_MENTAL, name: "Tầm nhìn", audience: "all" },
  { key: "work_rate", sectionGroup: G_PLAYER, path: PATH_MENTAL, name: "Chăm chỉ", audience: "all" },

  // Physical (8) — All players
  { key: "acceleration", sectionGroup: G_PLAYER, path: PATH_PHYSICAL, name: "Tăng tốc", audience: "all" },
  { key: "agility", sectionGroup: G_PLAYER, path: PATH_PHYSICAL, name: "Linh hoạt", audience: "all" },
  { key: "balance", sectionGroup: G_PLAYER, path: PATH_PHYSICAL, name: "Thăng bằng", audience: "all" },
  { key: "jumping_reach", sectionGroup: G_PLAYER, path: PATH_PHYSICAL, name: "Khả năng bật cao", audience: "all" },
  { key: "natural_fitness", sectionGroup: G_PLAYER, path: PATH_PHYSICAL, name: "Thể lực tự nhiên", audience: "all" },
  { key: "pace", sectionGroup: G_PLAYER, path: PATH_PHYSICAL, name: "Tốc độ", audience: "all" },
  { key: "stamina", sectionGroup: G_PLAYER, path: PATH_PHYSICAL, name: "Thể lực", audience: "all" },
  { key: "strength", sectionGroup: G_PLAYER, path: PATH_PHYSICAL, name: "Sức mạnh", audience: "all" },

  // Hidden Attributes (13) — All players
  { key: "adaptability", sectionGroup: G_PLAYER, path: PATH_HIDDEN, name: "Khả năng thích nghi", audience: "all" },
  { key: "ambition", sectionGroup: G_PLAYER, path: PATH_HIDDEN, name: "Tham vọng", audience: "all" },
  { key: "loyalty", sectionGroup: G_PLAYER, path: PATH_HIDDEN, name: "Lòng trung thành", audience: "all" },
  { key: "pressure", sectionGroup: G_PLAYER, path: PATH_HIDDEN, name: "Áp lực", audience: "all" },
  { key: "professionalism", sectionGroup: G_PLAYER, path: PATH_HIDDEN, name: "Sự chuyên nghiệp", audience: "all" },
  { key: "sportsmanship", sectionGroup: G_PLAYER, path: PATH_HIDDEN, name: "Tinh thần thể thao", audience: "all" },
  { key: "temperament", sectionGroup: G_PLAYER, path: PATH_HIDDEN, name: "Khí chất", audience: "all" },
  { key: "controversy", sectionGroup: G_PLAYER, path: PATH_HIDDEN, name: "Gây tranh cãi", audience: "all" },
  { key: "consistency", sectionGroup: G_PLAYER, path: PATH_HIDDEN, name: "Sự ổn định", audience: "all" },
  { key: "important_matches", sectionGroup: G_PLAYER, path: PATH_HIDDEN, name: "Các trận cầu quan trọng", audience: "all" },
  { key: "injury_proneness", sectionGroup: G_PLAYER, path: PATH_HIDDEN, name: "Khả năng chấn thương", audience: "all" },
  { key: "dirtiness", sectionGroup: G_PLAYER, path: PATH_HIDDEN, name: "Độ chơi bẩn", audience: "all" },
  { key: "versatility", sectionGroup: G_PLAYER, path: PATH_HIDDEN, name: "Đa năng", audience: "all" },

  // Reputation (3) — All players
  { key: "home_rep", sectionGroup: G_PLAYER, path: PATH_REPUTATION, name: "Danh tiếng trong nước", audience: "all" },
  { key: "current_rep", sectionGroup: G_PLAYER, path: PATH_REPUTATION, name: "Danh tiếng hiện tại", audience: "all" },
  { key: "world_rep", sectionGroup: G_PLAYER, path: PATH_REPUTATION, name: "Danh tiếng thế giới", audience: "all" },

  // Fitness (4) — All players
  { key: "condition", sectionGroup: G_PLAYER, path: PATH_FITNESS, name: "Thể trạng chung", audience: "all" },
  { key: "sharpness", sectionGroup: G_PLAYER, path: PATH_FITNESS, name: "Độ sắc bén", audience: "all" },
  { key: "fatigue", sectionGroup: G_PLAYER, path: PATH_FITNESS, name: "Mệt mỏi", audience: "all" },
  { key: "morale", sectionGroup: G_PLAYER, path: PATH_FITNESS, name: "Tinh thần", audience: "all" },
];

export const RAM_FAST_ID_PREFIX = "ram_fast_";

export function isRamFastFieldId(id: string | undefined | null): boolean {
  return typeof id === "string" && id.startsWith(RAM_FAST_ID_PREFIX);
}

export function buildRamPlayerReadRequests(
  uid: number,
  refKey: string
): RamDirectBatchEdit[] {
  const cleanUid = Math.trunc(uid);
  return RAM_PLAYER_FIELD_TEMPLATES.map((tpl) => ({
    key: tpl.key,
    refKey,
    uid: cleanUid,
    sectionGroup: tpl.sectionGroup,
    path: tpl.path,
    name: tpl.name,
    value: "",
    mode: "read",
  }));
}

export function assembleRamFastPlayerEntity(params: {
  uid: number;
  refKey: string;
  name: string;
  results: readonly RamDirectBatchItemResult[];
}): EntityResponse | null {
  const { uid, refKey, name, results } = params;
  if (!Array.isArray(results) || results.length === 0) return null;

  const byKey = new Map<string, { value: string; displayValue: string }>();
  for (const r of results) {
    if (r && r.ok && typeof r.key === "string" && typeof r.value === "string" && r.value !== "") {
      byKey.set(r.key, {
        value: r.value,
        displayValue: typeof r.displayValue === "string" && r.displayValue ? r.displayValue : r.value,
      });
    }
  }

  // Must have valid player attributes (rejects non-player Staff/Managers cleanly!)
  const caRes = byKey.get("ca");
  const paRes = byKey.get("pa");
  const caNum = caRes ? parseInt(caRes.value, 10) : 0;
  const paNum = paRes ? parseInt(paRes.value, 10) : 0;
  if (!caRes || !Number.isFinite(caNum) || caNum <= 0 || byKey.size < 20) {
    return null;
  }

  const gkRating = parseInt(byKey.get("pos_gk")?.value ?? "1", 10) || 1;
  const isGk = gkRating >= 15;

  const rawFields: RawFieldItem[] = [];
  for (const tpl of RAM_PLAYER_FIELD_TEMPLATES) {
    if (tpl.audience === "gk" && !isGk) continue;
    if (tpl.audience === "outfield" && isGk) continue;
    const hit = byKey.get(tpl.key);
    if (!hit) continue;
    rawFields.push({
      id: `${RAM_FAST_ID_PREFIX}${Math.trunc(uid)}_${tpl.key}`,
      group: "Sections",
      path: tpl.path,
      name: tpl.name,
      kind: "number",
      value: hit.value,
      displayValue: hit.displayValue,
      isReadOnly: false,
    });
  }

  if (rawFields.length < 20) return null;

  const rawEntity: RawEntityResponse = {
    kind: "person",
    refKey,
    uid: Math.trunc(uid),
    name: name || `UID #${Math.trunc(uid)}`,
    isPlayer: true,
    ca: caNum,
    pa: Number.isFinite(paNum) && paNum > 0 ? paNum : undefined,
    fields: rawFields,
    tables: [],
  };

  return enrichEntity(rawEntity);
}

/**
 * Remap any unsaved user drafts from a previous EntityResponse (such as a 15ms RAM-fast preview)
 * onto the newly arrived full IGE EntityResponse by matching `stableKey` (`path::name`).
 */
export function remapDraftsByStableKey(
  prevEntity: EntityResponse | null,
  nextEntity: EntityResponse,
  prevDrafts: Record<string, string>
): Record<string, string> {
  const entries = Object.entries(prevDrafts);
  if (!prevEntity || entries.length === 0) return {};

  const prevById = new Map<string, FieldItem>();
  for (const f of prevEntity.fields) {
    prevById.set(f.id, f);
  }

  const nextByStable = new Map<string, FieldItem>();
  for (const f of nextEntity.fields) {
    if (!nextByStable.has(f.stableKey)) {
      nextByStable.set(f.stableKey, f);
    }
  }

  const nextDrafts: Record<string, string> = {};
  for (const [oldId, draftVal] of entries) {
    const oldField = prevById.get(oldId);
    if (!oldField) continue;
    const matchedNext = nextByStable.get(oldField.stableKey);
    if (matchedNext && !matchedNext.isReadOnly && draftVal !== matchedNext.value) {
      nextDrafts[matchedNext.id] = draftVal;
    }
  }
  return nextDrafts;
}

/**
 * Overlay fresh 15ms RAM read results onto an already-cached EntityResponse so cached
 * players open in 0ms while keeping CA/PA/attributes/positions/hidden 100% live-fresh.
 */
export function applyRamReadOverlay(
  entity: EntityResponse,
  results: readonly RamDirectBatchItemResult[]
): EntityResponse {
  if (!Array.isArray(results) || results.length === 0) return entity;

  const byFieldId = new Map<string, { value: string; displayValue: string }>();
  for (const r of results) {
    if (r && r.ok && typeof r.key === "string" && typeof r.value === "string" && r.value !== "") {
      byFieldId.set(r.key, {
        value: r.value,
        displayValue: typeof r.displayValue === "string" && r.displayValue ? r.displayValue : r.value,
      });
    }
  }
  if (byFieldId.size === 0) return entity;

  let changed = false;
  const nextFields = entity.fields.map((f) => {
    const hit = byFieldId.get(f.id);
    if (!hit || hit.value === f.value) return f;
    changed = true;
    return {
      ...f,
      value: hit.value,
      displayValue: hit.displayValue,
    };
  });

  if (!changed) return entity;
  return {
    ...entity,
    fields: nextFields,
  };
}
