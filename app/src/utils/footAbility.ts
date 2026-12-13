import type { FieldItem } from "../types";
import { normalizeSearch } from "./text";

export interface FootAbility {
  left: number | null;
  right: number | null;
}

const LEFT_FOOT_RX = /^(left foot|foot left|chan trai|chan thuan trai|do thuan chan trai)$/;
const RIGHT_FOOT_RX = /^(right foot|foot right|chan phai|chan thuan phai|do thuan chan phai)$/;

function normalizeFootName(raw: string): string {
  return normalizeSearch(raw).replace(/[()[\]{}\-_/.,:]+/g, " ").replace(/\s+/g, " ").trim();
}

function parseRating(raw: string): number | null {
  const n = Number(String(raw ?? "").trim().replace(",", "."));
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.max(1, Math.min(20, Math.round(n)));
}

/** Reads the 1–20 left/right foot ratings from a person's loaded fields (draft-aware via `getValue`). */
export function extractFootAbility(
  fields: readonly FieldItem[],
  getValue: (field: FieldItem) => string = (field) => field.value,
): FootAbility {
  let left: number | null = null;
  let right: number | null = null;
  for (const field of fields) {
    if (left !== null && right !== null) break;
    const name = normalizeFootName(field.name);
    if (left === null && LEFT_FOOT_RX.test(name)) left = parseRating(getValue(field));
    else if (right === null && RIGHT_FOOT_RX.test(name)) right = parseRating(getValue(field));
  }
  return { left, right };
}

/** FM-style wording for a 1–20 foot rating (Very Strong … Very Weak). */
export function footRatingWord(value: number): string {
  if (value >= 18) return "Rất mạnh";
  if (value >= 15) return "Mạnh";
  if (value >= 11) return "Khá mạnh";
  if (value >= 8) return "Tạm được";
  if (value >= 4) return "Yếu";
  return "Rất yếu";
}
