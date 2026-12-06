import type {
  FieldItem,
  PresetCategory,
  PresetEntry,
  PresetItem,
} from "../types";
import { normalizeSearch } from "./text";

/**
 * Normalize any user/imported preset category string into one of the canonical
 * PresetCategory values (`Player`, `Club`, `Staff`, `Competition`, `Nation`).
 */
export function normalizePresetCategory(raw: unknown): PresetCategory {
  if (typeof raw !== "string") return "Player";
  const norm = normalizeSearch(raw);
  if (!norm) return "Player";

  if (
    norm === "player" ||
    norm === "cau thu" ||
    norm === "goalkeeper" ||
    norm === "gk" ||
    norm === "thu mon" ||
    norm === "outfield"
  ) {
    return "Player";
  }

  if (
    norm === "club" ||
    norm === "clb" ||
    norm === "cau lac bo" ||
    norm === "team" ||
    norm === "doi bong"
  ) {
    return "Club";
  }

  if (
    norm === "staff" ||
    norm === "coach" ||
    norm === "manager" ||
    norm === "hlv" ||
    norm === "hlv/ns" ||
    norm === "nhan vien" ||
    norm === "nonplayer" ||
    norm === "non_player" ||
    norm === "non player"
  ) {
    return "Staff";
  }

  if (
    norm === "comp" ||
    norm === "competition" ||
    norm === "league" ||
    norm === "cup" ||
    norm === "giai dau" ||
    norm === "tournament"
  ) {
    return "Competition";
  }

  if (
    norm === "nation" ||
    norm === "national_team" ||
    norm === "national team" ||
    norm === "quoc gia" ||
    norm === "doi tuyen" ||
    norm === "dtqg" ||
    norm === "country"
  ) {
    return "Nation";
  }

  return "Player";
}

function buildPreset(spec: {
  id: string;
  name: string;
  category: PresetCategory;
  description: string;
  entries: PresetEntry[];
}): PresetItem {
  const values: Record<string, string | number | boolean> = {};
  for (const e of spec.entries) {
    // Only populate path-unscoped entries in legacy `values` map to avoid ambiguous collisions
    if (!e.path && values[e.name] === undefined) {
      values[e.name] = e.value;
    }
  }
  return {
    id: spec.id,
    name: spec.name,
    category: spec.category,
    description: spec.description,
    values,
    entries: spec.entries,
    builtIn: true,
    created_at: "2026-01-01T00:00:00.000Z",
  };
}

function bilingual(
  names: string[],
  value: string,
  path?: string
): PresetEntry[] {
  return names.map((name) => (path ? { path, name, value } : { name, value }));
}

export const BUILT_IN_PRESETS: PresetItem[] = [
  // ==================== PLAYER PRESETS ====================
  buildPreset({
    id: "builtin_player_superstar_195_200",
    name: "Siêu sao 195/200",
    category: "Player",
    description:
      "Nâng CA 195 / PA 200, toàn bộ chỉ số cốt lõi đẳng cấp Quả Bóng Vàng và xóa chỉ số ẩn tiêu cực.",
    entries: [
      ...bilingual(["Năng lực hiện tại", "Current Ability"], "195"),
      ...bilingual(["Tiềm năng", "Potential Ability"], "200"),
      // Technical
      ...bilingual(["Kỹ thuật", "Technique"], "19"),
      ...bilingual(["Bước một", "First Touch"], "19"),
      ...bilingual(["Chuyền bóng", "Passing"], "19"),
      ...bilingual(["Rê bóng", "Dribbling"], "19"),
      ...bilingual(["Dứt điểm", "Finishing"], "19"),
      ...bilingual(["Tạt bóng", "Crossing"], "18"),
      ...bilingual(["Sút xa", "Long Shots"], "18"),
      ...bilingual(["Đá phạt", "Free Kick Taking"], "18"),
      ...bilingual(["Đá phạt đền", "Phạt đền", "Penalty Taking"], "19"),
      ...bilingual(["Phạt góc", "Corners"], "18"),
      ...bilingual(["Đánh đầu", "Heading"], "17"),
      ...bilingual(["Tắc bóng", "Xoạc bóng", "Tackling"], "17"),
      ...bilingual(["Kèm người", "Marking"], "17"),
      // Goalkeeping (applied only if entity has GK attributes)
      ...bilingual(["Phản xạ", "Reflexes"], "19"),
      ...bilingual(["Bắt bóng", "Handling"], "19"),
      ...bilingual(["Chỉ huy vòng cấm", "Command of Area"], "19"),
      ...bilingual(["Giao tiếp", "Communication"], "19"),
      ...bilingual(["Phát bóng", "Kicking"], "19"),
      ...bilingual(["Đối mặt", "1 đối 1", "Một đối một", "One on Ones"], "19"),
      ...bilingual(["Tầm với trên không", "Xử lý bóng bổng", "Aerial Reach"], "19"),
      ...bilingual(["Ném bóng", "Throwing"], "19"),
      // Mental
      ...bilingual(["Bình tĩnh", "Composure"], "19"),
      ...bilingual(["Ra quyết định", "Quyết định", "Decisions"], "19"),
      ...bilingual(["Quyết tâm", "Determination"], "20"),
      ...bilingual(["Phán đoán", "Anticipation"], "19"),
      ...bilingual(["Tầm nhìn", "Vision"], "19"),
      ...bilingual(["Tập trung", "Concentration"], "19"),
      ...bilingual(["Chạy chỗ", "Di chuyển không bóng", "Off the Ball"], "19"),
      ...bilingual(["Chọn vị trí", "Positioning"], "18"),
      ...bilingual(["Tinh thần đồng đội", "Đồng đội", "Teamwork"], "19"),
      ...bilingual(["Chăm chỉ", "Năng nổ", "Cần cù", "Work Rate"], "19"),
      ...bilingual(["Dũng cảm", "Bravery"], "18"),
      ...bilingual(["Thủ lĩnh", "Lãnh đạo", "Leadership"], "18"),
      ...bilingual(["Ngẫu hứng", "Đột biến", "Flair"], "19"),
      // Physical (Stamina strictly scoped to Thể chất / Physical so it never collides with Staff Huấn luyện :: Thể lực)
      ...bilingual(["Tốc độ", "Pace"], "19"),
      ...bilingual(["Tăng tốc", "Acceleration"], "19"),
      ...bilingual(["Linh hoạt", "Agility"], "19"),
      ...bilingual(["Thăng bằng", "Balance"], "19"),
      ...bilingual(["Thể lực", "Sức bền"], "19", "Thể chất"),
      ...bilingual(["Stamina"], "19", "Physical"),
      ...bilingual(["Sức mạnh", "Strength"], "18"),
      ...bilingual(["Khả năng bật cao", "Bật cao", "Jumping Reach"], "18"),
      ...bilingual(["Thể lực tự nhiên", "Thể trạng tự nhiên", "Natural Fitness"], "20"),
      // Hidden
      ...bilingual(["Sự ổn định", "Ổn định", "Consistency"], "19"),
      ...bilingual(["Các trận cầu quan trọng", "Trận đấu lớn", "Important Matches"], "19"),
      ...bilingual(["Sự chuyên nghiệp", "Chuyên nghiệp", "Professionalism"], "19"),
      ...bilingual(["Tham vọng", "Ambition"], "19"),
      ...bilingual(["Khả năng chấn thương", "Dễ chấn thương", "Injury Proneness"], "1"),
      ...bilingual(["Độ chơi bẩn", "Chơi bẩn", "Dirtiness"], "1"),
      ...bilingual(["Gây tranh cãi", "Tranh cãi", "Controversy"], "1"),
    ],
  }),

  buildPreset({
    id: "builtin_player_wonderkid_pa195",
    name: "Thần đồng Wonderkid PA 195",
    category: "Player",
    description:
      "Mở trần PA 195, CA 145 kèm bộ chỉ số phát triển tối đa (Quyết tâm & Chuyên nghiệp 20, ít chấn thương).",
    entries: [
      ...bilingual(["Năng lực hiện tại", "Current Ability"], "145"),
      ...bilingual(["Tiềm năng", "Potential Ability"], "195"),
      ...bilingual(["Quyết tâm", "Determination"], "20"),
      ...bilingual(["Sự chuyên nghiệp", "Chuyên nghiệp", "Professionalism"], "20"),
      ...bilingual(["Tham vọng", "Ambition"], "19"),
      ...bilingual(["Áp lực", "Pressure"], "18"),
      ...bilingual(["Sự ổn định", "Ổn định", "Consistency"], "18"),
      ...bilingual(["Các trận cầu quan trọng", "Trận đấu lớn", "Important Matches"], "18"),
      ...bilingual(["Khả năng thích nghi", "Thích nghi", "Adaptability"], "18"),
      ...bilingual(["Thể lực tự nhiên", "Thể trạng tự nhiên", "Natural Fitness"], "18"),
      ...bilingual(["Khả năng chấn thương", "Dễ chấn thương", "Injury Proneness"], "1"),
      ...bilingual(["Gây tranh cãi", "Tranh cãi", "Controversy"], "1"),
    ],
  }),

  buildPreset({
    id: "builtin_player_model_citizen",
    name: "Tính cách Model Citizen",
    category: "Player",
    description:
      "Chuẩn tính cách vàng FM (Professionalism, Determination, Ambition, Loyalty, Pressure, Sportsmanship, Temperament).",
    entries: [
      ...bilingual(["Sự chuyên nghiệp", "Chuyên nghiệp", "Professionalism"], "20"),
      ...bilingual(["Quyết tâm", "Determination"], "20"),
      ...bilingual(["Tham vọng", "Ambition"], "18"),
      ...bilingual(["Lòng trung thành", "Trung thành", "Loyalty"], "19"),
      ...bilingual(["Áp lực", "Pressure"], "19"),
      ...bilingual(["Tinh thần thể thao", "Sportsmanship"], "19"),
      ...bilingual(["Khí chất", "Bình tĩnh cảm xúc", "Tính khí", "Điềm tĩnh", "Temperament"], "19"),
      ...bilingual(["Sự ổn định", "Ổn định", "Consistency"], "18"),
      ...bilingual(["Gây tranh cãi", "Tranh cãi", "Controversy"], "1"),
      ...bilingual(["Độ chơi bẩn", "Chơi bẩn", "Dirtiness"], "1"),
    ],
  }),

  buildPreset({
    id: "builtin_player_iron_man",
    name: "Thể lực Iron Man",
    category: "Player",
    description:
      "Full 100% Condition & Sharpness, xóa mệt mỏi, Stamina & Natural Fitness 20 và Injury Proneness = 1.",
    entries: [
      ...bilingual(["Thể trạng chung", "Tình trạng", "Tình trạng thể lực", "Condition"], "10000", "Thể lực"),
      ...bilingual(["Thể trạng chung", "Tình trạng thể lực", "Condition"], "10000"),
      ...bilingual(["Độ bén trận đấu", "Độ sắc bén", "Match Sharpness", "Sharpness"], "10000"),
      ...bilingual(["Mệt mỏi", "Độ mệt mỏi", "Fatigue"], "-500"),
      ...bilingual(["Thể lực tự nhiên", "Thể trạng tự nhiên", "Natural Fitness"], "20"),
      ...bilingual(["Thể lực", "Sức bền"], "20", "Thể chất"),
      ...bilingual(["Stamina"], "20", "Physical"),
      ...bilingual(["Sức mạnh", "Strength"], "19"),
      ...bilingual(["Thăng bằng", "Balance"], "19"),
      ...bilingual(["Khả năng chấn thương", "Dễ chấn thương", "Injury Proneness"], "1"),
    ],
  }),

  // ==================== CLUB PRESETS ====================
  buildPreset({
    id: "builtin_club_sugar_daddy",
    name: "Tỷ phú Sugar Daddy",
    category: "Club",
    description:
      "Bơm £1B Số dư, £500M Ngân sách chuyển nhượng, £20M Ngân sách lương và Danh tiếng 10,000.",
    entries: [
      ...bilingual(["Số dư", "Số dư tổng", "Overall Balance", "Balance"], "1000000000"),
      ...bilingual(["Ngân sách chuyển nhượng", "Transfer Budget"], "500000000"),
      ...bilingual(["Ngân sách lương", "Quỹ lương", "Wage Budget"], "20000000"),
      ...bilingual(["Danh tiếng", "Reputation"], "10000"),
    ],
  }),

  buildPreset({
    id: "builtin_club_academy_5star",
    name: "Học viện 5 sao Max 20",
    category: "Club",
    description:
      "Max 20 toàn bộ 5 hạng mục Cơ sở vật chất (Tập luyện, Đào tạo trẻ, Huấn luyện trẻ, Tuyển trạch trẻ, Thương mại).",
    entries: [
      ...bilingual(["Tập luyện", "Cơ sở vật chất tập luyện", "Training Facilities"], "20"),
      ...bilingual(["Cơ sở vật chất đào tạo trẻ", "Đào tạo trẻ", "Youth Facilities"], "20"),
      ...bilingual(["Huấn luyện trẻ", "Junior Coaching", "Youth Coaching"], "20"),
      ...bilingual(["Tuyển trạch trẻ", "Youth Recruitment"], "20"),
      ...bilingual(["Cơ sở vật chất thương mại", "Corporate Facilities"], "20"),
    ],
  }),

  // ==================== STAFF PRESETS ====================
  buildPreset({
    id: "builtin_staff_world_class",
    name: "HLV Đẳng cấp Thế giới",
    category: "Staff",
    description:
      "CA 195 / PA 200, Danh tiếng 10,000 và Max 20 toàn bộ chỉ số Huấn luyện, Chiến thuật, Tinh thần & Đánh giá.",
    entries: [
      ...bilingual(["Năng lực hiện tại", "Current Ability"], "195"),
      ...bilingual(["Tiềm năng", "Potential Ability"], "200"),
      ...bilingual(["Danh tiếng hiện tại", "Danh tiếng", "Current Reputation", "Reputation"], "10000"),
      ...bilingual(["Danh tiếng trong nước", "Home Reputation"], "10000"),
      ...bilingual(["Danh tiếng thế giới", "World Reputation"], "10000"),
      // Coaching — strictly path-scoped to "Huấn luyện" / "Coaching" so "Tấn công" NEVER collides with "Xu hướng :: Tấn công"!
      ...bilingual(["Tấn công"], "20", "Huấn luyện"),
      ...bilingual(["Attacking"], "20", "Coaching"),
      ...bilingual(["Phòng ngự"], "20", "Huấn luyện"),
      ...bilingual(["Defending"], "20", "Coaching"),
      ...bilingual(["Thể lực", "Thể chất"], "20", "Huấn luyện"),
      ...bilingual(["Fitness"], "20", "Coaching"),
      ...bilingual(["Chiến thuật"], "20", "Huấn luyện"),
      ...bilingual(["Tactical"], "20", "Coaching"),
      ...bilingual(["Kỹ thuật"], "20", "Huấn luyện"),
      ...bilingual(["Technical"], "20", "Coaching"),
      ...bilingual(["Kiểm soát bóng"], "20", "Huấn luyện"),
      ...bilingual(["Tình Huống Cố Định"], "20", "Huấn luyện"),
      ...bilingual(["Set Pieces"], "20", "Coaching"),
      ...bilingual(["Thủ môn"], "20", "Huấn luyện"),
      ...bilingual(["Goalkeeping"], "20", "Coaching"),
      ...bilingual(["Tinh thần"], "20", "Huấn luyện"),
      ...bilingual(["Mental"], "20", "Coaching"),
      ...bilingual(["Làm việc với cầu thủ trẻ", "Working with Youngsters"], "20"),
      // Mental Coaching (Huấn luyện tinh thần)
      ...bilingual(["Quản lý nhân sự", "Quản lý con người", "People Management", "Man Management"], "20"),
      ...bilingual(["Khả năng tạo động lực", "Động viên", "Motivating"], "20"),
      ...bilingual(["Quyết tâm", "Determination"], "20"),
      ...bilingual(["Quyền hạn", "Mức độ kỷ luật", "Level of Discipline"], "20"),
      ...bilingual(["Khả năng thích nghi", "Thích nghi", "Adaptability"], "20"),
      // Knowledge (Kiến thức)
      ...bilingual(["Đánh giá khả năng cầu thủ", "Đánh giá năng lực cầu thủ", "Judging Player Ability"], "20"),
      ...bilingual(["Đánh giá tiềm năng cầu thủ", "Judging Player Potential"], "20"),
      ...bilingual(["Đánh giá Năng lực Nhân viên", "Judging Staff Ability"], "20"),
      ...bilingual(["Đàm phán", "Negotiating"], "20"),
      ...bilingual(["Phân tích dữ liệu", "Analysing Data"], "20"),
      ...bilingual(["Kiến thức chiến thuật", "Tactical Knowledge"], "20"),
    ],
  }),
];

/**
 * Resolve a PresetItem (supporting both structured `entries` and legacy `values`)
 * against an entity's editable fields without matching read-only or duplicate fields.
 */
export function matchPresetToFields(
  preset: PresetItem,
  fields: FieldItem[]
): Array<{ field: FieldItem; value: string }> {
  const editable = fields.filter(
    (f) => !f.isReadOnly && f.kind !== "dbrecord" && f.semanticType !== "dbrecord"
  );
  const matched = new Map<string, { field: FieldItem; value: string }>();

  // 1. Structured entries (supports optional path scoping).
  // Fix [C1]: When structured `entries` are present, NEVER fall back to legacy `preset.values`,
  // preventing path-scoped fields (e.g. "Huấn luyện :: Tấn công") from colliding with
  // same-named fields in unrelated sections (e.g. "Xu hướng :: Tấn công").
  if (Array.isArray(preset.entries) && preset.entries.length > 0) {
    for (const entry of preset.entries) {
      const targetName = normalizeSearch(entry.name);
      const targetPath = entry.path ? normalizeSearch(entry.path) : "";
      if (!targetName) continue;

      for (const f of editable) {
        if (matched.has(f.id)) continue;
        if (normalizeSearch(f.name) !== targetName) continue;
        if (targetPath && !normalizeSearch(f.path).includes(targetPath)) continue;
        matched.set(f.id, { field: f, value: String(entry.value) });
      }
    }
  } else if (preset.values && typeof preset.values === "object") {
    // 2. Legacy `values` map fallback ONLY for older presets without structured `entries`
    const normEntries = Object.entries(preset.values).map(([k, v]) => ({
      rawKey: k,
      normKey: normalizeSearch(k),
      value: String(v),
    }));

    for (const f of editable) {
      if (matched.has(f.id)) continue;
      if (preset.values[f.name] !== undefined) {
        matched.set(f.id, { field: f, value: String(preset.values[f.name]) });
        continue;
      }
      const fn = normalizeSearch(f.name);
      const found = normEntries.find((e) => e.normKey === fn);
      if (found) {
        matched.set(f.id, { field: f, value: found.value });
      }
    }
  }

  return Array.from(matched.values());
}
