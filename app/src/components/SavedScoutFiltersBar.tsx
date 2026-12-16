import React, { useMemo, useState } from "react";
import {
  Bookmark,
  BookmarkPlus,
  Check,
  ChevronDown,
  ChevronUp,
  Filter,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import type {
  SavedScoutFilter,
  ScoutQueryGroup,
  ScoutQueryRule,
  ScoutRuleField,
  ScoutRuleOp,
} from "../types";
import { SCOUT_ATTR_OPTIONS } from "../utils/scoutQuery";
import {
  BUILT_IN_SAVED_FILTERS,
  createEmptyScoutRule,
  getDefaultOpForField,
  getFieldMeta,
  getValidOpsForField,
  isBuiltInSavedFilter,
  isScoutRuleActive,
  SCOUT_RULE_FIELD_OPTIONS,
  SCOUT_RULE_OP_OPTIONS,
} from "../utils/scoutQueryBuilder";

import { AppSelect } from "./ui/AppSelect";
export interface SavedScoutFiltersBarProps {
  dark: boolean;
  savedFilters: SavedScoutFilter[];
  activeFilterId: string | null;
  queryGroup: ScoutQueryGroup;
  onApplySavedFilter: (filter: SavedScoutFilter) => void;
  onSaveCurrentFilter: (name: string, description?: string) => void;
  onDeleteSavedFilter: (id: string) => void;
  onChangeQueryGroup: (next: ScoutQueryGroup) => void;
  onClearQueryGroup: () => void;
  matchedCount?: number;
  totalCount?: number;
  /** Hide built-in presets when parent renders a unified preset strip */
  hideBuiltIns?: boolean;
  /** Exclude built-in presets that require visible attrValues (e.g. Shortlist mode) */
  excludeAttrBuiltIns?: boolean;
  /** Controlled or initial open state for the AND/OR Query Builder */
  builderOpen?: boolean;
  onBuilderOpenChange?: (open: boolean) => void;
  /** Controlled or initial open state for the "+ Lưu bộ lọc" form */
  savePopoverOpen?: boolean;
  onSavePopoverOpenChange?: (open: boolean) => void;
  /** Optional CTA to run a full FM27 RAM scan with the compiled Query Builder rules */
  onScanWithRules?: () => void;
  /** Disable the scan CTA when disconnected or currently scanning */
  scanBusy?: boolean;
}

const EXTRA_HIDDEN_ATTR_OPTIONS: ReadonlyArray<{ key: string; label: string }> = [
  { key: "consistency", label: "Ổn định (Consistency)" },
  { key: "importantMatches", label: "Trận đấu lớn (Imp. Matches)" },
  { key: "professionalism", label: "Chuyên nghiệp (Professionalism)" },
  { key: "injuryProneness", label: "Dễ chấn thương (Injury Proneness)" },
];

const OP_LABEL_MAP = new Map<ScoutRuleOp, string>(
  SCOUT_RULE_OP_OPTIONS.map((o) => [o.op, o.label])
);

export const SavedScoutFiltersBar: React.FC<SavedScoutFiltersBarProps> = React.memo(
  ({
    dark,
    savedFilters,
    activeFilterId,
    queryGroup,
    onApplySavedFilter,
    onSaveCurrentFilter,
    onDeleteSavedFilter,
    onChangeQueryGroup,
    onClearQueryGroup,
    matchedCount,
    totalCount,
    hideBuiltIns = false,
    excludeAttrBuiltIns = false,
    builderOpen: controlledBuilderOpen,
    onBuilderOpenChange,
    savePopoverOpen: controlledSaveOpen,
    onSavePopoverOpenChange,
    onScanWithRules,
    scanBusy = false,
  }) => {
    const [internalBuilderOpen, setInternalBuilderOpen] = useState(false);
    const [internalSaveOpen, setInternalSaveOpen] = useState(false);
    const builderOpen =
      controlledBuilderOpen !== undefined
        ? controlledBuilderOpen
        : internalBuilderOpen;
    const setBuilderOpen = (next: boolean | ((prev: boolean) => boolean)) => {
      const resolved = typeof next === "function" ? next(builderOpen) : next;
      if (onBuilderOpenChange) onBuilderOpenChange(resolved);
      else setInternalBuilderOpen(resolved);
    };
    const savePopoverOpen =
      controlledSaveOpen !== undefined ? controlledSaveOpen : internalSaveOpen;
    const setSavePopoverOpen = (
      next: boolean | ((prev: boolean) => boolean)
    ) => {
      const resolved =
        typeof next === "function" ? next(savePopoverOpen) : next;
      if (onSavePopoverOpenChange) onSavePopoverOpenChange(resolved);
      else setInternalSaveOpen(resolved);
    };
    const [draftName, setDraftName] = useState("");
    const [draftDescription, setDraftDescription] = useState("");

    const allFilters = useMemo(() => {
      const seen = new Set<string>();
      const combined: Array<{ filter: SavedScoutFilter; builtIn: boolean }> = [];
      if (!hideBuiltIns) {
        for (const bf of BUILT_IN_SAVED_FILTERS) {
          if (
            excludeAttrBuiltIns &&
            bf.queryGroup?.rules.some((r) => r.field === "attr")
          ) {
            continue;
          }
          seen.add(bf.id);
          combined.push({ filter: bf, builtIn: true });
        }
      }
      for (const uf of savedFilters) {
        if (!uf || seen.has(uf.id)) continue;
        seen.add(uf.id);
        combined.push({ filter: uf, builtIn: isBuiltInSavedFilter(uf.id) });
      }
      return combined;
    }, [savedFilters, hideBuiltIns, excludeAttrBuiltIns]);

    const activeRuleCount = useMemo(
      () => queryGroup.rules.filter(isScoutRuleActive).length,
      [queryGroup.rules]
    );

    const handleToggleLogic = (logic: "AND" | "OR") => {
      if (queryGroup.logic === logic) return;
      onChangeQueryGroup({ ...queryGroup, logic });
    };

    const handleAddRule = () => {
      const nextRule = createEmptyScoutRule();
      onChangeQueryGroup({
        ...queryGroup,
        rules: [...queryGroup.rules, nextRule],
      });
      if (!builderOpen) setBuilderOpen(true);
    };

    const handleUpdateRule = (id: string, patch: Partial<ScoutQueryRule>) => {
      const nextRules = queryGroup.rules.map((r) => {
        if (r.id !== id) return r;
        const updated: ScoutQueryRule = { ...r, ...patch };
        if (patch.field && patch.field !== r.field) {
          const prevMeta = getFieldMeta(r.field);
          const nextMeta = getFieldMeta(patch.field);
          const validOps = getValidOpsForField(patch.field);
          if (!validOps.includes(updated.op)) {
            updated.op = getDefaultOpForField(patch.field);
          }
          if (patch.field === "attr" && !updated.attrKey) {
            updated.attrKey = SCOUT_ATTR_OPTIONS[0]?.key ?? "AttributePace";
          } else if (patch.field !== "attr") {
            updated.attrKey = undefined;
          }
          if (
            prevMeta.valueType !== nextMeta.valueType ||
            updated.op === "is_true" ||
            updated.op === "is_false"
          ) {
            updated.value = "";
          }
        }
        return updated;
      });
      onChangeQueryGroup({ ...queryGroup, rules: nextRules });
    };

    const handleRemoveRule = (id: string) => {
      onChangeQueryGroup({
        ...queryGroup,
        rules: queryGroup.rules.filter((r) => r.id !== id),
      });
    };

    const handleSubmitSave = (e: React.FormEvent) => {
      e.preventDefault();
      const trimmedName = draftName.trim();
      if (!trimmedName) return;
      onSaveCurrentFilter(trimmedName, draftDescription.trim() || undefined);
      setDraftName("");
      setDraftDescription("");
      setSavePopoverOpen(false);
    };

    const hasMatchStats =
      typeof matchedCount === "number" && typeof totalCount === "number";

    return (
      <div className="surface-card rounded-2xl p-3 space-y-2.5">
        {/* Top Row: Horizontal Saved Filter Chips + Action Controls */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          {/* Saved Filter Chips */}
          <div className="flex items-center gap-1.5 flex-wrap flex-1 min-w-0">
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold ink-muted mr-0.5 shrink-0">
              <Bookmark className="w-3.5 h-3.5 text-accent" />
              {hideBuiltIns ? "Bộ lọc đã lưu:" : "Bộ lọc mẫu:"}
            </span>

            {allFilters.length === 0 && hideBuiltIns && (
              <span className="text-[11px] ink-muted italic">
                Chưa có bộ lọc cá nhân — bấm &ldquo;+ Lưu bộ lọc&rdquo; để lưu tổ hợp hiện tại
              </span>
            )}

            {allFilters.map(({ filter, builtIn }) => {
              const isActive = activeFilterId === filter.id;
              return (
                <div
                  key={filter.id}
                  className={`inline-flex items-center rounded-xl transition-colors ${
                    isActive
                      ? "bg-accent"
                      : "surface-elevated hover:brightness-105"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onApplySavedFilter(filter)}
                    title={filter.description || filter.name}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-semibold cursor-pointer ${
                      isActive ? "" : "ink-primary"
                    }`}
                  >
                    {builtIn && (
                      <Sparkles
                        className={`w-3 h-3 shrink-0 ${
                          isActive ? "opacity-90" : "text-accent"
                        }`}
                      />
                    )}
                    <span className="truncate max-w-[200px]">{filter.name}</span>
                  </button>

                  {!builtIn && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteSavedFilter(filter.id);
                      }}
                      title={`Xóa bộ lọc "${filter.name}"`}
                      aria-label={`Xóa bộ lọc ${filter.name}`}
                      className={`pr-2 pl-0.5 py-1.5 cursor-pointer transition-opacity opacity-70 hover:opacity-100 ${
                        isActive ? "" : "ink-muted hover:text-rose-500"
                      }`}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          {/* Right Controls: Save Popover Trigger + Query Builder Toggle + Match Pill */}
          <div className="flex items-center gap-1.5 shrink-0">
            {hasMatchStats && (
              <span
                className={`px-2.5 py-1 rounded-xl text-[11px] font-bold tabular-nums ${
                  dark
                    ? "bg-emerald-500/16 text-emerald-300"
                    : "bg-emerald-500/14 text-emerald-700"
                }`}
              >
                {matchedCount.toLocaleString("en-US")} / {totalCount.toLocaleString("en-US")}
              </span>
            )}

            <button
              type="button"
              onClick={() => setSavePopoverOpen((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[11px] font-semibold cursor-pointer transition-colors ${
                savePopoverOpen
                  ? "bg-accent-soft text-accent"
                  : "btn-tonal"
              }`}
            >
              <BookmarkPlus className="w-3.5 h-3.5" />
              <span>+ Lưu bộ lọc</span>
            </button>

            <button
              type="button"
              onClick={() => setBuilderOpen((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[11px] font-semibold cursor-pointer transition-colors ${
                builderOpen || activeRuleCount > 0
                  ? "bg-accent-soft text-accent"
                  : "btn-tonal"
              }`}
            >
              <Filter className="w-3.5 h-3.5" />
              <span>Query Builder ({queryGroup.logic})</span>
              {activeRuleCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-md bg-accent text-[var(--accent-fg)] text-[10px] font-bold tabular-nums leading-none">
                  {activeRuleCount}
                </span>
              )}
              {builderOpen ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
        </div>

        {/* Inline Save Filter Popover */}
        {savePopoverOpen && (
          <form
            onSubmit={handleSubmitSave}
            className="surface-well rounded-xl p-3 flex flex-wrap items-end gap-2"
          >
            <label className="flex-1 min-w-[180px] space-y-1">
              <span className="block text-[10px] font-semibold uppercase tracking-wider ink-muted">
                Tên bộ lọc mới
              </span>
              <input
                type="text"
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                placeholder="VD: Hậu vệ cánh U22 tốc độ cao..."
                autoFocus
                className="w-full h-8 px-2.5 rounded-lg surface-card text-xs ink-primary placeholder:ink-muted focus:outline-none"
              />
            </label>

            <label className="flex-1 min-w-[200px] space-y-1">
              <span className="block text-[10px] font-semibold uppercase tracking-wider ink-muted">
                Mô tả ngắn (tùy chọn)
              </span>
              <input
                type="text"
                value={draftDescription}
                onChange={(e) => setDraftDescription(e.target.value)}
                placeholder="VD: Dùng cho kỳ chuyển nhượng mùa hè"
                className="w-full h-8 px-2.5 rounded-lg surface-card text-xs ink-primary placeholder:ink-muted focus:outline-none"
              />
            </label>

            <div className="flex items-center gap-1.5">
              <button
                type="submit"
                disabled={!draftName.trim()}
                className="h-8 px-3 rounded-lg btn-primary inline-flex items-center gap-1.5 text-xs cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <Check className="w-3.5 h-3.5" />
                Lưu
              </button>
              <button
                type="button"
                onClick={() => {
                  setSavePopoverOpen(false);
                  setDraftName("");
                  setDraftDescription("");
                }}
                className="h-8 px-2.5 rounded-lg btn-ghost text-xs cursor-pointer"
              >
                Hủy
              </button>
            </div>
          </form>
        )}

        {/* Expandable Visual Query Builder (AND / OR) */}
        {builderOpen && (
          <div className="surface-well rounded-2xl p-3 space-y-3">
            {/* Builder Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-semibold ink-secondary">
                  Kết hợp điều kiện:
                </span>
                <div className="inline-flex items-center p-0.5 rounded-xl surface-card">
                  <button
                    type="button"
                    onClick={() => handleToggleLogic("AND")}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                      queryGroup.logic === "AND"
                        ? "bg-accent"
                        : "ink-secondary hover:ink-primary"
                    }`}
                  >
                    AND · Khớp tất cả
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleLogic("OR")}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                      queryGroup.logic === "OR"
                        ? "bg-accent"
                        : "ink-secondary hover:ink-primary"
                    }`}
                  >
                    OR · Khớp bất kỳ
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                {hasMatchStats && (
                  <span className="text-[11px] font-medium ink-muted tabular-nums mr-1">
                    Khớp{" "}
                    <strong className="ink-primary">
                      {matchedCount.toLocaleString("en-US")}
                    </strong>{" "}
                    / {totalCount.toLocaleString("en-US")} mục
                  </span>
                )}
                {queryGroup.rules.length > 0 && (
                  <button
                    type="button"
                    onClick={onClearQueryGroup}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg btn-ghost text-[11px] font-semibold cursor-pointer hover:text-rose-500"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Xóa tất cả
                  </button>
                )}
              </div>
            </div>

            {/* Structured Rule Rows */}
            {queryGroup.rules.length === 0 ? (
              <div className="rounded-xl surface-card px-4 py-4 text-center space-y-2">
                <p className="text-xs ink-muted">
                  Chưa có điều kiện nâng cao nào. Thêm quy tắc AND/OR để lọc sâu theo
                  tuổi, CA/PA, dư địa, lương, hợp đồng hoặc chỉ số chi tiết.
                </p>
                <button
                  type="button"
                  onClick={handleAddRule}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl btn-primary text-xs cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Thêm điều kiện đầu tiên
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                {queryGroup.rules.map((rule, idx) => {
                  const fieldMeta = getFieldMeta(rule.field);
                  const validOps = getValidOpsForField(rule.field);
                  const hideValue =
                    rule.op === "is_true" || rule.op === "is_false";
                  const isNumeric =
                    (fieldMeta.valueType === "number" &&
                      rule.field !== "wage") ||
                    fieldMeta.valueType === "attr";

                  return (
                    <div
                      key={rule.id}
                      className="surface-card rounded-xl p-2 flex flex-wrap items-center gap-2"
                    >
                      {/* Row connector pill */}
                      <span
                        className={`min-w-[44px] text-center px-2 py-1 rounded-lg text-[10px] font-bold uppercase ${
                          idx === 0
                            ? "surface-elevated ink-muted"
                            : queryGroup.logic === "AND"
                              ? dark
                                ? "bg-emerald-500/18 text-emerald-300"
                                : "bg-emerald-500/14 text-emerald-700"
                              : dark
                                ? "bg-sky-500/18 text-sky-300"
                                : "bg-sky-500/14 text-sky-700"
                        }`}
                      >
                        {idx === 0 ? "NẾU" : queryGroup.logic}
                      </span>

                      {/* Field Selector (Trường) */}
                      <AppSelect
                        aria-label="Trường"
                        value={rule.field}
                        onChange={(v) =>
                          handleUpdateRule(rule.id, {
                            field: v as ScoutRuleField,
                          })
                        }
                        options={SCOUT_RULE_FIELD_OPTIONS.map((opt) => ({ value: opt.field, label: opt.label }))}
                        className="h-8 px-2.5 rounded-lg surface-well text-xs font-medium ink-primary focus:outline-none min-w-[148px]"
                      />

                      {/* Optional Attribute Selector when field === "attr" */}
                      {rule.field === "attr" && (
                        <AppSelect
                          aria-label="Chỉ số"
                          value={rule.attrKey ?? SCOUT_ATTR_OPTIONS[0]?.key ?? "AttributePace"}
                          onChange={(v) => handleUpdateRule(rule.id, { attrKey: v })}
                          options={[
                            ...SCOUT_ATTR_OPTIONS.map((a) => ({
                              value: a.key,
                              label: `${a.label} (${a.enLabel})`,
                              group: "Thể chất / Kỹ thuật / Tinh thần / TM",
                            })),
                            ...EXTRA_HIDDEN_ATTR_OPTIONS.map((h) => ({
                              value: h.key,
                              label: h.label,
                              group: "Chỉ số ẩn",
                            })),
                          ]}
                          className="h-8 px-2.5 rounded-lg surface-well text-xs font-medium ink-primary focus:outline-none min-w-[152px]"
                        />
                      )}

                      {/* Operator Selector (Toán tử) */}
                      <AppSelect
                        aria-label="Toán tử"
                        value={validOps.includes(rule.op) ? rule.op : validOps[0]}
                        onChange={(v) =>
                          handleUpdateRule(rule.id, {
                            op: v as ScoutRuleOp,
                          })
                        }
                        options={validOps.map((op) => ({ value: op, label: OP_LABEL_MAP.get(op) ?? op }))}
                        className="h-8 px-2.5 rounded-lg surface-well text-xs font-medium ink-primary focus:outline-none min-w-[140px]"
                      />

                      {/* Value Input (Giá trị) */}
                      {!hideValue && (
                        <input
                          type={isNumeric ? "number" : "text"}
                          aria-label="Giá trị"
                          value={rule.value}
                          onChange={(e) =>
                            handleUpdateRule(rule.id, { value: e.target.value })
                          }
                          onKeyDown={(e) => {
                            if (e.nativeEvent.isComposing || e.keyCode === 229) {
                              return;
                            }
                            if (e.key === "Enter" && onScanWithRules && !scanBusy) {
                              e.preventDefault();
                              onScanWithRules();
                            }
                          }}
                          placeholder={fieldMeta.placeholder}
                          className="h-8 px-2.5 rounded-lg surface-well text-xs font-medium ink-primary placeholder:ink-muted focus:outline-none flex-1 min-w-[110px] tabular-nums"
                        />
                      )}

                      {/* Remove Rule */}
                      <button
                        type="button"
                        onClick={() => handleRemoveRule(rule.id)}
                        title="Xóa điều kiện"
                        aria-label="Xóa điều kiện"
                        className="h-8 w-8 rounded-lg btn-ghost flex items-center justify-center shrink-0 cursor-pointer hover:text-rose-500 ml-auto"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}

                <div className="pt-1 flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={handleAddRule}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl btn-tonal text-xs font-semibold cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5 text-accent" />
                    Thêm điều kiện
                  </button>

                  {onScanWithRules && activeRuleCount > 0 ? (
                    <button
                      type="button"
                      disabled={scanBusy}
                      onClick={onScanWithRules}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl btn-primary text-xs cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      Quét toàn save FM27 theo luật này
                    </button>
                  ) : (
                    <span className="text-[10px] ink-muted">
                      Mẹo: Nhấn &ldquo;+ Lưu bộ lọc&rdquo; để lưu tổ hợp điều kiện này cho lần sau
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    );
  }
);

SavedScoutFiltersBar.displayName = "SavedScoutFiltersBar";
