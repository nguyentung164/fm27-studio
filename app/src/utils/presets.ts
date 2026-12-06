import type {
  FieldItem,
  PresetCategory,
  PresetEntry,
  PresetItem,
} from "../types";
import { formatMoney, normalizeSearch } from "./text";

export interface PresetDisplayItem {
  key: string;
  label: string;
  englishAlias?: string;
  group: string;
  scope?: string;
  rawValue: string;
  displayValue: string;
  tone: "accent" | "sky" | "amber" | "rose" | "neutral";
}

interface BuiltInFieldSpec {
  group: string;
  names: string[];
  value: string;
  path?: string;
  /** Extra scoped entries (e.g. English path alias) merged into the same display row */
  extraEntries?: Array<{ names: string[]; path?: string }>;
}

const BUILT_IN_SPECS_BY_ID = new Map<string, BuiltInFieldSpec[]>();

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

function buildPresetFromSpecs(spec: {
  id: string;
  name: string;
  category: PresetCategory;
  description: string;
  specs: BuiltInFieldSpec[];
}): PresetItem {
  BUILT_IN_SPECS_BY_ID.set(spec.id, spec.specs);
  const entries: PresetEntry[] = [];
  for (const item of spec.specs) {
    for (const nm of item.names) {
      entries.push(
        item.path ? { path: item.path, name: nm, value: item.value } : { name: nm, value: item.value }
      );
    }
    if (item.extraEntries) {
      for (const extra of item.extraEntries) {
        for (const nm of extra.names) {
          entries.push(
            extra.path
              ? { path: extra.path, name: nm, value: item.value }
              : { name: nm, value: item.value }
          );
        }
      }
    }
  }

  const values: Record<string, string | number | boolean> = {};
  for (const e of entries) {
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
    entries,
    builtIn: true,
    created_at: "2026-01-01T00:00:00.000Z",
  };
}

function fSpec(
  group: string,
  names: string[],
  value: string,
  path?: string,
  extraEntries?: Array<{ names: string[]; path?: string }>
): BuiltInFieldSpec {
  return { group, names, value, path, extraEntries };
}

export const BUILT_IN_PRESETS: PresetItem[] = [
  // ==================== PLAYER PRESETS ====================
  buildPresetFromSpecs({
    id: "builtin_player_superstar_195_200",
    name: "Siêu sao 195/200",
    category: "Player",
    description:
      "Nâng CA 195 / PA 200, toàn bộ chỉ số cốt lõi đẳng cấp Quả Bóng Vàng và xóa chỉ số ẩn tiêu cực.",
    specs: [
      fSpec("Năng lực", ["Năng lực hiện tại", "Current Ability"], "195"),
      fSpec("Năng lực", ["Tiềm năng", "Potential Ability"], "200"),
      // Technical
      fSpec("Kỹ thuật", ["Kỹ thuật", "Technique"], "19"),
      fSpec("Kỹ thuật", ["Bước một", "First Touch"], "19"),
      fSpec("Kỹ thuật", ["Chuyền bóng", "Passing"], "19"),
      fSpec("Kỹ thuật", ["Rê bóng", "Dribbling"], "19"),
      fSpec("Kỹ thuật", ["Dứt điểm", "Finishing"], "19"),
      fSpec("Kỹ thuật", ["Tạt bóng", "Crossing"], "18"),
      fSpec("Kỹ thuật", ["Sút xa", "Long Shots"], "18"),
      fSpec("Kỹ thuật", ["Đá phạt", "Free Kick Taking"], "18"),
      fSpec("Kỹ thuật", ["Đá phạt đền", "Phạt đền", "Penalty Taking"], "19"),
      fSpec("Kỹ thuật", ["Phạt góc", "Corners"], "18"),
      fSpec("Kỹ thuật", ["Đánh đầu", "Heading"], "17"),
      fSpec("Kỹ thuật", ["Tắc bóng", "Xoạc bóng", "Tackling"], "17"),
      fSpec("Kỹ thuật", ["Kèm người", "Marking"], "17"),
      // Goalkeeping (applied only if entity has GK attributes)
      fSpec("Thủ môn", ["Phản xạ", "Reflexes"], "19"),
      fSpec("Thủ môn", ["Bắt bóng", "Handling"], "19"),
      fSpec("Thủ môn", ["Chỉ huy vòng cấm", "Command of Area"], "19"),
      fSpec("Thủ môn", ["Giao tiếp", "Communication"], "19"),
      fSpec("Thủ môn", ["Phát bóng", "Kicking"], "19"),
      fSpec("Thủ môn", ["Đối mặt", "1 đối 1", "Một đối một", "One on Ones"], "19"),
      fSpec("Thủ môn", ["Tầm với trên không", "Xử lý bóng bổng", "Aerial Reach"], "19"),
      fSpec("Thủ môn", ["Ném bóng", "Throwing"], "19"),
      // Mental
      fSpec("Tinh thần", ["Bình tĩnh", "Composure"], "19"),
      fSpec("Tinh thần", ["Ra quyết định", "Quyết định", "Decisions"], "19"),
      fSpec("Tinh thần", ["Quyết tâm", "Determination"], "20"),
      fSpec("Tinh thần", ["Phán đoán", "Anticipation"], "19"),
      fSpec("Tinh thần", ["Tầm nhìn", "Vision"], "19"),
      fSpec("Tinh thần", ["Tập trung", "Concentration"], "19"),
      fSpec("Tinh thần", ["Chạy chỗ", "Di chuyển không bóng", "Off the Ball"], "19"),
      fSpec("Tinh thần", ["Chọn vị trí", "Positioning"], "18"),
      fSpec("Tinh thần", ["Tinh thần đồng đội", "Đồng đội", "Teamwork"], "19"),
      fSpec("Tinh thần", ["Chăm chỉ", "Năng nổ", "Cần cù", "Work Rate"], "19"),
      fSpec("Tinh thần", ["Dũng cảm", "Bravery"], "18"),
      fSpec("Tinh thần", ["Thủ lĩnh", "Lãnh đạo", "Leadership"], "18"),
      fSpec("Tinh thần", ["Ngẫu hứng", "Đột biến", "Flair"], "19"),
      // Physical (Stamina strictly scoped to Thể chất / Physical so it never collides with Staff Huấn luyện :: Thể lực)
      fSpec("Thể chất", ["Tốc độ", "Pace"], "19"),
      fSpec("Thể chất", ["Tăng tốc", "Acceleration"], "19"),
      fSpec("Thể chất", ["Linh hoạt", "Agility"], "19"),
      fSpec("Thể chất", ["Thăng bằng", "Balance"], "19"),
      fSpec("Thể chất", ["Thể lực", "Sức bền"], "19", "Thể chất", [
        { names: ["Stamina"], path: "Physical" },
      ]),
      fSpec("Thể chất", ["Sức mạnh", "Strength"], "18"),
      fSpec("Thể chất", ["Khả năng bật cao", "Bật cao", "Jumping Reach"], "18"),
      fSpec("Thể chất", ["Thể lực tự nhiên", "Thể trạng tự nhiên", "Natural Fitness"], "20"),
      // Hidden
      fSpec("Chỉ số ẩn", ["Sự ổn định", "Ổn định", "Consistency"], "19"),
      fSpec("Chỉ số ẩn", ["Các trận cầu quan trọng", "Trận đấu lớn", "Important Matches"], "19"),
      fSpec("Chỉ số ẩn", ["Sự chuyên nghiệp", "Chuyên nghiệp", "Professionalism"], "19"),
      fSpec("Chỉ số ẩn", ["Tham vọng", "Ambition"], "19"),
      fSpec("Chỉ số ẩn", ["Khả năng chấn thương", "Dễ chấn thương", "Injury Proneness"], "1"),
      fSpec("Chỉ số ẩn", ["Độ chơi bẩn", "Chơi bẩn", "Dirtiness"], "1"),
      fSpec("Chỉ số ẩn", ["Gây tranh cãi", "Tranh cãi", "Controversy"], "1"),
    ],
  }),

  buildPresetFromSpecs({
    id: "builtin_player_wonderkid_pa195",
    name: "Thần đồng Wonderkid PA 195",
    category: "Player",
    description:
      "Mở trần PA 195, CA 145 kèm bộ chỉ số phát triển tối đa (Quyết tâm & Chuyên nghiệp 20, ít chấn thương).",
    specs: [
      fSpec("Năng lực", ["Năng lực hiện tại", "Current Ability"], "145"),
      fSpec("Năng lực", ["Tiềm năng", "Potential Ability"], "195"),
      fSpec("Tinh thần & Thể chất", ["Quyết tâm", "Determination"], "20"),
      fSpec("Tinh thần & Thể chất", ["Thể lực tự nhiên", "Thể trạng tự nhiên", "Natural Fitness"], "18"),
      fSpec("Chỉ số ẩn", ["Sự chuyên nghiệp", "Chuyên nghiệp", "Professionalism"], "20"),
      fSpec("Chỉ số ẩn", ["Tham vọng", "Ambition"], "19"),
      fSpec("Chỉ số ẩn", ["Áp lực", "Pressure"], "18"),
      fSpec("Chỉ số ẩn", ["Sự ổn định", "Ổn định", "Consistency"], "18"),
      fSpec("Chỉ số ẩn", ["Các trận cầu quan trọng", "Trận đấu lớn", "Important Matches"], "18"),
      fSpec("Chỉ số ẩn", ["Khả năng thích nghi", "Thích nghi", "Adaptability"], "18"),
      fSpec("Chỉ số ẩn", ["Khả năng chấn thương", "Dễ chấn thương", "Injury Proneness"], "1"),
      fSpec("Chỉ số ẩn", ["Gây tranh cãi", "Tranh cãi", "Controversy"], "1"),
    ],
  }),

  buildPresetFromSpecs({
    id: "builtin_player_model_citizen",
    name: "Tính cách Model Citizen",
    category: "Player",
    description:
      "Chuẩn tính cách vàng FM (Professionalism, Determination, Ambition, Loyalty, Pressure, Sportsmanship, Temperament).",
    specs: [
      fSpec("Tính cách vàng", ["Sự chuyên nghiệp", "Chuyên nghiệp", "Professionalism"], "20"),
      fSpec("Tính cách vàng", ["Quyết tâm", "Determination"], "20"),
      fSpec("Tính cách vàng", ["Tham vọng", "Ambition"], "18"),
      fSpec("Tính cách vàng", ["Lòng trung thành", "Trung thành", "Loyalty"], "19"),
      fSpec("Tính cách vàng", ["Áp lực", "Pressure"], "19"),
      fSpec("Tính cách vàng", ["Tinh thần thể thao", "Sportsmanship"], "19"),
      fSpec("Tính cách vàng", ["Khí chất", "Bình tĩnh cảm xúc", "Tính khí", "Điềm tĩnh", "Temperament"], "19"),
      fSpec("Tính cách vàng", ["Sự ổn định", "Ổn định", "Consistency"], "18"),
      fSpec("Giảm rủi ro", ["Gây tranh cãi", "Tranh cãi", "Controversy"], "1"),
      fSpec("Giảm rủi ro", ["Độ chơi bẩn", "Chơi bẩn", "Dirtiness"], "1"),
    ],
  }),

  buildPresetFromSpecs({
    id: "builtin_player_iron_man",
    name: "Thể lực Iron Man",
    category: "Player",
    description:
      "Full 100% Condition & Sharpness, xóa mệt mỏi, Stamina & Natural Fitness 20 và Injury Proneness = 1.",
    specs: [
      fSpec("Trạng thái thi đấu", ["Thể trạng chung", "Tình trạng", "Tình trạng thể lực", "Condition"], "10000", "Thể lực", [
        { names: ["Thể trạng chung", "Tình trạng thể lực", "Condition"] },
      ]),
      fSpec("Trạng thái thi đấu", ["Độ bén trận đấu", "Độ sắc bén", "Match Sharpness", "Sharpness"], "10000"),
      fSpec("Trạng thái thi đấu", ["Mệt mỏi", "Độ mệt mỏi", "Fatigue"], "-500"),
      fSpec("Thể chất & Bền bỉ", ["Thể lực tự nhiên", "Thể trạng tự nhiên", "Natural Fitness"], "20"),
      fSpec("Thể chất & Bền bỉ", ["Thể lực", "Sức bền"], "20", "Thể chất", [
        { names: ["Stamina"], path: "Physical" },
      ]),
      fSpec("Thể chất & Bền bỉ", ["Sức mạnh", "Strength"], "19"),
      fSpec("Thể chất & Bền bỉ", ["Thăng bằng", "Balance"], "19"),
      fSpec("Thể chất & Bền bỉ", ["Khả năng chấn thương", "Dễ chấn thương", "Injury Proneness"], "1"),
    ],
  }),

  // ==================== CLUB PRESETS ====================
  buildPresetFromSpecs({
    id: "builtin_club_sugar_daddy",
    name: "Tỷ phú Sugar Daddy",
    category: "Club",
    description:
      "Bơm £1B Số dư, £500M Ngân sách chuyển nhượng, £20M Ngân sách lương và Danh tiếng 10,000.",
    specs: [
      fSpec("Tài chính CLB", ["Số dư", "Số dư tổng", "Overall Balance", "Balance"], "1000000000"),
      fSpec("Tài chính CLB", ["Ngân sách chuyển nhượng", "Transfer Budget"], "500000000"),
      fSpec("Tài chính CLB", ["Ngân sách lương", "Quỹ lương", "Wage Budget"], "20000000"),
      fSpec("Danh tiếng", ["Danh tiếng", "Reputation"], "10000"),
    ],
  }),

  buildPresetFromSpecs({
    id: "builtin_club_academy_5star",
    name: "Học viện 5 sao Max 20",
    category: "Club",
    description:
      "Max 20 toàn bộ 5 hạng mục Cơ sở vật chất (Tập luyện, Đào tạo trẻ, Huấn luyện trẻ, Tuyển trạch trẻ, Thương mại).",
    specs: [
      fSpec("Cơ sở vật chất", ["Tập luyện", "Cơ sở vật chất tập luyện", "Training Facilities"], "20"),
      fSpec("Cơ sở vật chất", ["Cơ sở vật chất đào tạo trẻ", "Đào tạo trẻ", "Youth Facilities"], "20"),
      fSpec("Cơ sở vật chất", ["Huấn luyện trẻ", "Junior Coaching", "Youth Coaching"], "20"),
      fSpec("Cơ sở vật chất", ["Tuyển trạch trẻ", "Youth Recruitment"], "20"),
      fSpec("Cơ sở vật chất", ["Cơ sở vật chất thương mại", "Corporate Facilities"], "20"),
    ],
  }),

  // ==================== STAFF PRESETS ====================
  buildPresetFromSpecs({
    id: "builtin_staff_world_class",
    name: "HLV Đẳng cấp Thế giới",
    category: "Staff",
    description:
      "CA 195 / PA 200, Danh tiếng 10,000 và Max 20 toàn bộ chỉ số Huấn luyện, Chiến thuật, Tinh thần & Đánh giá.",
    specs: [
      fSpec("Năng lực & Danh tiếng", ["Năng lực hiện tại", "Current Ability"], "195"),
      fSpec("Năng lực & Danh tiếng", ["Tiềm năng", "Potential Ability"], "200"),
      fSpec("Năng lực & Danh tiếng", ["Danh tiếng hiện tại", "Danh tiếng", "Current Reputation", "Reputation"], "10000"),
      fSpec("Năng lực & Danh tiếng", ["Danh tiếng trong nước", "Home Reputation"], "10000"),
      fSpec("Năng lực & Danh tiếng", ["Danh tiếng thế giới", "World Reputation"], "10000"),
      // Coaching — strictly path-scoped to "Huấn luyện" / "Coaching"
      fSpec("Huấn luyện", ["Tấn công"], "20", "Huấn luyện", [{ names: ["Attacking"], path: "Coaching" }]),
      fSpec("Huấn luyện", ["Phòng ngự"], "20", "Huấn luyện", [{ names: ["Defending"], path: "Coaching" }]),
      fSpec("Huấn luyện", ["Thể lực", "Thể chất"], "20", "Huấn luyện", [{ names: ["Fitness"], path: "Coaching" }]),
      fSpec("Huấn luyện", ["Chiến thuật"], "20", "Huấn luyện", [{ names: ["Tactical"], path: "Coaching" }]),
      fSpec("Huấn luyện", ["Kỹ thuật"], "20", "Huấn luyện", [{ names: ["Technical"], path: "Coaching" }]),
      fSpec("Huấn luyện", ["Kiểm soát bóng"], "20", "Huấn luyện"),
      fSpec("Huấn luyện", ["Tình Huống Cố Định"], "20", "Huấn luyện", [{ names: ["Set Pieces"], path: "Coaching" }]),
      fSpec("Huấn luyện", ["Thủ môn"], "20", "Huấn luyện", [{ names: ["Goalkeeping"], path: "Coaching" }]),
      fSpec("Huấn luyện", ["Tinh thần"], "20", "Huấn luyện", [{ names: ["Mental"], path: "Coaching" }]),
      fSpec("Huấn luyện", ["Làm việc với cầu thủ trẻ", "Working with Youngsters"], "20"),
      // Mental Coaching
      fSpec("Quản trị & Tinh thần", ["Quản lý nhân sự", "Quản lý con người", "People Management", "Man Management"], "20"),
      fSpec("Quản trị & Tinh thần", ["Khả năng tạo động lực", "Động viên", "Motivating"], "20"),
      fSpec("Quản trị & Tinh thần", ["Quyết tâm", "Determination"], "20"),
      fSpec("Quản trị & Tinh thần", ["Quyền hạn", "Mức độ kỷ luật", "Level of Discipline"], "20"),
      fSpec("Quản trị & Tinh thần", ["Khả năng thích nghi", "Thích nghi", "Adaptability"], "20"),
      // Knowledge
      fSpec("Kiến thức & Tuyển trạch", ["Đánh giá khả năng cầu thủ", "Đánh giá năng lực cầu thủ", "Judging Player Ability"], "20"),
      fSpec("Kiến thức & Tuyển trạch", ["Đánh giá tiềm năng cầu thủ", "Judging Player Potential"], "20"),
      fSpec("Kiến thức & Tuyển trạch", ["Đánh giá Năng lực Nhân viên", "Judging Staff Ability"], "20"),
      fSpec("Kiến thức & Tuyển trạch", ["Đàm phán", "Negotiating"], "20"),
      fSpec("Kiến thức & Tuyển trạch", ["Phân tích dữ liệu", "Analysing Data"], "20"),
      fSpec("Kiến thức & Tuyển trạch", ["Kiến thức chiến thuật", "Tactical Knowledge"], "20"),
    ],
  }),
];

function formatPresetTargetValue(
  label: string,
  rawVal: string,
  currencySymbol: string
): { displayValue: string; tone: PresetDisplayItem["tone"] } {
  const norm = normalizeSearch(label);
  const num = Number(rawVal);

  if (Number.isFinite(num)) {
    if (/(so du|balance|ngan sach|budget|quy luong|wage)/i.test(norm)) {
      const isWage = /(luong|wage)/i.test(norm);
      return {
        displayValue: `${formatMoney(num, currencySymbol)}${isWage ? "/w" : ""}`,
        tone: "accent",
      };
    }
    if (/(the trang chung|tinh trang|condition|do ben|do sac ben|sharpness)/i.test(norm) && num >= 100) {
      const pct = Math.max(0, Math.min(100, Math.round(num / 100)));
      return {
        displayValue: `${pct}% (${num.toLocaleString("en-US")})`,
        tone: "accent",
      };
    }
    if (/(met moi|fatigue)/i.test(norm)) {
      return {
        displayValue: `${num} (Sung mãn)`,
        tone: "accent",
      };
    }
    if (/(chan thuong|injury proneness|choi ban|dirtiness|tranh cai|controversy)/i.test(norm)) {
      return {
        displayValue: `${num} (Thấp nhất)`,
        tone: "sky",
      };
    }
    if (/(nang luc hien tai|current ability|tiem nang|potential ability)/i.test(norm)) {
      return {
        displayValue: String(num),
        tone: /(tiem nang|potential)/i.test(norm) ? "amber" : "accent",
      };
    }
    if (/(danh tieng|reputation)/i.test(norm)) {
      return {
        displayValue: num.toLocaleString("en-US"),
        tone: "amber",
      };
    }
    if (num >= 18 && num <= 20) {
      return { displayValue: String(num), tone: "accent" };
    }
    if (num >= 15 && num < 18) {
      return { displayValue: String(num), tone: "sky" };
    }
    if (Math.abs(num) >= 1000) {
      return { displayValue: num.toLocaleString("en-US"), tone: "neutral" };
    }
  }

  return { displayValue: rawVal, tone: "neutral" };
}

/**
 * Returns a clean, deduplicated list of human-readable field changes for a Preset
 * (merges bilingual aliases on built-in presets while preserving every custom entry).
 */
export function getPresetDisplayItems(
  preset: PresetItem,
  currencySymbol = "£"
): PresetDisplayItem[] {
  const builtInSpecs = BUILT_IN_SPECS_BY_ID.get(preset.id);
  if (builtInSpecs && builtInSpecs.length > 0) {
    return builtInSpecs.map((item, idx) => {
      const primary = item.names[0] ?? "";
      const allNames = [
        ...item.names,
        ...(item.extraEntries?.flatMap((ex) => ex.names) ?? []),
      ];
      const englishAlias = allNames.find((n) => /^[A-Za-z0-9\s\-()/]+$/.test(n) && n !== primary);
      const formatted = formatPresetTargetValue(
        `${primary} ${englishAlias ?? ""}`,
        item.value,
        currencySymbol
      );
      return {
        key: `${preset.id}::${idx}`,
        label: primary,
        englishAlias,
        group: item.group,
        scope: item.path,
        rawValue: item.value,
        displayValue: formatted.displayValue,
        tone: formatted.tone,
      };
    });
  }

  if (Array.isArray(preset.entries) && preset.entries.length > 0) {
    const items: PresetDisplayItem[] = [];
    const seen = new Set<string>();
    for (const e of preset.entries) {
      if (!e || typeof e.name !== "string" || !e.name.trim()) continue;
      const key = `${e.path ?? ""}::${e.name}::${e.value}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const valStr = String(e.value ?? "");
      const formatted = formatPresetTargetValue(e.name, valStr, currencySymbol);
      const groupName = e.path?.trim()
        ? e.path.split(">").pop()?.trim() || e.path.trim()
        : "Chỉ số đã lưu";
      items.push({
        key,
        label: e.name.trim(),
        group: groupName,
        scope: e.path?.trim() || undefined,
        rawValue: valStr,
        displayValue: formatted.displayValue,
        tone: formatted.tone,
      });
    }
    return items;
  }

  if (preset.values && typeof preset.values === "object" && !Array.isArray(preset.values)) {
    return Object.entries(preset.values).map(([name, val]) => {
      const valStr = String(val ?? "");
      const formatted = formatPresetTargetValue(name, valStr, currencySymbol);
      return {
        key: `${name}::${valStr}`,
        label: name,
        group: "Chỉ số đã lưu",
        rawValue: valStr,
        displayValue: formatted.displayValue,
        tone: formatted.tone,
      };
    });
  }

  return [];
}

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
