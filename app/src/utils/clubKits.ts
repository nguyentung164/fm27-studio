import type { ActionInspectItem, ActionInspectResponse, FieldItem } from "../types";
import { cleanPathLabel, normalizeSearch } from "./text";

export const KIT_STYLE_FIELD_TYPE = 33;
export const FM27_SHIRT_STYLE_COUNT = 56;

export type LicensedKitsInspectState =
  | { status: "idle" }
  | { status: "loading" }
  | {
      status: "licensed" | "custom";
      canToggle: boolean;
      disabled: boolean;
      hint: string;
      actionLabel: string;
    }
  | { status: "unavailable"; message: string };

function parseInspectBool(raw: unknown): boolean | null {
  if (typeof raw === "boolean") return raw;
  if (typeof raw !== "string") return null;
  const s = raw.trim().toLowerCase();
  if (s === "true" || s === "1") return true;
  if (s === "false" || s === "0") return false;
  return null;
}

function parseInspectEventId(item: ActionInspectItem): number {
  const num = item.even?.num;
  if (typeof num === "number" && Number.isFinite(num)) return num;
  if (typeof item.even?.str === "string") {
    const parsed = Number.parseInt(item.even.str.trim(), 10);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

export function parseLicensedKitsInspectResponse(
  res: ActionInspectResponse | null | undefined
): LicensedKitsInspectState {
  if (!res || !res.ok) {
    return {
      status: "unavailable",
      message:
        res?.error?.trim() ||
        "Không đọc được trạng thái áo đấu bản quyền từ FM27.",
    };
  }

  const items = Array.isArray(res.items) ? res.items : [];
  if (items.length === 0) {
    return {
      status: "unavailable",
      message: "FM27 không trả về tùy chọn áo đấu bản quyền cho CLB này.",
    };
  }

  const item =
    items.find(
      (candidate) =>
        parseInspectBool(candidate?.tick?.str) !== null ||
        parseInspectBool(candidate?.acdt?.tick?.str) !== null
    ) ?? items[0];

  const tick =
    parseInspectBool(item?.tick?.str) ??
    parseInspectBool(item?.acdt?.tick?.str);

  if (tick === null) {
    return {
      status: "unavailable",
      message: "Không xác định được trạng thái bật/tắt áo đấu bản quyền.",
    };
  }

  const disabled = parseInspectBool(item?.["726j"]?.str) === true;
  const eventId = parseInspectEventId(item);
  const hint = typeof item?.hint?.str === "string" ? item.hint.str.trim() : "";
  const actionLabel =
    typeof item?.text?.str === "string" ? item.text.str.trim() : "";

  return {
    status: tick ? "licensed" : "custom",
    canToggle: !disabled && eventId > 0,
    disabled,
    hint,
    actionLabel,
  };
}

export type ClubKitPartKind =
  | "shirt"
  | "shorts"
  | "socks"
  | "text"
  | "icon"
  | "other";

export type ClubKitBackStyleMode = "same" | "plain_bg" | "plain_fg" | "box";

export interface ClubKitPartGroup {
  key: string;
  kind: ClubKitPartKind;
  label: string;
  order: number;
  fields: FieldItem[];
}

export interface ClubKitSetGroup {
  key: string;
  shortLabel: string;
  fullLabel: string;
  order: number;
  isGoalkeeper: boolean;
  parts: ClubKitPartGroup[];
  fields: FieldItem[];
}

export interface ClubKitPreviewColors {
  shirtMain: string;
  shirtForeground: string;
  shirtOutline: string;
  shirtNumber: string;
  shirtStyleId: number;
  backStyleMode: ClubKitBackStyleMode;
  shortsMain: string;
  shortsForeground: string;
  shortsOutline: string;
  shortsTrim: string;
  socksMain: string;
  socksForeground: string;
  socksOutline: string;
  socksTrim: string;
  sockStyleId: number;
  textBg: string;
  textFg: string;
  textOutline: string;
  iconBg: string;
  iconOutline: string;
  iconNumber: string;
  hasTextPart: boolean;
  hasIconPart: boolean;
}

const KIT_ROOT_RX = /^(bo do thi dau va mau sac|kits?\s*(?:and|&)\s*colou?rs?|kits?)$/i;

export function isClubKitField(field: FieldItem): boolean {
  return Boolean(field.isKitColor || field.isKitField);
}

export function isKitStyleField(field: FieldItem): boolean {
  if (field.fieldType === KIT_STYLE_FIELD_TYPE) return true;
  if (field.isKitColor || field.kind === "color") return false;
  const norm = normalizeSearch(field.name);
  if (/\b(mat sau|back)\b/.test(norm)) return false;
  return /\b(phong cach|kieu ao|kit style|style)\b/.test(norm);
}

export function isKitBackStyleField(field: FieldItem): boolean {
  if (field.isKitColor || field.kind === "color") return false;
  const norm = normalizeSearch(field.name);
  return /\b(mat sau|back style|back of shirt)\b/.test(norm);
}

export function isKitTypeLabelField(field: FieldItem): boolean {
  if (field.isKitColor || field.kind === "color") return false;
  const norm = normalizeSearch(field.name);
  return norm === "loai" || norm === "type" || norm === "kit item";
}

function stripTrailingParenIndex(label: string): string {
  return label.replace(/\s*\(\d+\)\s*$/, "").trim();
}

function classifyKitSet(rawLabel: string): {
  key: string;
  shortLabel: string;
  order: number;
  isGoalkeeper: boolean;
} {
  const norm = normalizeSearch(rawLabel);
  const isGk = /\b(thu mon|goalkeeper|keeper|gk)\b/.test(norm);

  if (isGk) {
    if (/\b(san nha|home)\b/.test(norm)) {
      return {
        key: "gk_home",
        shortLabel: "Thủ môn nhà",
        order: 3,
        isGoalkeeper: true,
      };
    }
    if (/\b(san khach|away)\b/.test(norm)) {
      return {
        key: "gk_away",
        shortLabel: "Thủ môn khách",
        order: 4,
        isGoalkeeper: true,
      };
    }
    if (/\b(thu ba|thu 3|third|3rd)\b/.test(norm)) {
      return {
        key: "gk_third",
        shortLabel: "Thủ môn thứ 3",
        order: 5,
        isGoalkeeper: true,
      };
    }
    return {
      key: `gk_${norm || "other"}`,
      shortLabel: rawLabel || "Thủ môn",
      order: 6,
      isGoalkeeper: true,
    };
  }

  if (/\b(san nha|home)\b/.test(norm)) {
    return {
      key: "home",
      shortLabel: "Sân nhà",
      order: 0,
      isGoalkeeper: false,
    };
  }
  if (/\b(san khach|away)\b/.test(norm)) {
    return {
      key: "away",
      shortLabel: "Sân khách",
      order: 1,
      isGoalkeeper: false,
    };
  }
  if (/\b(thu ba|thu 3|third|3rd)\b/.test(norm)) {
    return {
      key: "third",
      shortLabel: "Áo thứ ba",
      order: 2,
      isGoalkeeper: false,
    };
  }

  return {
    key: `kit_${norm || "other"}`,
    shortLabel: rawLabel || "Bộ đồ khác",
    order: 10,
    isGoalkeeper: false,
  };
}

function classifyKitPart(rawLabel: string): {
  kind: ClubKitPartKind;
  label: string;
  order: number;
} {
  const cleaned = stripTrailingParenIndex(rawLabel);
  const norm = normalizeSearch(cleaned);

  if (/\b(ao thi dau|shirt|jersey|top)\b/.test(norm)) {
    return { kind: "shirt", label: cleaned || "Áo thi đấu", order: 0 };
  }
  if (/\b(quan thi dau|shorts?)\b/.test(norm)) {
    return { kind: "shorts", label: cleaned || "Quần thi đấu", order: 1 };
  }
  if (/\b(tat thi dau|vo thi dau|socks?)\b/.test(norm)) {
    return { kind: "socks", label: cleaned || "Tất thi đấu", order: 2 };
  }
  if (/\b(chu|text)\b/.test(norm)) {
    return { kind: "text", label: cleaned || "Chữ", order: 3 };
  }
  if (/\b(bieu tuong|icon|badge|crest)\b/.test(norm)) {
    return { kind: "icon", label: cleaned || "Biểu tượng", order: 4 };
  }
  return { kind: "other", label: cleaned || rawLabel || "Màu khác", order: 10 };
}

function splitKitPath(path: string): { setLabel: string; partLabel: string } {
  const cleaned = cleanPathLabel(path);
  const rawSegments = cleaned
    .split(/[>›]/)
    .map((seg) => seg.trim())
    .filter(Boolean);

  const segments =
    rawSegments.length > 1 && KIT_ROOT_RX.test(normalizeSearch(rawSegments[0]))
      ? rawSegments.slice(1)
      : rawSegments;

  if (segments.length >= 2) {
    return {
      setLabel: segments[0],
      partLabel: segments.slice(1).join(" › "),
    };
  }
  if (segments.length === 1) {
    return {
      setLabel: segments[0],
      partLabel: "",
    };
  }
  return { setLabel: "Bộ đồ thi đấu", partLabel: "" };
}

function kitFieldSortRank(field: FieldItem): number {
  if (isKitStyleField(field)) return 0;
  if (isKitBackStyleField(field)) return 1;
  if (field.isKitColor || field.kind === "color") {
    const norm = normalizeSearch(field.name);
    if (/\b(mau tien canh|foreground|secondary)\b/.test(norm)) return 10;
    if (/\b(mau nen|background|main|primary)\b/.test(norm)) return 11;
    if (/\b(mau vien|duong vien|outline|trim|border)\b/.test(norm)) return 12;
    if (/\b(mau so ao|so ao|number)\b/.test(norm)) return 13;
    return 14;
  }
  if (isKitTypeLabelField(field)) return 30;
  return 20;
}

export function groupClubKitFields(fields: FieldItem[]): ClubKitSetGroup[] {
  const setMap = new Map<
    string,
    {
      set: ClubKitSetGroup;
      partMap: Map<string, ClubKitPartGroup>;
      firstSeenOrder: number;
    }
  >();

  let seenCounter = 0;

  for (const field of fields) {
    const { setLabel, partLabel } = splitKitPath(field.path || "");
    const setMeta = classifyKitSet(setLabel);
    let entry = setMap.get(setMeta.key);
    if (!entry) {
      entry = {
        set: {
          key: setMeta.key,
          shortLabel: setMeta.shortLabel,
          fullLabel: setLabel || setMeta.shortLabel,
          order: setMeta.order,
          isGoalkeeper: setMeta.isGoalkeeper,
          parts: [],
          fields: [],
        },
        partMap: new Map(),
        firstSeenOrder: seenCounter++,
      };
      setMap.set(setMeta.key, entry);
    }

    entry.set.fields.push(field);

    const partMeta = classifyKitPart(partLabel);
    const partKey = `${partMeta.kind}:${normalizeSearch(partMeta.label) || "default"}`;
    let part = entry.partMap.get(partKey);
    if (!part) {
      part = {
        key: partKey,
        kind: partMeta.kind,
        label: partMeta.label,
        order: partMeta.order,
        fields: [],
      };
      entry.partMap.set(partKey, part);
      entry.set.parts.push(part);
    }
    part.fields.push(field);
  }

  const orderedEntries = Array.from(setMap.values()).sort((a, b) => {
    if (a.set.order !== b.set.order) return a.set.order - b.set.order;
    return a.firstSeenOrder - b.firstSeenOrder;
  });

  for (const entry of orderedEntries) {
    entry.set.parts.sort((a, b) => a.order - b.order);
    for (const part of entry.set.parts) {
      part.fields.sort((a, b) => kitFieldSortRank(a) - kitFieldSortRank(b));
    }
  }

  return orderedEntries.map((entry) => entry.set);
}

function pickRoleHex(
  part: ClubKitPartGroup | undefined,
  roleRx: RegExp,
  getHex: (field: FieldItem) => string | null
): string | null {
  if (!part) return null;
  for (const field of part.fields) {
    if (!field.isKitColor && field.kind !== "color") continue;
    const norm = normalizeSearch(field.name);
    if (roleRx.test(norm)) {
      const hex = getHex(field);
      if (hex) return hex;
    }
  }
  return null;
}

export function parseKitStyleNumber(
  rawValue: string | undefined,
  min = 1,
  max = FM27_SHIRT_STYLE_COUNT
): number | null {
  if (!rawValue) return null;
  const trimmed = rawValue.trim();
  if (!trimmed) return null;
  const direct = Number.parseInt(trimmed, 10);
  if (Number.isFinite(direct)) {
    if (direct >= min && direct <= max) return direct;
    // Handle 0-based style index from FM27 if ever returned as 0..55
    if (min === 1 && direct === 0) return 1;
    return Math.max(min, Math.min(max, direct));
  }
  const m = trimmed.match(/(\d+)/);
  if (m) {
    const n = Number.parseInt(m[1], 10);
    if (Number.isFinite(n)) {
      return Math.max(min, Math.min(max, n));
    }
  }
  return null;
}

export function parseBackStyleMode(rawText: string | undefined): ClubKitBackStyleMode {
  const norm = normalizeSearch(rawText || "");
  if (!norm) return "same";
  if (/\b(giong mat truoc|same as front|same)\b/.test(norm)) return "same";
  if (/\b(o vuong|hop|panel|box|patch|khung)\b/.test(norm)) return "box";
  if (/\b(tien canh|foreground|mau 2|secondary)\b/.test(norm)) return "plain_fg";
  if (/\b(tron|plain|solid|mau nen|background)\b/.test(norm)) return "plain_bg";
  return "same";
}

const BG_COLOR_RX = /\b(mau nen|background|main|primary)\b/;
const FG_COLOR_RX = /\b(mau tien canh|foreground|secondary)\b/;
const OUTLINE_COLOR_RX = /\b(mau vien|duong vien|outline|trim|border)\b/;
const NUMBER_COLOR_RX = /\b(mau so ao|so ao|number)\b/;

export function resolveKitPreviewColors(
  kitSet: ClubKitSetGroup,
  getHex: (field: FieldItem) => string | null,
  getValue?: (field: FieldItem) => string
): ClubKitPreviewColors {
  const shirtPart = kitSet.parts.find((p) => p.kind === "shirt");
  const shortsPart = kitSet.parts.find((p) => p.kind === "shorts");
  const socksPart = kitSet.parts.find((p) => p.kind === "socks");
  const iconPart = kitSet.parts.find((p) => p.kind === "icon");
  const textPart = kitSet.parts.find((p) => p.kind === "text");

  const shirtMain =
    pickRoleHex(shirtPart, BG_COLOR_RX, getHex) ??
    pickRoleHex(iconPart, BG_COLOR_RX, getHex) ??
    pickRoleHex(textPart, BG_COLOR_RX, getHex) ??
    "#334155";
  const shirtForeground =
    pickRoleHex(shirtPart, FG_COLOR_RX, getHex) ??
    pickRoleHex(textPart, FG_COLOR_RX, getHex) ??
    "#F8FAFC";
  const shirtOutline =
    pickRoleHex(shirtPart, OUTLINE_COLOR_RX, getHex) ??
    pickRoleHex(iconPart, OUTLINE_COLOR_RX, getHex) ??
    shirtForeground;
  const shirtNumber =
    pickRoleHex(shirtPart, NUMBER_COLOR_RX, getHex) ??
    pickRoleHex(iconPart, NUMBER_COLOR_RX, getHex) ??
    shirtForeground;

  const shortsMain =
    pickRoleHex(shortsPart, BG_COLOR_RX, getHex) ?? shirtForeground;
  const shortsForeground =
    pickRoleHex(shortsPart, FG_COLOR_RX, getHex) ?? shirtMain;
  const shortsOutline =
    pickRoleHex(shortsPart, OUTLINE_COLOR_RX, getHex) ?? shortsForeground;

  const socksMain =
    pickRoleHex(socksPart, BG_COLOR_RX, getHex) ?? shirtMain;
  const socksForeground =
    pickRoleHex(socksPart, FG_COLOR_RX, getHex) ?? shirtForeground;
  const socksOutline =
    pickRoleHex(socksPart, OUTLINE_COLOR_RX, getHex) ?? socksForeground;

  const textBg = pickRoleHex(textPart, BG_COLOR_RX, getHex) ?? shirtMain;
  const textFg = pickRoleHex(textPart, FG_COLOR_RX, getHex) ?? shirtForeground;
  const textOutline =
    pickRoleHex(textPart, OUTLINE_COLOR_RX, getHex) ?? shirtOutline;

  const iconBg = pickRoleHex(iconPart, BG_COLOR_RX, getHex) ?? shirtMain;
  const iconOutline =
    pickRoleHex(iconPart, OUTLINE_COLOR_RX, getHex) ?? shirtOutline;
  const iconNumber =
    pickRoleHex(iconPart, NUMBER_COLOR_RX, getHex) ?? shirtNumber;

  const readVal = (f: FieldItem) =>
    getValue ? getValue(f) : f.value || f.displayValue || "";

  const shirtStyleField = shirtPart?.fields.find(isKitStyleField);
  const shirtStyleId =
    (shirtStyleField
      ? parseKitStyleNumber(readVal(shirtStyleField), 1, FM27_SHIRT_STYLE_COUNT)
      : null) ?? 1;

  const backStyleField = shirtPart?.fields.find(isKitBackStyleField);
  const backStyleMode = backStyleField
    ? parseBackStyleMode(backStyleField.displayValue || readVal(backStyleField))
    : "same";

  const sockStyleField = socksPart?.fields.find(isKitStyleField);
  const rawSockStyle = sockStyleField
    ? parseKitStyleNumber(readVal(sockStyleField), 1, 14)
    : null;
  const sockStyleId =
    rawSockStyle !== null
      ? rawSockStyle >= 10 && rawSockStyle <= 14
        ? rawSockStyle
        : Math.max(10, Math.min(14, rawSockStyle + 9))
      : 10;

  return {
    shirtMain,
    shirtForeground,
    shirtOutline,
    shirtNumber,
    shirtStyleId,
    backStyleMode,
    shortsMain,
    shortsForeground,
    shortsOutline,
    shortsTrim: shortsForeground,
    socksMain,
    socksForeground,
    socksOutline,
    socksTrim: socksForeground,
    sockStyleId,
    textBg,
    textFg,
    textOutline,
    iconBg,
    iconOutline,
    iconNumber,
    hasTextPart: Boolean(textPart && textPart.fields.length > 0),
    hasIconPart: Boolean(iconPart && iconPart.fields.length > 0),
  };
}

export function parseHexRgb(hex: string): [number, number, number] {
  const clean = (hex || "").trim().replace(/^#/, "");
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    return [
      Number.parseInt(clean.slice(0, 2), 16),
      Number.parseInt(clean.slice(2, 4), 16),
      Number.parseInt(clean.slice(4, 6), 16),
    ];
  }
  return [51, 65, 85];
}

/**
 * Exact FM27 3-channel RGB kit mask recolouring (`SI.UI.RecolourColours`):
 * - Red channel   -> Background (`Màu nền`)
 * - Green channel -> Foreground (`Màu tiền cảnh`)
 * - Blue channel  -> Outline / Trim (`Màu viền`)
 * When `effectRgba` is provided (FM27 shorts/socks `effect` overlay), multiplies
 * the recoloured RGB by the grayscale shading layer while preserving alpha.
 */
export function recolourFm27KitMask(
  maskRgba: Uint8ClampedArray,
  bgHex: string,
  fgHex: string,
  outlineHex: string,
  effectRgba?: Uint8ClampedArray | null
): Uint8ClampedArray {
  const [bgR, bgG, bgB] = parseHexRgb(bgHex);
  const [fgR, fgG, fgB] = parseHexRgb(fgHex);
  const [olR, olG, olB] = parseHexRgb(outlineHex);
  const out = new Uint8ClampedArray(maskRgba.length);
  const hasEffect = Boolean(effectRgba && effectRgba.length === maskRgba.length);

  for (let i = 0; i < maskRgba.length; i += 4) {
    const a = maskRgba[i + 3];
    if (a === 0) {
      out[i] = 0;
      out[i + 1] = 0;
      out[i + 2] = 0;
      out[i + 3] = 0;
      continue;
    }

    const r = maskRgba[i] / 255;
    const g = maskRgba[i + 1] / 255;
    const b = maskRgba[i + 2] / 255;

    let outR = r * bgR + g * fgR + b * olR;
    let outG = r * bgG + g * fgG + b * olG;
    let outB = r * bgB + g * fgB + b * olB;

    if (hasEffect && effectRgba) {
      const ea = effectRgba[i + 3] / 255;
      if (ea > 0) {
        const er = effectRgba[i] / 255;
        const eg = effectRgba[i + 1] / 255;
        const eb = effectRgba[i + 2] / 255;
        outR = outR * (1 - ea + ea * er);
        outG = outG * (1 - ea + ea * eg);
        outB = outB * (1 - ea + ea * eb);
      }
    }

    out[i] = outR > 255 ? 255 : outR < 0 ? 0 : Math.round(outR);
    out[i + 1] = outG > 255 ? 255 : outG < 0 ? 0 : Math.round(outG);
    out[i + 2] = outB > 255 ? 255 : outB < 0 ? 0 : Math.round(outB);
    out[i + 3] = a;
  }
  return out;
}
