import type {
  FieldItem,
  RamDirectBatchEdit,
  RamDirectBatchMode,
  SpokenLanguageItem,
} from "../types";
import { normalizeSearch } from "./text";

// ============================================================================
// FM27 Studio — Direct RAM Player Cloner Utilities
// Supports Vietnamese & English FM27 field paths/names seamlessly.
// ============================================================================

export type CloneCategoryId =
  | "technical"
  | "mental"
  | "physical"
  | "goalkeeping"
  | "positions"
  | "hidden"
  | "languages";

export interface CloneCategoryMeta {
  id: CloneCategoryId;
  label: string;
  description: string;
  defaultSelected: boolean;
  isNumericAttribute: boolean;
}

export const CLONE_CATEGORIES: readonly CloneCategoryMeta[] = [
  {
    id: "technical",
    label: "Kỹ thuật & Cố định",
    description: "Tạt bóng, rê bóng, dứt điểm, chuyền bóng, phạt góc, đá phạt...",
    defaultSelected: true,
    isNumericAttribute: true,
  },
  {
    id: "mental",
    label: "Tinh thần",
    description: "Phán đoán, bình tĩnh, ra quyết định, tầm nhìn, chạy chỗ...",
    defaultSelected: true,
    isNumericAttribute: true,
  },
  {
    id: "physical",
    label: "Thể chất",
    description: "Tốc độ, tăng tốc, linh hoạt, thăng bằng, thể lực, sức mạnh...",
    defaultSelected: true,
    isNumericAttribute: true,
  },
  {
    id: "goalkeeping",
    label: "Thủ môn",
    description: "Phản xạ, bắt bóng, tầm với trên không, chỉ huy vòng cấm...",
    defaultSelected: false,
    isNumericAttribute: true,
  },
  {
    id: "positions",
    label: "Vị trí & Chân thuận",
    description: "Độ thuần thục các vị trí trên sân cùng chân trái / chân phải",
    defaultSelected: true,
    isNumericAttribute: true,
  },
  {
    id: "hidden",
    label: "Chỉ số ẩn & Tính cách",
    description: "Ổn định, trận cầu lớn, chuyên nghiệp, tham vọng, chấn thương...",
    defaultSelected: false,
    isNumericAttribute: true,
  },
  {
    id: "languages",
    label: "Ngôn ngữ đã biết",
    description: "Sao chép danh sách ngôn ngữ & mức độ thông thạo sang cầu thủ đích",
    defaultSelected: false,
    isNumericAttribute: false,
  },
];

// ---------------------------------------------------------------------------
// Field Classification Regexes (matched against ASCII-normalized strings)
// ---------------------------------------------------------------------------

const EXCLUDED_SEMANTIC_TYPES = new Set<string>([
  "ability200",
  "reputation10k",
  "fitness10k",
  "fatigue",
  "currency",
  "wage",
  "enum",
  "measurement",
  "capacity",
  "percentage",
  "boolean",
  "string",
  "date",
  "color",
  "nationId",
  "dbrecord",
  "ref",
  "null",
]);

const STAFF_OR_NON_ATTR_PATH_RX =
  /(huan luyen|coaching|kien thuc|knowledge|y te|medical|xu huong|tendenc|vai tro nhan vien|staff role|hop dong|contract|chi tiet|detail|dac diem|trait|co so vat chat|facilit|san van dong|stadium|danh tieng|reputation|nang luc|ability)/i;

const FITNESS_STATUS_PATH_RX =
  /(the luc|fitness|condition|sharpness|chan thuong|injur)/i;

const NON_CLONE_NAME_RX =
  /^(ca|pa|rca|current ability|potential ability|recommended current ability|recommended ca|nang luc hien tai|nang luc tiem nang|tiem nang|nang luc de xuat|age|tuoi|squad number|so ao|condition|sharpness|match sharpness|fatigue|met moi|morale|tinh trang the luc|the trang chung|do sac ben|tinh than)$/i;

const POSITION_PATH_RX = /(vi tri|position|chan thuan|preferred foot)/i;

const POSITION_OR_FOOT_NAME_RX =
  /^(goalkeeper|goal keeper|thu mon|defender left|defender \(left\)|hau ve trai|defender central|defender centre|defender center|defender \(centre\)|defender \(center\)|hau ve trung tam|trung ve|defender right|defender \(right\)|hau ve phai|wing back left|wing back \(left\)|hau ve canh trai|hau ve bien tan cong trai|wing back right|wing back \(right\)|hau ve canh phai|hau ve bien tan cong phai|dm|defensive midfielder|tien ve phong ngu|midfielder left|midfielder \(left\)|tien ve trai|midfielder central|midfielder centre|midfielder center|midfielder \(centre\)|midfielder \(center\)|tien ve trung tam|midfielder right|midfielder \(right\)|tien ve phai|attacking midfielder left|attacking midfielder \(left\)|tien ve tan cong trai|attacking midfielder central|attacking midfielder centre|attacking midfielder center|attacking midfielder \(centre\)|attacking midfielder \(center\)|tien ve tan cong trung tam|attacking midfielder right|attacking midfielder \(right\)|tien ve tan cong phai|striker|tien dao|left foot|right foot|chan trai|chan phai)$/i;

const HIDDEN_PATH_RX = /(chi so an|hidden|tinh cach|personality)/i;

const HIDDEN_ATTR_NAME_RX =
  /^(adaptability|kha nang thich nghi|thich nghi|ambition|tham vong|loyalty|long trung thanh|trung thanh|pressure|ap luc|professionalism|su chuyen nghiep|chuyen nghiep|sportsmanship|tinh than the thao|temperament|khi chat|controversy|gay tranh cai|tranh cai|consistency|su on dinh|on dinh|important matches|cac tran cau quan trong|tran cau quan trong|tran cau lon|injury proneness|kha nang chan thuong|de chan thuong|dirtiness|do choi ban|choi ban|versatility|da nang)$/i;

const GK_PATH_RX = /(thu mon|goalkeep)/i;

const GK_ATTR_NAME_RX =
  /^(phan xa|reflexes|reflex|bat bong|handling|xu ly bong bong|tam voi tren khong|aerial reach|chi huy vong cam|command of area|giao tiep|communication|phat bong|kicking|nem bong|throwing|1 doi 1|mot doi mot|doi mat|doi mat 1v1|one on ones|dam bong|xu huong dam bong|dam bong \(xu huong\)|punching|punching tendency|punching \(tendency\)|tendency to punch|bang ra|xu huong bang ra|bang ra \(xu huong\)|rushing out|rushing out tendency|rushing out \(tendency\)|lap di|do lap di|eccentricity)$/i;

const PHYSICAL_ATTR_NAME_RX =
  /^(tang toc|acceleration|linh hoat|kheo leo|agility|thang bang|balance|bat cao|bat nhay|kha nang bat cao|nhay|jumping reach|the luc tu nhien|the trang tu nhien|natural fitness|toc do|pace|suc ben|the luc|stamina|suc manh|strength)$/i;

const MENTAL_ATTR_NAME_RX =
  /^(quyet liet|aggression|phan doan|anticipation|dung cam|bravery|binh tinh|composure|tap trung|concentration|ra quyet dinh|quyet dinh|decisions|quyet tam|determination|ngau hung|dot bien|flair|lanh dao|thu linh|leadership|di chuyen khong bong|chay cho|off the ball|chon vi tri|positioning|dong doi|tinh than dong doi|teamwork|tam nhin|vision|nang no|can cu|cham chi|work rate)$/i;

const TECH_ATTR_NAME_RX =
  /^(phat goc|corners|corner|tat bong|crossing|re bong|dribbling|dut diem|finishing|buoc mot|do buoc mot|first touch|da phat|free kick taking|free kicks|danh dau|heading|sut xa|long shots|nem bien|long throws|kem nguoi|marking|chuyen bong|passing|phat den|da phat den|penalty taking|penalties|tac bong|xoac bong|tackling|ky thuat|technique)$/i;

/**
 * Classify a player `FieldItem` into its `CloneCategoryId` (`technical`, `mental`,
 * `physical`, `goalkeeping`, `positions`, `hidden`), or `null` if the field is not
 * a clonable 1..20 player attribute/position.
 */
export function classifyFieldCloneCategory(
  field: FieldItem
): CloneCategoryId | null {
  if (!field) return null;

  const group = (field.group ?? "").trim();
  if (
    /^staffdetailssections$/i.test(group) ||
    /^clubcontractsections$/i.test(group)
  ) {
    return null;
  }

  if (field.kind !== "number" && field.semanticType !== "attr20") {
    return null;
  }

  if (field.semanticType && EXCLUDED_SEMANTIC_TYPES.has(field.semanticType)) {
    return null;
  }

  const normName = normalizeSearch(field.name ?? "");
  const normPath = normalizeSearch(field.path ?? "");
  if (!normName) return null;

  if (NON_CLONE_NAME_RX.test(normName)) {
    return null;
  }

  if (STAFF_OR_NON_ATTR_PATH_RX.test(normPath)) {
    return null;
  }

  if (
    FITNESS_STATUS_PATH_RX.test(normPath) &&
    !/(the chat|physical)/i.test(normPath)
  ) {
    return null;
  }

  const segments = normPath
    .split(/\s*[>›]\s*/)
    .map((s) => s.trim())
    .filter(Boolean);
  const leafSeg = segments[segments.length - 1] ?? "";

  // 1. Positions & Preferred Feet
  if (
    POSITION_PATH_RX.test(normPath) ||
    (POSITION_OR_FOOT_NAME_RX.test(normName) && !GK_PATH_RX.test(leafSeg))
  ) {
    return "positions";
  }

  // 2. Hidden & Personality Attributes
  if (HIDDEN_PATH_RX.test(normPath) || HIDDEN_ATTR_NAME_RX.test(normName)) {
    return "hidden";
  }

  // 3. Goalkeeping (path checked before generic Tech names so GK Passing / First Touch stay GK!)
  if (
    GK_PATH_RX.test(leafSeg) ||
    GK_PATH_RX.test(normPath) ||
    GK_ATTR_NAME_RX.test(normName)
  ) {
    return "goalkeeping";
  }

  // 4. Exact known FM attribute names (handles quirky paths like "Thể chất > Kỹ thuật")
  if (PHYSICAL_ATTR_NAME_RX.test(normName)) return "physical";
  if (MENTAL_ATTR_NAME_RX.test(normName)) return "mental";
  if (TECH_ATTR_NAME_RX.test(normName)) return "technical";

  // 5. Leaf-segment fallback
  if (/(tinh huong co dinh|set piece|ky thuat|technical)/i.test(leafSeg)) {
    return "technical";
  }
  if (/(tinh than|mental)/i.test(leafSeg)) {
    return "mental";
  }
  if (/(the chat|physical)/i.test(leafSeg)) {
    return "physical";
  }

  // 6. Full-path fallback
  if (/(tinh huong co dinh|set piece|ky thuat|technical)/i.test(normPath)) {
    return "technical";
  }
  if (/(tinh than|mental)/i.test(normPath)) {
    return "mental";
  }
  if (/(the chat|physical)/i.test(normPath)) {
    return "physical";
  }

  return null;
}

function resolvePlayerRamSectionGroup(field: FieldItem): string {
  const grp = (field.group ?? "").trim();
  if (/^playerattributesections$/i.test(grp)) return "PlayerAttributeSections";
  if (!grp || /^sections$/i.test(grp)) return "PlayerAttributeSections";
  return grp;
}

function clampCloneAttr(rawValue: number, scalePct: number): number {
  const safeScale =
    Number.isFinite(scalePct) && scalePct > 0 ? scalePct : 100;
  const scaled = Math.round((rawValue * safeScale) / 100);
  return Math.max(1, Math.min(20, scaled));
}

export interface CloneTargetPlayer {
  refKey: string;
  uid: number;
  name: string;
}

export interface CloneBatchOptions {
  mode: "overwrite" | "boost_only";
  scalePct: number;
}

/**
 * Count clonable source fields per `CloneCategoryId` (and speakable languages for `"languages"`).
 */
export function countSourceFieldsByCategory(
  sourceFields: readonly FieldItem[],
  sourceLanguages?: readonly SpokenLanguageItem[]
): Record<CloneCategoryId, number> {
  const counts: Record<CloneCategoryId, number> = {
    technical: 0,
    mental: 0,
    physical: 0,
    goalkeeping: 0,
    positions: 0,
    hidden: 0,
    languages: 0,
  };

  if (Array.isArray(sourceFields)) {
    const seen = new Set<string>();
    for (const f of sourceFields) {
      if (!f || f.isReadOnly) continue;
      const cat = classifyFieldCloneCategory(f);
      if (!cat || cat === "languages") continue;
      const num = parseFloat(String(f.value ?? "").trim());
      if (!Number.isFinite(num) || num <= 0) continue;
      const dedupeKey = `${cat}::${normalizeSearch(f.path)}::${normalizeSearch(
        f.name
      )}`;
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);
      counts[cat] += 1;
    }
  }

  if (Array.isArray(sourceLanguages)) {
    counts.languages = sourceLanguages.filter(
      (lang) => lang && !lang.cannotSpeak && (lang.refKey || lang.dbIndex >= 0)
    ).length;
  }

  return counts;
}

/**
 * Build Direct RAM batch edits (`RamDirectBatchEdit[]`) to clone selected attribute
 * categories from `sourceFields` onto one or more target players, applying scale
 * (`scalePct`, clamped 1..20) and mode (`"overwrite"` -> `"set"`, `"boost_only"` -> `"enforce_min"`).
 */
export function buildCloneBatchEdits(
  sourceFields: FieldItem[],
  targets: Array<{ refKey: string; uid: number; name: string }>,
  selectedCategories: Set<CloneCategoryId>,
  options: { mode: "overwrite" | "boost_only"; scalePct: number }
): RamDirectBatchEdit[] {
  if (
    !Array.isArray(sourceFields) ||
    sourceFields.length === 0 ||
    !Array.isArray(targets) ||
    targets.length === 0 ||
    !selectedCategories ||
    selectedCategories.size === 0
  ) {
    return [];
  }

  const ramMode: RamDirectBatchMode =
    options.mode === "boost_only" ? "enforce_min" : "set";

  const selectedSourceSpecs: Array<{
    category: CloneCategoryId;
    sectionGroup: string;
    path: string;
    name: string;
    value: string;
  }> = [];

  const seenFieldKeys = new Set<string>();

  for (const field of sourceFields) {
    if (!field || field.isReadOnly) continue;
    const category = classifyFieldCloneCategory(field);
    if (!category || category === "languages") continue;
    if (!selectedCategories.has(category)) continue;

    const rawNum = parseFloat(String(field.value ?? "").trim());
    if (!Number.isFinite(rawNum) || rawNum <= 0) continue;

    const dedupeKey = `${category}::${normalizeSearch(
      field.path
    )}::${normalizeSearch(field.name)}`;
    if (seenFieldKeys.has(dedupeKey)) continue;
    seenFieldKeys.add(dedupeKey);

    const clamped = clampCloneAttr(rawNum, options.scalePct);
    selectedSourceSpecs.push({
      category,
      sectionGroup: resolvePlayerRamSectionGroup(field),
      path: field.path,
      name: field.name,
      value: String(clamped),
    });
  }

  if (selectedSourceSpecs.length === 0) {
    return [];
  }

  const edits: RamDirectBatchEdit[] = [];

  for (const target of targets) {
    if (!target) continue;
    const refKey = (target.refKey ?? "").trim();
    const uid = Number.isFinite(target.uid) ? Math.trunc(target.uid) : 0;
    if (uid <= 0 && !refKey) continue;
    const targetPrefix = refKey || `uid_${uid}`;

    for (let i = 0; i < selectedSourceSpecs.length; i += 1) {
      const spec = selectedSourceSpecs[i];
      const slug = normalizeSearch(spec.name).replace(/\s+/g, "_") || String(i);
      edits.push({
        key: `${targetPrefix}::${spec.category}::${i}_${slug}`,
        refKey,
        uid,
        sectionGroup: spec.sectionGroup,
        path: spec.path,
        name: spec.name,
        value: spec.value,
        mode: ramMode,
      });
    }
  }

  return edits;
}
