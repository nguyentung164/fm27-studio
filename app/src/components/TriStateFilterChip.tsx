import React from "react";
import { cycleTriState, type TriStateValue } from "../utils/entityTabs";

export interface TriStateFilterChipProps {
  /** Base Vietnamese filter label (e.g. "Nữ", "Nhân sự", "Newgen") */
  label: string;
  value: TriStateValue;
  onChange: (next: TriStateValue) => void;
  /** Optional custom text overrides per state */
  anyLabel?: string;
  onlyLabel?: string;
  excludeLabel?: string;
  /** Optional custom tooltip override */
  title?: string;
  /** Compact height (`h-7`) vs standard (`h-8`) */
  compact?: boolean;
  disabled?: boolean;
  /** Theme flag (auto-detects document html.dark when omitted) */
  dark?: boolean;
  className?: string;
}

function resolveDark(dark?: boolean): boolean {
  if (typeof dark === "boolean") return dark;
  if (typeof document !== "undefined") {
    return document.documentElement.classList.contains("dark");
  }
  return true;
}

export const TriStateFilterChip: React.FC<TriStateFilterChipProps> = ({
  label,
  value,
  onChange,
  anyLabel,
  onlyLabel,
  excludeLabel,
  title,
  compact = true,
  disabled = false,
  dark,
  className = "",
}) => {
  const isDark = resolveDark(dark);

  const textAny = anyLabel ?? label;
  const textOnly = onlyLabel ?? `Chỉ ${label}`;
  const textExclude = excludeLabel ?? `Ẩn ${label}`;

  const displayLabel =
    value === "only" ? textOnly : value === "exclude" ? textExclude : textAny;

  const symbol = value === "only" ? "✓" : value === "exclude" ? "✕" : "−";

  const stateDescription =
    value === "any"
      ? `Tất cả (không lọc ${label})`
      : value === "only"
      ? textOnly
      : textExclude;

  const resolvedTitle =
    title ??
    `Lọc ${label} — Đang chọn: ${stateDescription}. Nhấn để chuyển qua 3 trạng thái: Tất cả (−) → ${textOnly} (✓) → ${textExclude} (✕).`;

  const pillToneClass =
    value === "only"
      ? isDark
        ? "bg-emerald-500/18 text-emerald-300 hover:bg-emerald-500/24"
        : "bg-emerald-500/15 text-emerald-700 hover:bg-emerald-500/22"
      : value === "exclude"
      ? isDark
        ? "bg-rose-500/18 text-rose-300 hover:bg-rose-500/24"
        : "bg-rose-500/14 text-rose-700 hover:bg-rose-500/20"
      : "btn-tonal ink-secondary hover:ink-primary";

  const circleToneClass =
    value === "only"
      ? isDark
        ? "bg-emerald-400/25 text-emerald-200"
        : "bg-emerald-600/20 text-emerald-800"
      : value === "exclude"
      ? isDark
        ? "bg-rose-400/25 text-rose-200"
        : "bg-rose-600/20 text-rose-800"
      : isDark
      ? "bg-white/10 text-slate-400"
      : "bg-slate-900/10 text-slate-500";

  const sizeClass = compact
    ? "h-7 pl-1.5 pr-2.5 text-[11px] gap-1.5"
    : "h-8 pl-2 pr-3 text-[11.5px] gap-1.5";

  return (
    <button
      type="button"
      disabled={disabled}
      data-state={value}
      aria-label={`${label}: ${stateDescription}`}
      title={resolvedTitle}
      onClick={() => {
        if (disabled) return;
        onChange(cycleTriState(value));
      }}
      className={`rounded-full font-semibold inline-flex items-center select-none transition cursor-pointer outline-none whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed ${sizeClass} ${pillToneClass} ${className}`.trim()}
    >
      <span
        aria-hidden="true"
        className={`w-4 h-4 rounded-full inline-flex items-center justify-center text-[10px] font-bold leading-none shrink-0 ${circleToneClass}`}
      >
        {symbol}
      </span>
      <span className="leading-none">{displayLabel}</span>
    </button>
  );
};
