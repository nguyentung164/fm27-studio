import type { FreezeRule } from "../types";
import { normalizeSearch } from "./text";

export type SmartFreezePresetId =
  | "squad_fitness_100"
  | "veterans_no_decline"
  | "squad_model_citizen"
  | "club_finances_lock";

const NON_NUMERIC_FREEZE_KINDS = new Set<string>([
  "boolean",
  "bool",
  "string",
  "color",
  "date",
  "enum",
  "dbrecord",
  "ref",
  "null",
]);

const INVERSE_STAT_FREEZE_RX =
  /\b(fatigue|met moi|do met moi|injury proneness|kha nang chan thuong|de chan thuong|dirtiness|do choi ban|choi ban|controversy|gay tranh cai|tranh cai)\b/i;

export function isNumericFreezeRule(rule: FreezeRule): boolean {
  if (
    NON_NUMERIC_FREEZE_KINDS.has(String(rule.fieldKind || "").toLowerCase())
  ) {
    return false;
  }
  const raw = String(rule.targetValue ?? "").trim();
  if (!raw) return false;
  return Number.isFinite(Number(raw));
}

export function getAllowIncreaseDisallowReason(rule: FreezeRule): string | null {
  if (!isNumericFreezeRule(rule)) {
    return "Chế độ Chỉ chặn giảm chỉ hỗ trợ các trường dạng số.";
  }
  const targetNum = Number(String(rule.targetValue ?? "").trim());
  if (!Number.isFinite(targetNum) || targetNum < 0) {
    return "Không hỗ trợ Chỉ chặn giảm với giá trị âm (PA động -10..-1, -95..-15 hoặc số âm) — giữ Khóa cứng để tránh phá mốc.";
  }
  const normName = normalizeSearch(rule.fieldName || "");
  if (INVERSE_STAT_FREEZE_RX.test(normName)) {
    return "Không hỗ trợ Chỉ chặn giảm với chỉ số nghịch đảo (càng thấp càng tốt: Mệt mỏi, Khả năng chấn thương, Chơi bẩn, Gây tranh cãi) — giữ Khóa cứng.";
  }
  return null;
}

export function canAllowIncreaseOnlyRule(rule: FreezeRule): boolean {
  return getAllowIncreaseDisallowReason(rule) === null;
}
