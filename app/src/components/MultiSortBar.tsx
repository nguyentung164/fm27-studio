import React from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, ListOrdered, RotateCcw, X } from "lucide-react";
import type { MultiSortController, SortDirection } from "../utils/tableSort";

export interface SortHeaderIndicatorProps {
  /** 0-based priority index in active sort rules, or -1 if inactive */
  ruleIndex: number;
  dir?: SortDirection;
  /** Always show order number badge (1, 2, 3...) when active */
  showOrderNumber?: boolean;
}

/**
 * Compact header sort indicator with numbered order badge (1, 2, 3...).
 * Zero-border compliant.
 */
export const SortHeaderIndicator: React.FC<SortHeaderIndicatorProps> = ({
  ruleIndex,
  dir,
  showOrderNumber = true,
}) => {
  if (ruleIndex < 0 || !dir) {
    return (
      <ArrowUpDown className="w-3 h-3 opacity-35 group-hover/sort:opacity-75 transition-opacity shrink-0" />
    );
  }
  return (
    <span className="inline-flex items-center gap-0.5 shrink-0">
      {dir === "desc" ? (
        <ArrowDown className="w-3.5 h-3.5 text-accent shrink-0" />
      ) : (
        <ArrowUp className="w-3.5 h-3.5 text-accent shrink-0" />
      )}
      {showOrderNumber && (
        <span
          aria-label={`Thứ tự sắp xếp ${ruleIndex + 1}`}
          className="inline-flex items-center justify-center min-w-[14px] h-[14px] px-0.5 rounded-full bg-accent-soft text-accent text-[9px] font-bold leading-none tabular-nums shrink-0"
        >
          {ruleIndex + 1}
        </span>
      )}
    </span>
  );
};

export interface MultiSortToggleButtonProps<K extends string> {
  sort: MultiSortController<K>;
  compact?: boolean;
}

/**
 * Compact toolbar toggle button that lets users click headers sequentially
 * for multi-sort without holding Shift (Shift+Click always works too).
 */
export function MultiSortToggleButton<K extends string>({
  sort,
  compact = false,
}: MultiSortToggleButtonProps<K>) {
  const count = sort.rules.length;
  return (
    <button
      type="button"
      onClick={() => sort.setMultiMode((prev) => !prev)}
      title={
        sort.multiMode
          ? "Chế độ Sắp xếp đa cột đang BẬT — bấm từng cột để thêm thứ tự (1, 2, 3...). Bấm lại để về sắp xếp đơn."
          : "Bật Sắp xếp đa cột (hoặc giữ Shift+Click vào tiêu đề cột bất kỳ)"
      }
      className={`${
        compact ? "h-7 px-2 text-[11px]" : "h-8 px-2.5 text-[11.5px]"
      } rounded-lg font-semibold inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap ${
        sort.multiMode
          ? "bg-accent-soft text-accent"
          : "btn-tonal ink-secondary hover:text-[var(--ink-primary)]"
      }`}
    >
      <ListOrdered className="w-3.5 h-3.5 shrink-0" />
      <span>Đa cột</span>
      {count > 1 && (
        <span className="inline-flex items-center justify-center min-w-[16px] h-[16px] px-1 rounded-full bg-accent text-[#04140d] text-[9.5px] font-extrabold leading-none tabular-nums">
          {count}
        </span>
      )}
    </button>
  );
}

export interface MultiSortChainBarProps<K extends string> {
  sort: MultiSortController<K>;
  labels: Record<K, string>;
}

/**
 * Compact active sort-order summary bar shown when >1 sort rule is active
 * or when Multi-Sort mode is toggled ON. Lets users flip direction, remove a level,
 * or reset to default in 1 click.
 */
export function MultiSortChainBar<K extends string>({
  sort,
  labels,
}: MultiSortChainBarProps<K>) {
  if (sort.rules.length <= 1 && !sort.multiMode) return null;

  return (
    <div className="flex flex-wrap items-center gap-1.5 px-3 py-1.5 surface-well text-[11px]">
      <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold ink-muted shrink-0">
        <ListOrdered className="w-3 h-3 text-accent" />
        <span>Thứ tự sắp xếp:</span>
      </span>

      {sort.rules.map((rule, idx) => (
        <span
          key={rule.key}
          className="inline-flex items-center gap-1 h-6 pl-1 pr-1 rounded-full surface-elevated text-[11px] font-semibold ink-primary"
        >
          <span className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-accent-soft text-accent text-[9.5px] font-bold tabular-nums shrink-0">
            {idx + 1}
          </span>
          <button
            type="button"
            onClick={() => sort.flipKey(rule.key)}
            title="Bấm để đảo chiều tăng / giảm"
            className="inline-flex items-center gap-0.5 px-0.5 hover:text-[var(--accent)] transition cursor-pointer"
          >
            <span>{labels[rule.key] ?? rule.key}</span>
            {rule.dir === "desc" ? (
              <ArrowDown className="w-3 h-3 text-accent shrink-0" />
            ) : (
              <ArrowUp className="w-3 h-3 text-accent shrink-0" />
            )}
          </button>
          {sort.rules.length > 1 && (
            <button
              type="button"
              onClick={() => sort.removeKey(rule.key)}
              title={`Bỏ cột ${labels[rule.key] ?? rule.key} khỏi thứ tự sắp xếp`}
              aria-label={`Bỏ sắp xếp ${labels[rule.key] ?? rule.key}`}
              className="w-4 h-4 rounded-full inline-flex items-center justify-center ink-muted hover:text-[var(--ink-primary)] hover:bg-[var(--bg-well)] transition cursor-pointer"
            >
              <X className="w-2.5 h-2.5" />
            </button>
          )}
        </span>
      ))}

      {!sort.isDefault && (
        <button
          type="button"
          onClick={sort.resetSort}
          title="Đặt lại thứ tự sắp xếp mặc định"
          className="inline-flex items-center gap-1 h-6 px-2 rounded-full btn-ghost text-[10.5px] font-semibold ink-muted hover:text-[var(--ink-primary)] cursor-pointer"
        >
          <RotateCcw className="w-3 h-3" />
          <span>Mặc định</span>
        </button>
      )}

      {sort.multiMode && sort.rules.length === 1 && (
        <span className="text-[10.5px] ink-muted">
          Bấm thêm các cột khác để cộng dồn thứ tự (2, 3...)
        </span>
      )}
    </div>
  );
}
