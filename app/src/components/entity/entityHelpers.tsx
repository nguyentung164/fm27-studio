import React from "react";
import { HeartPulse, Loader2, Repeat } from "lucide-react";
import type {
  EntityResponse,
  FieldItem,
  RamInjuryEntry,
  SquadPlayer,
} from "../../types";
import { isValidIsoDate } from "../../utils/fieldMeta";
import {
  classifyInjurySeverity,
  formatInjuryDaysRange,
  matchInjuryEntry,
} from "../../utils/injuryCatalog";
import { normalizeSearch } from "../../utils/text";

export const CLUB_COLOR_SWATCHES = [
  { name: "Man Utd Red", hex: "#DA291C" },
  { name: "Chelsea Blue", hex: "#034694" },
  { name: "Real White", hex: "#F8FAFC" },
  { name: "Dortmund Yellow", hex: "#FDE100" },
  { name: "Celtic Green", hex: "#018749" },
  { name: "Obsidian", hex: "#111827" },
  { name: "Gold", hex: "#D4AF37" },
  { name: "Sky Blue", hex: "#6CABDD" },
] as const;

export const CLUB_BALANCE_RX =
  /\b(so du|so du tong|overall balance|balance)\b/i;
export const CLUB_BALANCE_EXCLUDE_RX =
  /\b(remaining|con lai|luong|wage|no|debt|ve|ticket)\b/i;
export const CLUB_TRANSFER_BUDGET_RX =
  /\b(ngan sach chuyen nhuong|transfer budget)\b/i;
export const CLUB_TRANSFER_EXCLUDE_RX =
  /\b(remaining|con lai|phan tram|percentage|ty le)\b/i;

export const STAFF_EXCLUDE_PATH_RX =
  /(chi so an|hidden|vai tro nhan vien|staff role|xu huong|tendenc|vi tri|position)/i;

export const DOB_FIELD_RX = /\b(ngay sinh|date of birth|dob|birthday|birth date)\b/i;
export const CONTRACT_EXPIRY_FIELD_RX =
  /\b(het han|han hop dong|expir|contract end|ket thuc)\b/i;
export const HIDDEN_PERSONALITY_ATTR_RX =
  /\b(tham vong|ambition|chuyen nghiep|professionalism|trung thanh|loyalty|ap luc|pressure|khi chat|tinh khi|diem tinh|binh tinh cam xuc|temperament|the thao|sportsmanship|thich nghi|adaptability)\b/i;

const HEIGHT_FIELD_RX = /\b(chieu cao|height)\b/i;
const WEIGHT_FIELD_RX = /\b(can nang|weight)\b/i;
const ACTIVE_INJURY_FIELD_RX = /\b(chan thuong|injury)\b/i;
const ACTIVE_INJURY_EXCLUDE_RX =
  /\b(de chan thuong|kha nang chan thuong|proneness|prone|ngay|date|return|hoi phuc|ban|treo gio|count|so lan|lich su|history)\b/i;
const EMPTY_PLACEHOLDER_RX = /^(?:—|-|none|khong|chua chon|n\/a|null|0)$/i;

export function numTone(val: number, min: number, max: number, dark: boolean): string {
  const ratio = (val - min) / Math.max(1, max - min);
  if (ratio >= 0.8) return dark ? "text-[#30d158]" : "text-[#15803d]";
  if (ratio >= 0.65) return dark ? "text-[#38bdf8]" : "text-[#0369a1]";
  if (ratio >= 0.45) return dark ? "text-[#f4b731]" : "text-[#b45309]";
  return "ink-muted";
}

export function barTone(val: number, min: number, max: number): string {
  const ratio = (val - min) / Math.max(1, max - min);
  if (ratio >= 0.8) return "#22d36b";
  if (ratio >= 0.65) return "#38bdf8";
  if (ratio >= 0.45) return "#f4b731";
  return "#6e778c";
}

export function invertedNumTone(val: number, dark: boolean): string {
  if (val <= 5) return dark ? "text-[#30d158]" : "text-[#15803d]";
  if (val <= 9) return dark ? "text-[#38bdf8]" : "text-[#0369a1]";
  if (val <= 13) return dark ? "text-[#f4b731]" : "text-[#b45309]";
  return dark ? "text-[#fb7185]" : "text-[#e11d48]";
}

export function invertedBarTone(val: number): string {
  if (val <= 5) return "#22d36b";
  if (val <= 9) return "#38bdf8";
  if (val <= 13) return "#f4b731";
  return "#f43f5e";
}

export function fatigueTone(
  val: number,
  dark: boolean
): { text: string; bar: string; label: string } {
  if (val <= 0) {
    return {
      text: dark ? "text-[#30d158]" : "text-[#15803d]",
      bar: "#22d36b",
      label: "Sung mãn",
    };
  }
  if (val <= 250) {
    return {
      text: dark ? "text-[#38bdf8]" : "text-[#0369a1]",
      bar: "#38bdf8",
      label: "Ổn định",
    };
  }
  if (val <= 600) {
    return {
      text: dark ? "text-[#f4b731]" : "text-[#b45309]",
      bar: "#f4b731",
      label: "Hơi mệt",
    };
  }
  return {
    text: dark ? "text-[#ff6b72]" : "text-[#dc2626]",
    bar: "#ff4d57",
    label: "Quá tải",
  };
}

export function isFloatNumericField(f: FieldItem): boolean {
  if (f.step !== undefined && !Number.isInteger(f.step)) return true;
  return /^-?\d+\.\d+$/.test((f.value ?? "").trim());
}

export function clampSafeNumeric(
  raw: string,
  fallback: string,
  min?: number,
  max?: number,
  skipZero = false,
  isFloat = false
): string {
  const trimmed = raw.trim();
  if (
    trimmed === "" ||
    trimmed === "-" ||
    trimmed === "+" ||
    trimmed === "." ||
    trimmed === "-."
  ) {
    return fallback;
  }
  const parsed = isFloat ? parseFloat(trimmed) : parseInt(trimmed, 10);
  if (Number.isNaN(parsed) || !Number.isFinite(parsed)) return fallback;
  let next = parsed;
  if (min !== undefined) next = Math.max(min, next);
  if (max !== undefined) next = Math.min(max, next);
  if (skipZero && next === 0) next = 1;
  return String(next);
}

export function calcRemainingContractLabel(
  isoDate: string,
  refYear?: number
): string | null {
  if (!isValidIsoDate(isoDate)) return null;
  const targetYear = parseInt(isoDate.slice(0, 4), 10);
  const currentYear =
    refYear !== undefined && Number.isFinite(refYear)
      ? Math.floor(refYear)
      : new Date().getFullYear();
  const diff = targetYear - currentYear;
  if (diff > 0) return `Còn ~${diff} năm`;
  if (diff === 0) return "Hết hạn năm nay";
  return `Đã qua ${Math.abs(diff)} năm`;
}

export function parseRgba(
  src: string
): { r: number; g: number; b: number; hex: string } | null {
  const m = src.match(/RGBA\s*\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (!m) return null;
  const r = Math.max(0, Math.min(255, Number(m[1])));
  const g = Math.max(0, Math.min(255, Number(m[2])));
  const b = Math.max(0, Math.min(255, Number(m[3])));
  const hex = `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`.toUpperCase();
  return { r, g, b, hex };
}

export function isCompactNumericAttr(f: FieldItem): boolean {
  return (
    f.semanticType === "attr20" ||
    (f.semanticType === "number" && f.max !== undefined && f.max <= 200)
  );
}

export function isHiddenNumericAttr20(f: FieldItem): boolean {
  return (
    f.semanticType === "attr20" ||
    (f.semanticType === "number" &&
      f.kind === "number" &&
      f.max !== undefined &&
      f.max <= 20 &&
      (f.min === undefined || f.min >= 0))
  );
}

export interface EntityHeroSummaryMetrics {
  heightCm: number | null;
  weightKg: number | null;
  weeklyWage: number | string | null;
  clubWageBudget: number | null;
  activeInjuryText: string | null;
  isInjured: boolean;
}

function parsePositiveNum(raw: string | number | undefined | null): number | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw === "number") {
    return Number.isFinite(raw) && raw > 0 ? raw : null;
  }
  const n = parseFloat(String(raw).trim());
  return Number.isFinite(n) && n > 0 ? n : null;
}

function sanitizeInjuryText(raw: string | undefined | null): string | null {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) return null;
  if (/^(?:db_\d+_\d+|p_\d+|c_\d+|ref_)/i.test(trimmed)) return null;
  if (EMPTY_PLACEHOLDER_RX.test(normalizeSearch(trimmed))) return null;
  return trimmed;
}

export function extractEntityHeroMetrics(
  entity: EntityResponse,
  getValue: (f: FieldItem) => string,
  matchedSquadPlayer?: SquadPlayer
): EntityHeroSummaryMetrics {
  let heightCm: number | null = null;
  let weightKg: number | null = null;
  let weeklyWage: number | string | null = null;
  let clubWageBudget: number | null = null;
  let activeInjuryText: string | null = null;

  if (entity.kind === "person") {
    for (const f of entity.fields) {
      const normName = normalizeSearch(f.name);
      if (f.semanticType === "measurement") {
        const unitLower = (f.unit ?? "").trim().toLowerCase();
        if (heightCm === null && (unitLower === "cm" || HEIGHT_FIELD_RX.test(normName))) {
          const parsed = parsePositiveNum(getValue(f));
          if (parsed !== null && parsed >= 120 && parsed <= 250) {
            heightCm = parsed;
          }
        } else if (weightKg === null && (unitLower === "kg" || WEIGHT_FIELD_RX.test(normName))) {
          const parsed = parsePositiveNum(getValue(f));
          if (parsed !== null && parsed >= 35 && parsed <= 180) {
            weightKg = parsed;
          }
        }
      } else if (weeklyWage === null && f.semanticType === "wage") {
        const raw = getValue(f);
        const parsed = parsePositiveNum(raw);
        if (parsed !== null) {
          weeklyWage = parsed;
        } else if (f.displayValue && f.displayValue.trim()) {
          weeklyWage = f.displayValue.trim();
        }
      }

      if (!activeInjuryText) {
        if (f.dbTableType === 6) {
          const candidate = sanitizeInjuryText(f.displayValue || getValue(f));
          if (candidate) activeInjuryText = candidate;
        } else if (
          f.kind !== "number" &&
          f.kind !== "date" &&
          f.kind !== "boolean" &&
          f.kind !== "bool" &&
          ACTIVE_INJURY_FIELD_RX.test(normName) &&
          !ACTIVE_INJURY_EXCLUDE_RX.test(normName)
        ) {
          const candidate = sanitizeInjuryText(f.displayValue || getValue(f));
          if (candidate) activeInjuryText = candidate;
        }
      }
    }

    if (heightCm === null) {
      heightCm =
        parsePositiveNum(entity.height) ?? parsePositiveNum(matchedSquadPlayer?.height);
    }
    if (weeklyWage === null && matchedSquadPlayer?.wage !== undefined && matchedSquadPlayer?.wage !== null && String(matchedSquadPlayer.wage).trim() !== "") {
      weeklyWage = matchedSquadPlayer.wage;
    }
    if (!activeInjuryText) {
      activeInjuryText = sanitizeInjuryText(matchedSquadPlayer?.injuryText);
    }
  } else if (entity.kind === "club") {
    for (const f of entity.fields) {
      if (f.semanticType === "wage") {
        const parsed = parsePositiveNum(getValue(f));
        if (parsed !== null) {
          clubWageBudget = parsed;
          break;
        }
      }
    }
    if (clubWageBudget === null) {
      clubWageBudget = parsePositiveNum(entity.wageBudget);
    }
  }

  return {
    heightCm,
    weightKg,
    weeklyWage,
    clubWageBudget,
    activeInjuryText,
    isInjured: Boolean(activeInjuryText || matchedSquadPlayer?.isInjured),
  };
}

export interface InjuryCatalogBadgeProps {
  injuryText: string;
  injuryCatalog?: RamInjuryEntry[];
  dark: boolean;
  showInjuryName?: boolean;
  onOpenInjuryDictionary?: (initialQuery?: string) => void;
}

export const InjuryCatalogBadge: React.FC<InjuryCatalogBadgeProps> = ({
  injuryText,
  injuryCatalog,
  dark,
  showInjuryName = true,
  onOpenInjuryDictionary,
}) => {
  const trimmed = injuryText.trim();
  if (!trimmed) return null;

  const matched = matchInjuryEntry(trimmed, injuryCatalog ?? []);
  const severity = matched ? classifyInjurySeverity(matched) : null;
  const daysRange = matched ? formatInjuryDaysRange(matched) : null;
  const isRecurring = Boolean(matched?.isRecurring);

  const severityTone = severity
    ? dark
      ? severity.darkClass
      : severity.lightClass
    : dark
    ? "bg-rose-500/18 text-rose-300"
    : "bg-rose-500/14 text-rose-700";

  const tooltip = matched
    ? `${matched.name}${severity ? ` · Mức độ: ${severity.label}` : ""}${
        daysRange && daysRange !== "—" ? ` · Hồi phục: ${daysRange}` : ""
      }${isRecurring ? " · Dễ tái phát" : ""}${
        onOpenInjuryDictionary ? " — Bấm để tra cứu Từ điển Chấn thương" : ""
      }`
    : onOpenInjuryDictionary
    ? `${trimmed} — Bấm để tra cứu trong Từ điển Chấn thương`
    : trimmed;

  const inner = (
    <>
      {showInjuryName && (
        <span className="inline-flex items-center gap-1 font-semibold truncate max-w-[180px]">
          <HeartPulse className="w-3 h-3 shrink-0" />
          <span className="truncate">{trimmed}</span>
        </span>
      )}
      {severity && (
        <span
          className={`px-1.5 py-0.5 rounded-full text-[9.5px] font-bold leading-none shrink-0 ${severityTone}`}
        >
          {severity.label}
        </span>
      )}
      {daysRange && daysRange !== "—" && (
        <span className="px-1.5 py-0.5 rounded-full surface-well ink-secondary text-[9.5px] font-semibold tabular-nums leading-none shrink-0">
          {daysRange}
        </span>
      )}
      {isRecurring && (
        <span
          className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[9.5px] font-bold leading-none shrink-0 ${
            dark
              ? "bg-amber-500/20 text-amber-300"
              : "bg-amber-500/16 text-amber-800"
          }`}
        >
          <Repeat className="w-2.5 h-2.5 shrink-0" />
          <span>Tái phát</span>
        </span>
      )}
    </>
  );

  if (onOpenInjuryDictionary) {
    return (
      <button
        type="button"
        onClick={() => onOpenInjuryDictionary(matched?.name || trimmed)}
        title={tooltip}
        className={`inline-flex flex-wrap items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] transition cursor-pointer hover:brightness-110 ${
          showInjuryName
            ? dark
              ? "bg-rose-500/14 text-rose-300"
              : "bg-rose-500/12 text-rose-700"
            : "surface-elevated"
        }`}
      >
        {inner}
      </button>
    );
  }

  return (
    <span
      title={tooltip}
      className={`inline-flex flex-wrap items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] ${
        showInjuryName
          ? dark
            ? "bg-rose-500/14 text-rose-300"
            : "bg-rose-500/12 text-rose-700"
          : "surface-elevated"
      }`}
    >
      {inner}
    </span>
  );
};

export function EditorSkeleton() {
  return (
    <div
      className="space-y-2.5 pb-6 animate-enter min-w-0"
      aria-busy="true"
      aria-label="Đang tải dữ liệu FM27"
    >
      {/* Compact Hero Skeleton */}
      <section className="surface-hero rounded-xl px-4 py-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3.5">
          <div className="flex items-center gap-3.5 flex-1 min-w-0">
            <div className="w-24 h-24 rounded-2xl skeleton shrink-0" />
            <div className="flex-1 min-w-0 space-y-2">
              <div className="flex items-center gap-1.5">
                <div className="h-4 w-16 rounded-full skeleton" />
                <div className="h-4 w-20 rounded-full skeleton" />
                <div className="h-4 w-20 rounded-full skeleton" />
              </div>
              <div className="h-5 w-56 max-w-full rounded-lg skeleton" />
              <div className="flex flex-wrap gap-1.5">
                <div className="h-7 w-28 rounded-lg skeleton" />
                <div className="h-7 w-20 rounded-lg skeleton" />
                <div className="h-7 w-28 rounded-lg skeleton" />
                <div className="h-7 w-20 rounded-lg skeleton" />
              </div>
            </div>
          </div>
          <div className="w-[116px] h-[116px] rounded-full skeleton shrink-0 self-center" />
        </div>
      </section>

      {/* Single-Row Tabs + Inline Search Skeleton */}
      <div className="surface-card rounded-xl p-1.5 flex items-center justify-between gap-2">
        <div className="h-7 w-[460px] max-w-full rounded-lg skeleton" />
        <div className="h-7 w-40 rounded-lg skeleton shrink-0" />
      </div>

      {/* Compact CA/PA Strip Skeleton */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-14 rounded-xl skeleton" />
        ))}
      </div>

      {/* 3-Column Inspector Skeleton */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
        {[0, 1, 2].map((col) => (
          <div key={col} className="surface-card rounded-xl overflow-hidden">
            <div className="surface-elevated px-3 py-2 flex items-center justify-between">
              <div className="h-3 w-20 rounded skeleton" />
              <div className="h-3 w-10 rounded skeleton" />
            </div>
            <div className="p-1.5 space-y-1">
              {Array.from({ length: 10 }).map((_, idx) => (
                <div key={idx} className="flex items-center gap-2 px-1.5 py-1">
                  <div className="h-3 w-24 rounded skeleton shrink-0" />
                  <div className="h-1.5 flex-1 rounded-full skeleton" />
                  <div className="h-4 w-7 rounded skeleton shrink-0" />
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>

      <div className="flex items-center justify-center gap-2 text-[11.5px] ink-muted pt-0.5">
        <Loader2 className="w-3.5 h-3.5 text-accent animate-spin" />
        <span>Đang đọc dữ liệu trực tiếp từ nhân C++ của FM27...</span>
      </div>
    </div>
  );
}
