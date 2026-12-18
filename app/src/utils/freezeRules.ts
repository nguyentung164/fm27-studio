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

/**
 * Heavy native fallback (`loadEntity(sections="all")` for Club / Human Manager hidden rules)
 * invokes FM27's `EventFmxRefreshIgeProperties` and pins/disposes 100+ IGE bindings.
 * During silent Auto-Keep ticks, skip re-running native fallback on the exact same
 * `(saveGuid, gameDate, ruleset)` until `gameDate` advances or this safety cooldown elapses.
 * Even if a silent native fallback attempt fails (e.g. transient FM27 IGE stall on 1 entity),
 * apply a failure backoff so Auto-Keep NEVER enters an infinite 30s retry storm.
 */
export const NATIVE_FREEZE_FALLBACK_COOLDOWN_MS = 15 * 60 * 1000;
export const NATIVE_FREEZE_FALLBACK_FAILURE_COOLDOWN_MS = 3 * 60 * 1000;

export interface NativeFreezeFallbackRunRecord {
  sig: string;
  atMs: number;
  failed?: boolean;
}

export function buildNativeFreezeSignature(
  saveGuid: number,
  gameDate: string | undefined,
  rules: ReadonlyArray<FreezeRule>
): string {
  const parts = rules
    .map(
      (r) =>
        `${r.id}=${String(r.targetValue ?? "").trim()}:${r.allowIncreaseOnly ? 1 : 0}`
    )
    .sort();
  return `${saveGuid || 0}|${(gameDate ?? "").trim()}|${parts.join(";")}`;
}

export function shouldRunSilentNativeFreezeFallback(params: {
  silent: boolean;
  rulesCount: number;
  signature: string;
  lastRun: NativeFreezeFallbackRunRecord | null;
  nowMs: number;
  cooldownMs?: number;
  failureCooldownMs?: number;
}): boolean {
  if (params.rulesCount <= 0) return false;
  if (!params.silent) return true;
  if (!params.lastRun) return true;
  if (params.lastRun.sig !== params.signature) return true;
  const cooldown = params.lastRun.failed
    ? (params.failureCooldownMs ?? NATIVE_FREEZE_FALLBACK_FAILURE_COOLDOWN_MS)
    : (params.cooldownMs ?? NATIVE_FREEZE_FALLBACK_COOLDOWN_MS);
  return params.nowMs - params.lastRun.atMs >= cooldown;
}
