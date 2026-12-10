import React from "react";
import {
  Calendar,
  Check,
  ChevronDown,
  Database,
  ListFilter,
  Loader2,
  Lock,
  Minus,
  Palette,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from "lucide-react";
import type { FieldItem, FieldOption } from "../../types";
import {
  formatHeightByUnit,
  formatWageByPeriod,
  formatWeightByUnit,
} from "../../utils/displayUnits";
import {
  calcAgeFromIsoDate,
  formatFieldDisplay,
  formatIsoDateDisplay,
  formatPotentialBadge,
  getDbTableTypeLabel,
  getDynamicPaCeiling,
  isRecommendedCaField,
  isValidIsoDate,
  isWritableGameDate,
  normalizeHexColor,
  resolveNationName,
  shiftIsoDateYears,
} from "../../utils/fieldMeta";
import { matchInjuryEntry } from "../../utils/injuryCatalog";
import {
  cleanPathLabel,
  formatMoney,
  matchesQuery,
  normalizeBoolString,
  normalizeSearch,
} from "../../utils/text";
import { MoneyInput } from "../MoneyInput";
import {
  renderCardBadges,
  type EntityFieldRenderContext,
} from "./EntityAttrControls";
import {
  barTone,
  calcRemainingContractLabel,
  CLUB_COLOR_SWATCHES,
  CONTRACT_EXPIRY_FIELD_RX,
  DOB_FIELD_RX,
  fatigueTone,
  InjuryCatalogBadge,
  isFloatNumericField,
  numTone,
  parseRgba,
} from "./entityHelpers";

const INJURY_ROW_NAME_RX = /\b(chan thuong|injury)\b/i;
const INJURY_ROW_EXCLUDE_RX =
  /\b(de chan thuong|kha nang chan thuong|proneness|prone|ngay|date|return|hoi phuc)\b/i;

// =========================================================================
// Ultra-Compact Tonal Field Rows (Pure No-Border Inspector Density)
// =========================================================================
export function renderGeneralFieldCard(
  ctx: EntityFieldRenderContext,
  f: FieldItem
) {
  const {
    entity,
    dark,
    connected,
    currencySymbol,
    wagePeriod,
    heightUnit,
    weightUnit,
    injuryCatalog,
    onOpenInjuryDictionary,
    isPlayer,
    isSearching,
    gameDate,
    refYear,
    drafts,
    caField,
    paField,
    liveCa,
    livePa,
    sliderDrag,
    setSliderDrag,
    sliderDragRef,
    commitSliderDragRef,
    colorTextDrafts,
    setColorTextDrafts,
    colorPickerPreview,
    setColorPickerPreview,
    colorCommitTimerRef,
    pendingColorCommitRef,
    flushPendingColorCommitRef,
    dateTextDrafts,
    setDateTextDrafts,
    openEnumKey,
    setOpenEnumKey,
    enumSearch,
    setEnumSearch,
    fieldMetaCache,
    fieldMetaError,
    loadingMetaKey,
    enumBaselineRef,
    clearingDbFieldKey,
    getValue,
    getVaultRecord,
    getFreezeRule,
    commitFieldChange,
    commitBatchChanges,
    handleNumericInputFocus,
    handleNumericInputChange,
    handleNumericInputKeyDown,
    handleNumericInputBlur,
    handleToggleEnumDropdown,
    loadFieldMetaForField,
    handleClearDbRecordField,
    onOpenDbPicker,
    hasLoadFieldMeta,
    hasSetDbRecordField,
    hasSearchDbRecords,
  } = ctx;

  const val = getValue(f);
  const isDirty = drafts[f.id] !== undefined && drafts[f.id] !== f.value;
  const vaultRec = getVaultRecord(f);
  const freezeRule = getFreezeRule(f);
  const sem = f.semanticType;
  const showPathHint = isSearching;
  const pathLabel = showPathHint ? cleanPathLabel(f.path) : "";

  const rowTone = `rounded-lg transition-colors min-w-0 ${
    isDirty
      ? "field-dirty"
      : vaultRec
      ? "field-vault-modified bg-[var(--bg-row-alt)] hover:bg-[var(--bg-row-hover)]"
      : "bg-[var(--bg-row-alt)] hover:bg-[var(--bg-row-hover)]"
  }`;

  // 1. CURRENCY Compact Row
  if (sem === "currency") {
    const parsed = parseInt(val || "0", 10);
    const safeNum = Number.isNaN(parsed) ? 0 : parsed;
    const isBalanceField = /\b(so du|balance)\b/i.test(normalizeSearch(f.name));
    const minVal = f.min ?? (isBalanceField ? -2_000_000_000 : 0);
    const maxVal = f.max ?? 2_000_000_000;
    const isTicketCurrency = maxVal <= 100_000;
    const isBonusCurrency = !isTicketCurrency && maxVal <= 5_000_000;
    const isScoutingCurrency =
      !isTicketCurrency && !isBonusCurrency && maxVal <= 50_000_000;

    const quickChips = isTicketCurrency
      ? [
          { label: `+${currencySymbol}10`, v: Math.min(maxVal, safeNum + 10) },
          { label: `+${currencySymbol}50`, v: Math.min(maxVal, safeNum + 50) },
          { label: `+${currencySymbol}100`, v: Math.min(maxVal, safeNum + 100) },
          { label: `${currencySymbol}0`, v: Math.max(minVal, 0) },
        ]
      : isBonusCurrency
      ? [
          { label: `−5K`, v: Math.max(minVal, safeNum - 5_000) },
          { label: `+5K`, v: Math.min(maxVal, safeNum + 5_000) },
          { label: `+25K`, v: Math.min(maxVal, safeNum + 25_000) },
          { label: `+50K`, v: Math.min(maxVal, safeNum + 50_000) },
        ]
      : isScoutingCurrency
      ? [
          { label: `−100K`, v: Math.max(minVal, safeNum - 100_000) },
          { label: `+500K`, v: Math.min(maxVal, safeNum + 500_000) },
          { label: `+1M`, v: Math.min(maxVal, safeNum + 1_000_000) },
          { label: `+5M`, v: Math.min(maxVal, safeNum + 5_000_000) },
        ]
      : [
          { label: `+10M`, v: Math.min(maxVal, safeNum + 10_000_000) },
          { label: `+50M`, v: Math.min(maxVal, safeNum + 50_000_000) },
          { label: `+100M`, v: Math.min(maxVal, safeNum + 100_000_000) },
          { label: `${currencySymbol}1B`, v: Math.min(maxVal, 1_000_000_000) },
        ];

    return (
      <div key={f.id} className={`${rowTone} px-2.5 py-1.5 space-y-1.5`}>
        <div className="flex items-center justify-between gap-2 min-w-0">
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            <span
              className="text-[12px] font-medium ink-primary truncate"
              title={pathLabel ? `${f.name} · ${pathLabel}` : f.name}
            >
              {f.name}
            </span>
            {f.isReadOnly && (
              <span
                title="Trường này bị FM27 khóa (chỉ đọc)"
                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full surface-well text-[9.5px] font-semibold ink-muted shrink-0 leading-none"
              >
                <Lock className="w-2.5 h-2.5 shrink-0" />
                <span>Chỉ đọc</span>
              </span>
            )}
            <span className="text-[11.5px] font-bold tabular-nums text-accent shrink-0">
              {formatMoney(safeNum, currencySymbol)}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <MoneyInput
              disabled={f.isReadOnly}
              value={val}
              allowNegative={minVal < 0 || val.startsWith("-")}
              onFocus={() => handleNumericInputFocus(f)}
              onValueChange={(raw) => handleNumericInputChange(f, raw)}
              onKeyDown={handleNumericInputKeyDown}
              onBlur={() => handleNumericInputBlur(f, val, minVal, maxVal)}
              className="surface-well w-36 h-6.5 px-2 rounded-md text-[12px] font-mono-code font-semibold ink-primary outline-none disabled:opacity-55"
            />
            {renderCardBadges(ctx, f, val, vaultRec, freezeRule)}
          </div>
        </div>

        {!f.isReadOnly && (
          <div className="flex items-center justify-end gap-1 flex-wrap">
            {quickChips.map((chip) => (
              <button
                key={chip.label}
                type="button"
                onClick={() => commitFieldChange(f, String(chip.v))}
                className="btn-tonal h-5.5 px-2 rounded-md text-[10.5px] font-semibold whitespace-nowrap cursor-pointer"
              >
                {chip.label}
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }

  // 2. WAGE Compact Row (Summary formatted by wagePeriod; raw input stays canonical weekly FM value!)
  if (sem === "wage") {
    const parsed = parseInt(val || "0", 10);
    const safeNum = Number.isNaN(parsed) ? 0 : parsed;
    const minVal = f.min ?? 0;
    const maxVal = f.max ?? 50_000_000;
    const isClubWageBudget = (f.step ?? 0) >= 50_000;
    const formattedPeriodWage =
      safeNum > 0
        ? formatWageByPeriod(safeNum, currencySymbol, wagePeriod)
        : null;

    const wageChips = isClubWageBudget
      ? [
          { label: `−500K`, v: Math.max(minVal, safeNum - 500_000) },
          { label: `+500K`, v: Math.min(maxVal, safeNum + 500_000) },
          { label: `+1M`, v: Math.min(maxVal, safeNum + 1_000_000) },
          { label: `+5M`, v: Math.min(maxVal, safeNum + 5_000_000) },
        ]
      : [
          { label: `−10K`, v: Math.max(minVal, safeNum - 10_000) },
          { label: `+10K`, v: Math.min(maxVal, safeNum + 10_000) },
          { label: `+50K`, v: Math.min(maxVal, safeNum + 50_000) },
          { label: `+100K`, v: Math.min(maxVal, safeNum + 100_000) },
        ];

    return (
      <div key={f.id} className={`${rowTone} px-2.5 py-1.5 space-y-1.5`}>
        <div className="flex items-center justify-between gap-2 min-w-0">
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            <span
              className="text-[12px] font-medium ink-primary truncate"
              title={pathLabel ? `${f.name} · ${pathLabel}` : f.name}
            >
              {f.name}
            </span>
            {f.isReadOnly && (
              <span
                title="Trường này bị FM27 khóa (chỉ đọc)"
                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full surface-well text-[9.5px] font-semibold ink-muted shrink-0 leading-none"
              >
                <Lock className="w-2.5 h-2.5 shrink-0" />
                <span>Chỉ đọc</span>
              </span>
            )}
            <span
              className="text-[11.5px] font-bold tabular-nums text-accent shrink-0"
              title={
                wagePeriod !== "weekly"
                  ? `Giá trị gốc FM27 (hàng tuần): ${formatMoney(
                      safeNum,
                      currencySymbol
                    )}/w — Ô nhập vẫn ghi theo đơn vị tuần gốc`
                  : undefined
              }
            >
              {formattedPeriodWage ?? (
                <>
                  {formatMoney(safeNum, currencySymbol)}
                  <span className="text-[10px] font-normal ink-muted">/w</span>
                </>
              )}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <MoneyInput
              disabled={f.isReadOnly}
              value={val}
              allowNegative={minVal < 0 || val.startsWith("-")}
              onFocus={() => handleNumericInputFocus(f)}
              onValueChange={(raw) => handleNumericInputChange(f, raw)}
              onKeyDown={handleNumericInputKeyDown}
              onBlur={() => handleNumericInputBlur(f, val, minVal, maxVal)}
              className="surface-well w-36 h-6.5 px-2 rounded-md text-[12px] font-mono-code font-semibold ink-primary outline-none disabled:opacity-55"
            />
            {renderCardBadges(ctx, f, val, vaultRec, freezeRule)}
          </div>
        </div>

        {!f.isReadOnly && (
          <div className="flex items-center justify-end gap-1 flex-wrap">
            {wageChips.map((chip) => (
              <button
                key={chip.label}
                type="button"
                onClick={() => commitFieldChange(f, String(chip.v))}
                className="btn-tonal h-5.5 px-2 rounded-md text-[10.5px] font-semibold whitespace-nowrap cursor-pointer"
              >
                {chip.label}
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }

  // 3. FITNESS 10K Compact Row
  if (sem === "fitness10k") {
    const isDragging = sliderDrag?.fieldId === f.id;
    const displayRaw = isDragging ? sliderDrag.value : val;
    const parsed = parseInt(displayRaw || "0", 10);
    const safeNum = Number.isNaN(parsed) ? 0 : parsed;
    const minVal = f.min ?? 0;
    const maxVal = f.max ?? 10000;
    const pct = Math.max(0, Math.min(100, Math.round((safeNum / maxVal) * 100)));

    return (
      <div
        key={f.id}
        title={f.isReadOnly ? "Trường này bị FM27 khóa (chỉ đọc)" : undefined}
        className={`${rowTone} px-2.5 py-1.5 min-h-[38px] flex items-center justify-between gap-2 ${
          f.isReadOnly ? "opacity-75" : ""
        }`}
      >
        <div className="flex items-center gap-1.5 min-w-0 flex-1">
          <span className="text-[12px] font-medium ink-primary truncate" title={f.name}>
            {f.name}
          </span>
          {f.isReadOnly && (
            <span
              title="Trường này bị FM27 khóa (chỉ đọc)"
              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full surface-well text-[9.5px] font-semibold ink-muted shrink-0 leading-none"
            >
              <Lock className="w-2.5 h-2.5 shrink-0" />
              <span>Chỉ đọc</span>
            </span>
          )}
          <span
            className={`text-[11.5px] font-bold tabular-nums shrink-0 ${
              f.isReadOnly ? "ink-muted" : numTone(safeNum, minVal, maxVal, dark)
            }`}
          >
            {pct}%
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {!f.isReadOnly && (
            <input
              type="range"
              min={minVal}
              max={maxVal}
              step={100}
              value={Math.max(minVal, Math.min(maxVal, safeNum))}
              onChange={(e) => {
                sliderDragRef.current = { field: f, value: e.target.value };
                setSliderDrag({ fieldId: f.id, value: e.target.value });
              }}
              onPointerUp={() => commitSliderDragRef.current()}
              onMouseUp={() => commitSliderDragRef.current()}
              onTouchEnd={() => commitSliderDragRef.current()}
              onKeyUp={() => commitSliderDragRef.current()}
              onBlur={() => commitSliderDragRef.current()}
              className="studio-slider w-20 hidden sm:block"
            />
          )}
          <input
            type="text"
            inputMode="numeric"
            disabled={f.isReadOnly}
            value={displayRaw}
            title={
              f.isReadOnly
                ? "Trường này bị FM27 khóa (chỉ đọc)"
                : "Thang 0–10,000"
            }
            onFocus={() => handleNumericInputFocus(f)}
            onChange={(e) => handleNumericInputChange(f, e.target.value)}
            onKeyDown={handleNumericInputKeyDown}
            onBlur={() => handleNumericInputBlur(f, val, minVal, maxVal)}
            className="surface-well w-16 h-6.5 px-1.5 text-center rounded-md text-[12px] font-bold tabular-nums ink-primary outline-none disabled:opacity-55 disabled:cursor-not-allowed"
          />
          {!f.isReadOnly && (
            <button
              type="button"
              onClick={() => commitFieldChange(f, String(maxVal))}
              className="btn-primary h-6.5 px-2 rounded-md text-[10.5px] cursor-pointer"
            >
              100%
            </button>
          )}
          {renderCardBadges(ctx, f, val, vaultRec, freezeRule)}
        </div>
      </div>
    );
  }

  // 4. FATIGUE Compact Row
  if (sem === "fatigue") {
    const isDragging = sliderDrag?.fieldId === f.id;
    const displayRaw = isDragging ? sliderDrag.value : val;
    const parsed = parseInt(displayRaw || "0", 10);
    const safeNum = Number.isNaN(parsed) ? 0 : parsed;
    const minVal = f.min ?? -1000;
    const maxVal = f.max ?? 10000;
    const sliderMax = Math.max(
      1500,
      Math.min(maxVal, safeNum > 1500 ? maxVal : 1500)
    );
    const fTone = fatigueTone(safeNum, dark);

    return (
      <div
        key={f.id}
        title={f.isReadOnly ? "Trường này bị FM27 khóa (chỉ đọc)" : undefined}
        className={`${rowTone} px-2.5 py-1.5 min-h-[38px] flex items-center justify-between gap-2 ${
          f.isReadOnly ? "opacity-75" : ""
        }`}
      >
        <div className="flex items-center gap-1.5 min-w-0 flex-1">
          <span className="text-[12px] font-medium ink-primary truncate" title={f.name}>
            {f.name}
          </span>
          {f.isReadOnly && (
            <span
              title="Trường này bị FM27 khóa (chỉ đọc)"
              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full surface-well text-[9.5px] font-semibold ink-muted shrink-0 leading-none"
            >
              <Lock className="w-2.5 h-2.5 shrink-0" />
              <span>Chỉ đọc</span>
            </span>
          )}
          <span
            className={`px-1.5 py-0.5 rounded-md surface-elevated text-[10px] font-semibold shrink-0 ${fTone.text}`}
          >
            {fTone.label}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {!f.isReadOnly && (
            <input
              type="range"
              min={minVal}
              max={sliderMax}
              step={50}
              value={Math.max(minVal, Math.min(sliderMax, safeNum))}
              onChange={(e) => {
                sliderDragRef.current = { field: f, value: e.target.value };
                setSliderDrag({ fieldId: f.id, value: e.target.value });
              }}
              onPointerUp={() => commitSliderDragRef.current()}
              onMouseUp={() => commitSliderDragRef.current()}
              onTouchEnd={() => commitSliderDragRef.current()}
              onKeyUp={() => commitSliderDragRef.current()}
              onBlur={() => commitSliderDragRef.current()}
              className="studio-slider w-20 hidden sm:block"
            />
          )}
          <input
            type="text"
            inputMode="numeric"
            disabled={f.isReadOnly}
            value={displayRaw}
            title={
              f.isReadOnly
                ? "Trường này bị FM27 khóa (chỉ đọc)"
                : "Càng thấp càng khỏe (-1000..10000)"
            }
            onFocus={() => handleNumericInputFocus(f)}
            onChange={(e) => handleNumericInputChange(f, e.target.value)}
            onKeyDown={handleNumericInputKeyDown}
            onBlur={() => handleNumericInputBlur(f, val, minVal, maxVal)}
            className={`surface-well w-14 h-6.5 px-1.5 text-center rounded-md text-[12px] font-bold tabular-nums outline-none disabled:opacity-55 disabled:cursor-not-allowed ${
              f.isReadOnly ? "ink-muted" : fTone.text
            }`}
          />
          {!f.isReadOnly && (
            <button
              type="button"
              onClick={() => commitFieldChange(f, "0")}
              title="Đặt về 0 (Khỏe hẳn)"
              className="btn-primary h-6.5 px-2 rounded-md text-[10.5px] cursor-pointer"
            >
              0
            </button>
          )}
          {renderCardBadges(ctx, f, val, vaultRec, freezeRule)}
        </div>
      </div>
    );
  }

  // 5. ENUM Compact Row (Single-Line Trigger + Expandable Searchable Dropdown)
  if (sem === "enum" || f.kind === "enum") {
    const sk = f.stableKey;
    const trimmedVal = val.trim();
    const parsed = parseInt(trimmedVal, 10);
    const hasParsedNum = trimmedVal !== "" && !Number.isNaN(parsed);
    const safeNum = hasParsedNum ? parsed : 0;
    const minVal = f.min ?? 0;
    const isEnumDirty = val !== f.value;
    const enumBaseline = enumBaselineRef.current.get(`${entity.refKey}::${sk}`);
    const isStaleDisplay = Boolean(
      enumBaseline &&
        f.value !== enumBaseline.value &&
        f.displayValue === enumBaseline.displayValue
    );
    const cachedMeta = fieldMetaCache.get(sk);
    const metaError = fieldMetaError[sk];
    const cachedOptions: FieldOption[] = cachedMeta?.options ?? [];
    const matchedCachedOption = cachedOptions.find(
      (opt) => opt.value.trim() === trimmedVal
    );
    const hasFreshDisplay =
      !isEnumDirty &&
      !isStaleDisplay &&
      Boolean(f.displayValue) &&
      f.displayValue !== val;
    const enumLabel = matchedCachedOption
      ? matchedCachedOption.label
      : hasFreshDisplay
      ? f.displayValue
      : isEnumDirty || isStaleDisplay
      ? hasParsedNum
        ? `Đã đổi → #${safeNum}`
        : "Đang nhập..."
      : `ID #${safeNum}`;

    const isDropdownOpen = openEnumKey === sk;
    const isLoadingOptions = loadingMetaKey === sk;
    const filteredOptions = isDropdownOpen
      ? cachedOptions.filter((opt) =>
          matchesQuery(`${opt.label} ${opt.value}`, enumSearch)
        )
      : [];

    return (
      <div
        key={f.id}
        className={`${rowTone} px-2.5 py-1.5 space-y-1.5 ${
          isDropdownOpen ? "lg:col-span-2" : ""
        }`}
      >
        <div className="flex items-center justify-between gap-2 min-w-0">
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            <span
              className="text-[12px] font-medium ink-primary truncate"
              title={pathLabel ? `${f.name} · ${pathLabel}` : f.name}
            >
              {f.name}
            </span>
            {f.isReadOnly && (
              <span
                title="Trường này bị FM27 khóa (chỉ đọc)"
                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full surface-well text-[9.5px] font-semibold ink-muted shrink-0 leading-none"
              >
                <Lock className="w-2.5 h-2.5 shrink-0" />
                <span>Chỉ đọc</span>
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {!f.isReadOnly && hasLoadFieldMeta ? (
              <button
                type="button"
                disabled={!connected}
                title={
                  !connected
                    ? "Chưa kết nối FM27"
                    : `${enumLabel} — bấm để chọn từ danh sách`
                }
                onClick={() => void handleToggleEnumDropdown(f)}
                className={`inline-flex items-center gap-1 h-6.5 px-2 rounded-md text-[11px] font-semibold transition cursor-pointer max-w-[168px] disabled:opacity-45 disabled:cursor-not-allowed ${
                  isDropdownOpen
                    ? "bg-accent-soft text-accent"
                    : "bg-accent-soft text-accent hover:brightness-110"
                }`}
              >
                {isLoadingOptions ? (
                  <Loader2 className="w-3 h-3 animate-spin shrink-0" />
                ) : (
                  <ListFilter className="w-3 h-3 shrink-0 opacity-80" />
                )}
                <span className="truncate">{enumLabel}</span>
                <ChevronDown
                  className={`w-3 h-3 shrink-0 transition-transform ${
                    isDropdownOpen ? "rotate-180" : ""
                  }`}
                />
              </button>
            ) : (
              <span
                className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-accent-soft text-accent truncate max-w-[150px]"
                title={enumLabel}
              >
                {enumLabel}
              </span>
            )}

            <div className="flex items-center gap-0.5">
              {!f.isReadOnly && (
                <button
                  type="button"
                  onClick={() =>
                    commitFieldChange(f, String(Math.max(minVal, safeNum - 1)))
                  }
                  className="btn-tonal w-6 h-6.5 rounded-md flex items-center justify-center cursor-pointer"
                >
                  <Minus className="w-2.5 h-2.5" />
                </button>
              )}
              <input
                type="text"
                inputMode="numeric"
                disabled={f.isReadOnly}
                value={val}
                onFocus={() => handleNumericInputFocus(f)}
                onChange={(e) => handleNumericInputChange(f, e.target.value)}
                onKeyDown={handleNumericInputKeyDown}
                onBlur={() => handleNumericInputBlur(f, val, minVal, f.max)}
                className="surface-well w-10 h-6.5 text-center text-[11.5px] font-bold tabular-nums rounded-md ink-primary outline-none disabled:opacity-55"
              />
              {!f.isReadOnly && (
                <button
                  type="button"
                  onClick={() =>
                    commitFieldChange(
                      f,
                      String(
                        f.max !== undefined
                          ? Math.min(f.max, safeNum + 1)
                          : safeNum + 1
                      )
                    )
                  }
                  className="btn-tonal w-6 h-6.5 rounded-md flex items-center justify-center cursor-pointer"
                >
                  <Plus className="w-2.5 h-2.5" />
                </button>
              )}
            </div>

            {renderCardBadges(ctx, f, val, vaultRec, freezeRule)}
          </div>
        </div>

        {isDropdownOpen && (
          <div className="surface-well rounded-xl p-2 space-y-1.5 animate-enter">
            {isLoadingOptions ? (
              <div className="flex items-center justify-center gap-2 py-3 text-[11.5px] ink-muted">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-accent" />
                <span>Đang tải danh sách lựa chọn từ FM27...</span>
              </div>
            ) : metaError ? (
              <div className="py-2 px-2 text-center space-y-1.5">
                <div
                  className={`text-[11.5px] font-medium ${
                    dark ? "text-rose-400" : "text-rose-600"
                  }`}
                >
                  {metaError}
                </div>
                <button
                  type="button"
                  disabled={!connected}
                  onClick={() => void loadFieldMetaForField(f)}
                  className="btn-tonal inline-flex items-center gap-1.5 h-7 px-3 rounded-lg text-[11.5px] font-semibold cursor-pointer disabled:opacity-45"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>Thử lại</span>
                </button>
              </div>
            ) : cachedOptions.length === 0 ? (
              <div className="py-2 px-2 text-center text-[11.5px] ink-muted">
                Không có danh sách chọn — dùng nút − / + hoặc nhập số
              </div>
            ) : (
              <>
                <div className="surface-card flex items-center gap-1.5 h-7.5 px-2.5 rounded-lg">
                  <Search className="w-3.5 h-3.5 ink-muted shrink-0" />
                  <input
                    type="text"
                    value={enumSearch}
                    onChange={(e) => setEnumSearch(e.target.value)}
                    placeholder={`Tìm trong ${cachedOptions.length} lựa chọn...`}
                    className="flex-1 bg-transparent outline-none text-[11.5px] ink-primary placeholder:text-[var(--ink-muted)] min-w-0"
                  />
                  {enumSearch && (
                    <button
                      type="button"
                      onClick={() => setEnumSearch("")}
                      className="btn-ghost w-5 h-5 rounded-full flex items-center justify-center cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>

                <div className="max-h-[180px] overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-0.5 pr-0.5">
                  {filteredOptions.length === 0 ? (
                    <div className="col-span-full py-2.5 text-center text-[11.5px] ink-muted">
                      Không có mục nào khớp &ldquo;{enumSearch}&rdquo;
                    </div>
                  ) : (
                    filteredOptions.map((opt) => {
                      const isSelected = opt.value.trim() === trimmedVal;
                      return (
                        <button
                          key={`${opt.value}-${opt.label}`}
                          type="button"
                          onClick={() => {
                            commitFieldChange(f, opt.value);
                            setOpenEnumKey(null);
                            setEnumSearch("");
                          }}
                          className={`w-full flex items-center justify-between gap-2 px-2 py-1 rounded-md text-left text-[11.5px] transition cursor-pointer ${
                            isSelected
                              ? "bg-accent-soft text-accent font-semibold"
                              : "row-interactive ink-primary"
                          }`}
                        >
                          <span className="truncate">{opt.label}</span>
                          <span className="inline-flex items-center gap-1 shrink-0 text-[10px] font-mono-code tabular-nums ink-muted">
                            <span>#{opt.value}</span>
                            {isSelected && <Check className="w-3 h-3 text-accent" />}
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>
              </>
            )}
          </div>
        )}
      </div>
    );
  }

  // 6. MEASUREMENT Compact Row (Height cm / Weight kg / Pitch m — raw input stays canonical FM cm/kg!)
  if (sem === "measurement") {
    const isDragging = sliderDrag?.fieldId === f.id;
    const displayRaw = isDragging ? sliderDrag.value : val;
    const parsed = parseInt(displayRaw || "0", 10);
    const safeNum = Number.isNaN(parsed) ? 0 : parsed;
    const minVal = f.min ?? 40;
    const maxVal = f.max ?? 230;
    const unit = f.unit || "cm";
    const unitLower = unit.toLowerCase();
    const convertedSummary =
      safeNum > 0 && unitLower === "cm" && heightUnit === "ft"
        ? formatHeightByUnit(safeNum, heightUnit)
        : safeNum > 0 && unitLower === "kg" && weightUnit === "lbs"
        ? formatWeightByUnit(safeNum, weightUnit)
        : null;

    return (
      <div
        key={f.id}
        className={`${rowTone} px-2.5 py-1.5 min-h-[38px] flex items-center justify-between gap-2`}
      >
        <div className="flex items-center gap-1.5 min-w-0 flex-1">
          <span
            className="text-[12px] font-medium ink-primary truncate"
            title={`${f.name} (${minVal}–${maxVal} ${unit})`}
          >
            {f.name}
          </span>
          {f.isReadOnly && (
            <span
              title="Trường này bị FM27 khóa (chỉ đọc)"
              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full surface-well text-[9.5px] font-semibold ink-muted shrink-0 leading-none"
            >
              <Lock className="w-2.5 h-2.5 shrink-0" />
              <span>Chỉ đọc</span>
            </span>
          )}
          {convertedSummary && convertedSummary !== "—" && (
            <span
              className="px-1.5 py-0.5 rounded-md bg-accent-soft text-accent text-[10.5px] font-semibold tabular-nums shrink-0"
              title={`Hiển thị quy đổi (${convertedSummary}) — Ô nhập giữ nguyên đơn vị chuẩn FM27 (${unit})`}
            >
              {convertedSummary}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <input
            type="range"
            min={minVal}
            max={maxVal}
            step={f.step ?? 1}
            disabled={f.isReadOnly}
            value={Math.max(minVal, Math.min(maxVal, safeNum))}
            onChange={(e) => {
              if (f.isReadOnly) return;
              sliderDragRef.current = { field: f, value: e.target.value };
              setSliderDrag({ fieldId: f.id, value: e.target.value });
            }}
            onPointerUp={() => commitSliderDragRef.current()}
            onMouseUp={() => commitSliderDragRef.current()}
            onTouchEnd={() => commitSliderDragRef.current()}
            onKeyUp={() => commitSliderDragRef.current()}
            onBlur={() => commitSliderDragRef.current()}
            className="studio-slider w-20 hidden sm:block disabled:opacity-45"
          />
          <div className="flex items-center gap-0.5">
            {!f.isReadOnly && (
              <button
                type="button"
                onClick={() =>
                  commitFieldChange(f, String(Math.max(minVal, safeNum - 1)))
                }
                className="btn-tonal w-6 h-6.5 rounded-md flex items-center justify-center cursor-pointer"
              >
                <Minus className="w-2.5 h-2.5" />
              </button>
            )}
            <input
              type="text"
              inputMode="numeric"
              disabled={f.isReadOnly}
              value={displayRaw}
              onFocus={() => handleNumericInputFocus(f)}
              onChange={(e) => handleNumericInputChange(f, e.target.value)}
              onKeyDown={handleNumericInputKeyDown}
              onBlur={() => handleNumericInputBlur(f, val, minVal, maxVal)}
              className="surface-well w-14 h-6.5 text-center text-[12px] font-bold tabular-nums rounded-md ink-primary outline-none disabled:opacity-55"
            />
            {!f.isReadOnly && (
              <button
                type="button"
                onClick={() =>
                  commitFieldChange(f, String(Math.min(maxVal, safeNum + 1)))
                }
                className="btn-tonal w-6 h-6.5 rounded-md flex items-center justify-center cursor-pointer"
              >
                <Plus className="w-2.5 h-2.5" />
              </button>
            )}
          </div>
          <span className="text-[10.5px] font-semibold text-accent w-6">{unit}</span>
          {renderCardBadges(ctx, f, val, vaultRec, freezeRule)}
        </div>
      </div>
    );
  }

  // 7. BOOLEAN Compact Row (Single-Line Toggle)
  if (sem === "boolean" || f.kind === "boolean" || f.kind === "bool") {
    const checked = normalizeBoolString(val) === "true";
    return (
      <div
        key={f.id}
        className={`${rowTone} px-2.5 py-1.5 min-h-[36px] flex items-center justify-between gap-2`}
      >
        <div className="flex items-center gap-1.5 min-w-0 flex-1">
          <span
            className="text-[12px] font-medium ink-primary truncate"
            title={pathLabel ? `${f.name} · ${pathLabel}` : f.name}
          >
            {f.name}
          </span>
          {f.isReadOnly && (
            <span
              title="Trường này bị FM27 khóa (chỉ đọc)"
              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full surface-well text-[9.5px] font-semibold ink-muted shrink-0 leading-none"
            >
              <Lock className="w-2.5 h-2.5 shrink-0" />
              <span>Chỉ đọc</span>
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            role="switch"
            aria-checked={checked}
            disabled={f.isReadOnly}
            onClick={() => {
              if (f.isReadOnly) return;
              commitFieldChange(f, checked ? "false" : "true");
            }}
            className={`w-9 h-5 rounded-full p-0.5 transition-colors duration-150 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shrink-0 ${
              checked
                ? "bg-accent"
                : dark
                ? "bg-white/[0.14]"
                : "bg-slate-900/[0.16]"
            }`}
          >
            <div
              className={`w-4 h-4 rounded-full bg-white shadow-sm transition-transform duration-150 ${
                checked ? "translate-x-4" : "translate-x-0"
              }`}
            />
          </button>
          {renderCardBadges(ctx, f, val, vaultRec, freezeRule)}
        </div>
      </div>
    );
  }

  // 8. NATIVE COLOR PICKER Compact Row
  if (f.kind === "color" || sem === "color") {
    const sk = f.stableKey;
    const rgba = parseRgba(val || f.displayValue || "");
    const resolvedHex =
      (colorPickerPreview?.fieldKey === sk ? colorPickerPreview.value : null) ??
      normalizeHexColor(val) ??
      rgba?.hex ??
      normalizeHexColor(f.displayValue) ??
      parseRgba(f.displayValue || "")?.hex ??
      null;
    const canEditColor =
      !f.isReadOnly && (f.kind === "color" || Boolean(resolvedHex));
    const hexInputVal =
      colorTextDrafts[sk] !== undefined
        ? colorTextDrafts[sk]
        : resolvedHex ?? val;
    const swatchInsetShadow = dark
      ? "inset 0 0 0 1px rgba(255,255,255,0.22)"
      : "inset 0 0 0 1px rgba(15,23,42,0.22)";

    const commitHexText = (rawText: string) => {
      const trimmed = rawText.trim();
      const candidate = trimmed.startsWith("#") ? trimmed : `#${trimmed}`;
      const normalized = normalizeHexColor(candidate);
      setColorTextDrafts((prev) => {
        if (!(sk in prev)) return prev;
        const next = { ...prev };
        delete next[sk];
        return next;
      });
      if (
        pendingColorCommitRef.current &&
        pendingColorCommitRef.current.field.stableKey !== sk
      ) {
        flushPendingColorCommitRef.current();
      } else if (
        pendingColorCommitRef.current &&
        pendingColorCommitRef.current.field.stableKey === sk
      ) {
        if (colorCommitTimerRef.current) {
          clearTimeout(colorCommitTimerRef.current);
          colorCommitTimerRef.current = null;
        }
        pendingColorCommitRef.current = null;
        setColorPickerPreview(null);
      }
      if (normalized && normalized !== resolvedHex) {
        commitFieldChange(f, normalized);
      }
    };

    if (!canEditColor) {
      return (
        <div
          key={f.id}
          className={`${rowTone} px-2.5 py-1.5 min-h-[38px] flex items-center justify-between gap-2`}
        >
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            <Palette className="w-3.5 h-3.5 ink-muted shrink-0" />
            <span className="text-[12px] font-medium ink-primary truncate" title={f.name}>
              {f.name}
            </span>
            <Lock className="w-3 h-3 ink-muted shrink-0" />
          </div>
          {resolvedHex ? (
            <div className="inline-flex items-center gap-1.5 surface-elevated px-2 py-0.5 rounded-md shrink-0">
              <span
                className="w-4 h-4 rounded-[4px] shrink-0"
                style={{
                  backgroundColor: resolvedHex,
                  boxShadow: swatchInsetShadow,
                }}
              />
              <span className="text-[11px] font-mono-code font-bold ink-primary">
                {resolvedHex}
              </span>
            </div>
          ) : (
            <span className="text-[11.5px] ink-muted truncate max-w-[160px]">
              {f.displayValue || val || "—"}
            </span>
          )}
        </div>
      );
    }

    return (
      <div
        key={f.id}
        className={`${rowTone} px-2.5 py-1.5 min-h-[38px] flex items-center justify-between gap-2`}
      >
        <div className="flex items-center gap-1.5 min-w-0 flex-1">
          <Palette className="w-3.5 h-3.5 text-accent shrink-0" />
          <span className="text-[12px] font-medium ink-primary truncate" title={f.name}>
            {f.name}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <div className="hidden sm:flex items-center gap-1">
            {CLUB_COLOR_SWATCHES.slice(0, 6).map((sw) => {
              const isCurrent = resolvedHex === sw.hex;
              return (
                <button
                  key={sw.hex}
                  type="button"
                  title={`${sw.name} (${sw.hex})`}
                  onClick={() => {
                    if (
                      pendingColorCommitRef.current &&
                      pendingColorCommitRef.current.field.stableKey !== sk
                    ) {
                      flushPendingColorCommitRef.current();
                    } else {
                      if (colorCommitTimerRef.current) {
                        clearTimeout(colorCommitTimerRef.current);
                        colorCommitTimerRef.current = null;
                      }
                      pendingColorCommitRef.current = null;
                      setColorPickerPreview(null);
                    }
                    setColorTextDrafts((prev) => {
                      if (!(sk in prev)) return prev;
                      const next = { ...prev };
                      delete next[sk];
                      return next;
                    });
                    commitFieldChange(f, sw.hex);
                  }}
                  style={{
                    backgroundColor: sw.hex,
                    boxShadow: isCurrent
                      ? "0 0 0 1.5px var(--accent)"
                      : swatchInsetShadow,
                  }}
                  className="w-4 h-4 rounded-[4px] shrink-0 transition-transform hover:scale-115 cursor-pointer"
                />
              );
            })}
          </div>

          <label
            className="relative w-6 h-6 rounded-md overflow-hidden shrink-0 cursor-pointer transition-transform hover:scale-105"
            title="Mở bảng chọn màu hệ thống"
            style={{
              backgroundColor: resolvedHex ?? "#111827",
              boxShadow: swatchInsetShadow,
            }}
          >
            <input
              type="color"
              value={resolvedHex ?? "#111827"}
              onChange={(e) => {
                const norm = normalizeHexColor(e.target.value);
                if (!norm) return;
                if (
                  pendingColorCommitRef.current &&
                  pendingColorCommitRef.current.field.stableKey !== sk
                ) {
                  flushPendingColorCommitRef.current();
                }
                setColorPickerPreview({ fieldKey: sk, value: norm });
                setColorTextDrafts((prev) => {
                  if (prev[sk] === undefined) return prev;
                  const next = { ...prev };
                  delete next[sk];
                  return next;
                });
                pendingColorCommitRef.current = { field: f, value: norm };
                if (colorCommitTimerRef.current) {
                  clearTimeout(colorCommitTimerRef.current);
                }
                colorCommitTimerRef.current = setTimeout(() => {
                  flushPendingColorCommitRef.current();
                }, 160);
              }}
              onBlur={() => flushPendingColorCommitRef.current()}
              className="absolute inset-0 opacity-0 w-full h-full cursor-pointer"
            />
          </label>

          <input
            type="text"
            value={hexInputVal}
            maxLength={7}
            placeholder="#RRGGBB"
            onChange={(e) => {
              const raw = e.target.value.toUpperCase();
              if (!/^#?[0-9A-F]{0,6}$/.test(raw)) return;
              setColorTextDrafts((prev) => ({ ...prev, [sk]: raw }));
              if (/^#[0-9A-F]{6}$/.test(raw)) {
                if (
                  pendingColorCommitRef.current &&
                  pendingColorCommitRef.current.field.stableKey !== sk
                ) {
                  flushPendingColorCommitRef.current();
                } else if (
                  pendingColorCommitRef.current &&
                  pendingColorCommitRef.current.field.stableKey === sk
                ) {
                  if (colorCommitTimerRef.current) {
                    clearTimeout(colorCommitTimerRef.current);
                    colorCommitTimerRef.current = null;
                  }
                  pendingColorCommitRef.current = null;
                  setColorPickerPreview(null);
                }
                commitFieldChange(f, raw);
              }
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || e.keyCode === 229) return;
              if (e.key === "Enter") {
                e.preventDefault();
                commitHexText(hexInputVal);
                e.currentTarget.blur();
              }
            }}
            onBlur={() => commitHexText(hexInputVal)}
            className="surface-well w-[78px] h-6.5 px-2 rounded-md text-[11.5px] font-mono-code font-bold uppercase text-center ink-primary outline-none"
          />
          {renderCardBadges(ctx, f, resolvedHex ?? val, vaultRec, freezeRule)}
        </div>
      </div>
    );
  }

  // 9. NATIVE DATE PICKER Compact Row
  if (f.kind === "date" || sem === "date") {
    const sk = f.stableKey;
    const trimmedVal = val.trim();
    const isoVal = isValidIsoDate(trimmedVal)
      ? trimmedVal
      : isValidIsoDate(f.value.trim())
      ? f.value.trim()
      : "";
    const dateInputVal =
      dateTextDrafts[sk] !== undefined ? dateTextDrafts[sk] : isoVal;
    const canEditDate = !f.isReadOnly && (f.kind === "date" || Boolean(isoVal));
    const normName = normalizeSearch(f.name);
    const isDobField = DOB_FIELD_RX.test(normName);
    const isContractEndField = !isDobField && CONTRACT_EXPIRY_FIELD_RX.test(normName);
    const age =
      isDobField && isoVal
        ? calcAgeFromIsoDate(
            isoVal,
            gameDate && isValidIsoDate(gameDate) ? gameDate : refYear
          )
        : null;
    const remainingLabel =
      isContractEndField && isoVal
        ? calcRemainingContractLabel(isoVal, refYear)
        : null;

    if (!canEditDate) {
      const rawCandidate = isoVal
        ? formatIsoDateDisplay(isoVal)
        : val && !/gamedate/i.test(val)
        ? val
        : f.displayValue && !/gamedate/i.test(f.displayValue)
        ? f.displayValue
        : "";

      return (
        <div
          key={f.id}
          className={`${rowTone} px-2.5 py-1.5 min-h-[36px] flex items-center justify-between gap-2`}
        >
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            <Calendar className="w-3.5 h-3.5 ink-muted shrink-0" />
            <span className="text-[12px] font-medium ink-primary truncate" title={f.name}>
              {f.name}
            </span>
            <Lock className="w-3 h-3 ink-muted shrink-0" />
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {age !== null && (
              <span className="px-1.5 py-0.5 rounded-md bg-accent-soft text-accent text-[10px] font-bold tabular-nums">
                {age}t
              </span>
            )}
            {remainingLabel && (
              <span className="px-1.5 py-0.5 rounded-md bg-accent-soft text-accent text-[10px] font-semibold">
                {remainingLabel}
              </span>
            )}
            <span className="px-2 py-0.5 rounded-md surface-elevated text-[11px] font-medium ink-secondary">
              {rawCandidate || "Chỉ đọc"}
            </span>
          </div>
        </div>
      );
    }

    const yearChips = [
      { label: "−1n", delta: -1 },
      { label: "+1n", delta: 1 },
      { label: "+3n", delta: 3 },
      { label: "+5n", delta: 5 },
    ];

    return (
      <div key={f.id} className={`${rowTone} px-2.5 py-1.5 space-y-1.5`}>
        <div className="flex items-center justify-between gap-2 min-w-0">
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            <Calendar className="w-3.5 h-3.5 text-accent shrink-0" />
            <span className="text-[12px] font-medium ink-primary truncate" title={f.name}>
              {f.name}
            </span>
            {age !== null && (
              <span className="px-1.5 py-0.5 rounded-md bg-accent-soft text-accent text-[10px] font-bold tabular-nums shrink-0">
                {age}t
              </span>
            )}
            {remainingLabel && (
              <span className="px-1.5 py-0.5 rounded-md bg-accent-soft text-accent text-[10px] font-semibold shrink-0">
                {remainingLabel}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <input
              type="date"
              min="1900-01-01"
              max="2150-12-31"
              disabled={f.isReadOnly}
              value={dateInputVal}
              onChange={(e) => {
                const nextDate = e.target.value;
                if (nextDate && isWritableGameDate(nextDate)) {
                  setDateTextDrafts((prev) => {
                    if (!(sk in prev)) return prev;
                    const next = { ...prev };
                    delete next[sk];
                    return next;
                  });
                  if (nextDate !== isoVal) {
                    commitFieldChange(f, nextDate);
                  }
                } else {
                  setDateTextDrafts((prev) => ({ ...prev, [sk]: nextDate }));
                }
              }}
              onBlur={() => {
                setDateTextDrafts((prev) => {
                  if (!(sk in prev)) return prev;
                  const next = { ...prev };
                  delete next[sk];
                  return next;
                });
              }}
              style={{ colorScheme: dark ? "dark" : "light" }}
              className="surface-well h-6.5 px-2 rounded-md text-[11.5px] font-mono-code font-semibold tabular-nums ink-primary outline-none disabled:opacity-55"
            />
            {renderCardBadges(ctx, f, val, vaultRec, freezeRule)}
          </div>
        </div>

        <div className="flex items-center justify-end gap-1">
          {yearChips.map((chip) => (
            <button
              key={chip.label}
              type="button"
              disabled={!isoVal}
              onClick={() => {
                if (!isoVal) return;
                setDateTextDrafts((prev) => {
                  if (!(sk in prev)) return prev;
                  const next = { ...prev };
                  delete next[sk];
                  return next;
                });
                const shifted = shiftIsoDateYears(isoVal, chip.delta);
                if (shifted && isWritableGameDate(shifted) && shifted !== isoVal) {
                  commitFieldChange(f, shifted);
                }
              }}
              className="btn-tonal h-5.5 px-2 rounded-md text-[10.5px] font-semibold cursor-pointer disabled:opacity-40"
            >
              {chip.label}
            </button>
          ))}
        </div>
      </div>
    );
  }

  // 9.5 DBRECORD Compact Row (with Injury Catalog badges for dbTableType === 6!)
  if (f.kind === "dbrecord" || sem === "dbrecord") {
    const displayStr = (f.displayValue || val || "").trim();
    const hasVal = Boolean(displayStr);
    const isClearing = clearingDbFieldKey === f.stableKey;
    const dbTypeLabel = getDbTableTypeLabel(f.dbTableType);
    const isInjuryDbField = f.dbTableType === 6 && hasVal;

    return (
      <div
        key={f.id}
        className={`${rowTone} px-2.5 py-1.5 min-h-[38px] flex flex-wrap items-center justify-between gap-2`}
      >
        <div className="flex items-center gap-1.5 min-w-0 flex-1">
          <Database className="w-3.5 h-3.5 text-accent shrink-0" />
          <span
            className="text-[12px] font-medium ink-primary truncate"
            title={`${f.name} (${dbTypeLabel})`}
          >
            {f.name}
          </span>
          {f.isReadOnly && (
            <span
              title="Trường này bị FM27 khóa (chỉ đọc)"
              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full surface-well text-[9.5px] font-semibold ink-muted shrink-0 leading-none"
            >
              <Lock className="w-2.5 h-2.5 shrink-0" />
              <span>Chỉ đọc</span>
            </span>
          )}
          {isInjuryDbField && (
            <InjuryCatalogBadge
              injuryText={displayStr}
              injuryCatalog={injuryCatalog}
              dark={dark}
              showInjuryName={false}
              onOpenInjuryDictionary={onOpenInjuryDictionary}
            />
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0 min-w-0">
          <span
            className={`surface-well h-6.5 px-2 rounded-md inline-flex items-center text-[11.5px] font-semibold truncate max-w-[160px] ${
              hasVal ? "ink-primary" : "ink-muted italic font-normal"
            }`}
            title={displayStr || "Chưa chọn"}
          >
            {displayStr || "Chưa chọn"}
          </span>

          {!f.isReadOnly && hasSetDbRecordField && (
            <>
              {hasSearchDbRecords && (
                <button
                  type="button"
                  disabled={!connected || isClearing}
                  title={!connected ? "Chưa kết nối FM27" : `Chọn ${dbTypeLabel}`}
                  onClick={() => onOpenDbPicker(f)}
                  className="btn-tonal inline-flex items-center gap-1 h-6.5 px-2 rounded-md text-[11px] font-semibold cursor-pointer disabled:opacity-45"
                >
                  <Search className="w-3 h-3 text-accent" />
                  <span>Đổi</span>
                </button>
              )}
              {hasVal && (
                <button
                  type="button"
                  disabled={!connected || isClearing}
                  title={!connected ? "Chưa kết nối FM27" : "Xóa bản ghi hiện tại"}
                  onClick={() => void handleClearDbRecordField(f)}
                  className={`inline-flex items-center justify-center h-6.5 w-6.5 rounded-md transition cursor-pointer disabled:opacity-45 ${
                    dark
                      ? "bg-rose-500/15 text-rose-300 hover:bg-rose-500/24"
                      : "bg-rose-500/14 text-rose-700 hover:bg-rose-500/22"
                  }`}
                >
                  {isClearing ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <Trash2 className="w-3 h-3" />
                  )}
                </button>
              )}
            </>
          )}
          {renderCardBadges(ctx, f, val, vaultRec, freezeRule)}
        </div>
      </div>
    );
  }

  // 10. NATION ID Compact Row
  if (sem === "nationId") {
    const parsed = parseInt(val || "0", 10);
    const safeNum = Number.isNaN(parsed) ? 0 : parsed;
    const minVal = f.min ?? -1;
    const nationName = resolveNationName(safeNum);

    return (
      <div
        key={f.id}
        className={`${rowTone} px-2.5 py-1.5 min-h-[38px] flex items-center justify-between gap-2`}
      >
        <div className="flex items-center gap-1.5 min-w-0 flex-1">
          <span className="text-[12px] font-medium ink-primary truncate" title={f.name}>
            {f.name}
          </span>
          {f.isReadOnly && (
            <span
              title="Trường này bị FM27 khóa (chỉ đọc)"
              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full surface-well text-[9.5px] font-semibold ink-muted shrink-0 leading-none"
            >
              <Lock className="w-2.5 h-2.5 shrink-0" />
              <span>Chỉ đọc</span>
            </span>
          )}
          <span className="px-1.5 py-0.5 rounded-md bg-accent-soft text-accent text-[10.5px] font-semibold truncate max-w-[120px]">
            {nationName ?? (safeNum < 0 ? "Chưa chọn" : `#${safeNum}`)}
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <div className="flex items-center gap-0.5">
            {!f.isReadOnly && (
              <button
                type="button"
                onClick={() =>
                  commitFieldChange(f, String(Math.max(minVal, safeNum - 1)))
                }
                className="btn-tonal w-6 h-6.5 rounded-md flex items-center justify-center cursor-pointer"
              >
                <Minus className="w-2.5 h-2.5" />
              </button>
            )}
            <input
              type="text"
              inputMode="numeric"
              disabled={f.isReadOnly}
              value={val}
              onFocus={() => handleNumericInputFocus(f)}
              onChange={(e) => handleNumericInputChange(f, e.target.value)}
              onKeyDown={handleNumericInputKeyDown}
              onBlur={() => handleNumericInputBlur(f, val, minVal, f.max)}
              className="surface-well w-14 h-6.5 text-center text-[12px] font-bold tabular-nums rounded-md ink-primary outline-none disabled:opacity-55"
            />
            {!f.isReadOnly && (
              <button
                type="button"
                onClick={() =>
                  commitFieldChange(
                    f,
                    String(
                      f.max !== undefined
                        ? Math.min(f.max, safeNum + 1)
                        : safeNum + 1
                    )
                  )
                }
                className="btn-tonal w-6 h-6.5 rounded-md flex items-center justify-center cursor-pointer"
              >
                <Plus className="w-2.5 h-2.5" />
              </button>
            )}
          </div>
          {renderCardBadges(ctx, f, val, vaultRec, freezeRule)}
        </div>
      </div>
    );
  }

  // 11. GENERAL NUMERIC Compact Row (ability200, reputation10k, capacity, percentage, attr20, number)
  if (f.kind === "number") {
    const isFloat = isFloatNumericField(f);
    const parsed = isFloat ? parseFloat(val || "0") : parseInt(val || "0", 10);
    const safeNum = Number.isNaN(parsed) ? 0 : parsed;
    const minVal = f.min ?? 0;
    const maxVal = f.max;
    const step = f.step ?? (maxVal && maxVal >= 1000 ? 100 : 1);
    const isDynamicPa = sem === "ability200" && minVal === -10;
    const dynamicPaInfo =
      isDynamicPa && safeNum < 0 ? formatPotentialBadge(safeNum) : null;
    const showBar =
      sem === "ability200" ||
      sem === "reputation10k" ||
      sem === "attr20" ||
      sem === "percentage";
    const displayMin = sem === "ability200" ? 0 : minVal;
    const displayMax =
      maxVal ??
      (sem === "reputation10k" ? 10000 : sem === "ability200" ? 200 : 100);
    const pct = Math.max(
      0,
      Math.min(
        100,
        displayMax > displayMin
          ? ((Math.max(displayMin, safeNum) - displayMin) /
              (displayMax - displayMin)) *
              100
          : 0
      )
    );
    const rangeHint = dynamicPaInfo?.rangeText
      ? `PA động ${dynamicPaInfo.label}`
      : maxVal !== undefined
      ? `${minVal.toLocaleString("en-US")}–${maxVal.toLocaleString("en-US")}${
          f.unit ? f.unit : ""
        }`
      : "";

    const handleStepDown = () => {
      let next = safeNum - step;
      if (isDynamicPa && next === 0) next = -1;
      next = Math.max(minVal, next);
      commitFieldChange(f, String(next));
    };

    const handleStepUp = () => {
      let next = safeNum + step;
      if (isDynamicPa && next === 0) next = 1;
      if (maxVal !== undefined) next = Math.min(maxVal, next);
      commitFieldChange(f, String(next));
    };

    return (
      <div
        key={f.id}
        title={f.isReadOnly ? "Trường này bị FM27 khóa (chỉ đọc)" : undefined}
        className={`${rowTone} px-2.5 py-1.5 min-h-[38px] flex items-center justify-between gap-2 ${
          f.isReadOnly ? "opacity-75" : ""
        }`}
      >
        <div className="flex items-center gap-1.5 min-w-0 flex-1">
          <span
            className="text-[12px] font-medium ink-primary truncate"
            title={[f.name, rangeHint, pathLabel].filter(Boolean).join(" · ")}
          >
            {f.name}
          </span>
          {f.isReadOnly && (
            <span
              title="Trường này bị FM27 khóa (chỉ đọc)"
              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full surface-well text-[9.5px] font-semibold ink-muted shrink-0 leading-none"
            >
              <Lock className="w-2.5 h-2.5 shrink-0" />
              <span>Chỉ đọc</span>
            </span>
          )}
          {isPlayer &&
            isRecommendedCaField(f) &&
            caField &&
            !caField.isReadOnly &&
            safeNum > 0 &&
            (() => {
              const targetCa = Math.max(1, Math.min(200, safeNum));
              const dynCeiling = getDynamicPaCeiling(livePa);
              const needsPaBump = Boolean(
                paField &&
                  !paField.isReadOnly &&
                  ((livePa > 0 && livePa < targetCa) ||
                    (dynCeiling !== null && targetCa > dynCeiling))
              );
              const alreadySynced = liveCa === targetCa;
              return (
                <button
                  type="button"
                  disabled={alreadySynced}
                  onClick={() => {
                    const updates: Array<{ field: FieldItem; value: string }> = [
                      { field: caField, value: String(targetCa) },
                    ];
                    if (needsPaBump && paField) {
                      updates.push({ field: paField, value: String(targetCa) });
                    }
                    commitBatchChanges(updates);
                  }}
                  title={
                    alreadySynced
                      ? "CA đã khớp với RCA hiện tại"
                      : needsPaBump
                      ? `Đồng bộ CA = RCA (${targetCa}) và tự động nâng PA lên ${targetCa}`
                      : `Đồng bộ 1-click CA = RCA (${targetCa})`
                  }
                  className={`shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9.5px] font-bold tabular-nums transition cursor-pointer disabled:opacity-45 disabled:cursor-default ${
                    alreadySynced
                      ? "surface-well ink-muted"
                      : "bg-accent-soft text-accent hover:brightness-110"
                  }`}
                >
                  <span>
                    {alreadySynced ? "CA = RCA ✓" : `CA = RCA (${targetCa})`}
                  </span>
                </button>
              );
            })()}
          {dynamicPaInfo?.rangeText && (
            <span className="px-1.5 py-0.5 rounded-md bg-sky-500/14 text-sky-400 text-[10px] font-semibold shrink-0">
              {dynamicPaInfo.label}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {showBar && !f.isReadOnly && (
            <div className="w-14 h-1 rounded-full overflow-hidden surface-well hidden sm:block">
              <div
                className="h-full rounded-full transition-all duration-150"
                style={{
                  width: `${pct}%`,
                  backgroundColor: barTone(
                    Math.max(displayMin, safeNum),
                    displayMin,
                    displayMax
                  ),
                }}
              />
            </div>
          )}

          <div className="flex items-center gap-0.5">
            {!f.isReadOnly && (
              <button
                type="button"
                onClick={handleStepDown}
                className="btn-tonal w-6 h-6.5 rounded-md flex items-center justify-center cursor-pointer"
              >
                <Minus className="w-2.5 h-2.5" />
              </button>
            )}
            <input
              type="text"
              inputMode={isFloat ? "decimal" : "numeric"}
              disabled={f.isReadOnly}
              value={val}
              title={
                f.isReadOnly
                  ? "Trường này bị FM27 khóa (chỉ đọc)"
                  : rangeHint || undefined
              }
              onFocus={() => handleNumericInputFocus(f)}
              onChange={(e) => handleNumericInputChange(f, e.target.value)}
              onKeyDown={handleNumericInputKeyDown}
              onBlur={() =>
                handleNumericInputBlur(f, val, minVal, maxVal, isDynamicPa)
              }
              className={`surface-well ${
                (maxVal ?? 0) > 200 || Math.abs(safeNum) >= 1000 ? "w-20" : "w-12"
              } h-6.5 px-1.5 text-center text-[12px] font-bold tabular-nums rounded-md outline-none disabled:opacity-55 disabled:cursor-not-allowed ${
                f.isReadOnly
                  ? "ink-muted"
                  : isDynamicPa && safeNum < 0
                  ? dark
                    ? "text-[#38bdf8]"
                    : "text-[#0369a1]"
                  : maxVal !== undefined
                  ? numTone(safeNum, displayMin, displayMax, dark)
                  : "ink-primary"
              }`}
            />
            {!f.isReadOnly && (
              <button
                type="button"
                onClick={handleStepUp}
                className="btn-tonal w-6 h-6.5 rounded-md flex items-center justify-center cursor-pointer"
              >
                <Plus className="w-2.5 h-2.5" />
              </button>
            )}
            {!f.isReadOnly &&
              (sem === "reputation10k" ||
                sem === "attr20" ||
                sem === "percentage") &&
              maxVal !== undefined && (
                <button
                  type="button"
                  onClick={() => commitFieldChange(f, String(maxVal))}
                  className="btn-tonal h-6.5 px-1.5 rounded-md text-[10px] font-semibold cursor-pointer ml-0.5"
                  title={`Đặt tối đa ${maxVal.toLocaleString("en-US")}`}
                >
                  Max
                </button>
              )}
          </div>

          {renderCardBadges(ctx, f, val, vaultRec, freezeRule)}
        </div>
      </div>
    );
  }

  // 12. STRING / REF / FALLBACK Compact Row (with Injury Catalog badge when matching injury text!)
  const formattedFallback = formatFieldDisplay(f, val, currencySymbol);
  const normFieldName = normalizeSearch(f.name);
  const candidateInjuryText =
    entity.kind === "person" &&
    INJURY_ROW_NAME_RX.test(normFieldName) &&
    !INJURY_ROW_EXCLUDE_RX.test(normFieldName)
      ? (f.displayValue || val || "").trim()
      : "";
  const matchedInjury =
    candidateInjuryText && injuryCatalog && injuryCatalog.length > 0
      ? matchInjuryEntry(candidateInjuryText, injuryCatalog)
      : null;

  return (
    <div
      key={f.id}
      className={`${rowTone} px-2.5 py-1.5 min-h-[38px] flex flex-wrap items-center justify-between gap-2`}
    >
      <div className="flex items-center gap-1.5 min-w-0 flex-1">
        <span
          className="text-[12px] font-medium ink-primary truncate"
          title={pathLabel ? `${f.name} · ${pathLabel}` : f.name}
        >
          {f.name}
        </span>
        {f.isReadOnly && (
          <span
            title="Trường này bị FM27 khóa (chỉ đọc)"
            className="inline-flex items-center shrink-0 ink-muted"
          >
            <Lock className="w-3 h-3" />
          </span>
        )}
        {matchedInjury && candidateInjuryText && (
          <InjuryCatalogBadge
            injuryText={candidateInjuryText}
            injuryCatalog={injuryCatalog}
            dark={dark}
            showInjuryName={false}
            onOpenInjuryDictionary={onOpenInjuryDictionary}
          />
        )}
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        {f.kind === "string" && !f.isReadOnly ? (
          <input
            type="text"
            value={val}
            onChange={(e) => commitFieldChange(f, e.target.value)}
            className="surface-well w-44 h-6.5 px-2 rounded-md text-[12px] ink-primary outline-none"
          />
        ) : (
          <span
            className="text-[11.5px] ink-secondary truncate max-w-[190px]"
            title={formattedFallback}
          >
            {formattedFallback}
          </span>
        )}
        {renderCardBadges(ctx, f, val, vaultRec, freezeRule)}
      </div>
    </div>
  );
}

export function renderCompactFieldPanels(
  ctx: EntityFieldRenderContext,
  fieldsList: FieldItem[],
  fallbackGroupTitle?: string
) {
  if (fieldsList.length === 0) return null;
  const groups: Array<{ title: string; items: FieldItem[] }> = [];
  const byTitle = new Map<string, FieldItem[]>();

  for (const f of fieldsList) {
    const cleaned = cleanPathLabel(f.path);
    const title = cleaned || fallbackGroupTitle || "Thông tin chi tiết";
    let arr = byTitle.get(title);
    if (!arr) {
      arr = [];
      byTitle.set(title, arr);
      groups.push({ title, items: arr });
    }
    arr.push(f);
  }

  return (
    <div className="space-y-2.5">
      {groups.map((grp) => {
        const editableAttr20 = grp.items.filter(
          (f) =>
            !f.isReadOnly && f.semanticType === "attr20" && (f.max ?? 20) === 20
        );
        return (
          <section
            key={grp.title}
            className="surface-card rounded-xl overflow-hidden min-w-0"
          >
            <div className="surface-elevated px-3 py-1.5 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="text-[11px] font-bold uppercase tracking-wider ink-secondary truncate">
                  {grp.title}
                </span>
                <span className="text-[10.5px] font-semibold tabular-nums ink-muted">
                  {grp.items.length}
                </span>
              </div>
              {editableAttr20.length >= 2 && (
                <button
                  type="button"
                  onClick={() =>
                    ctx.commitBatchChanges(
                      editableAttr20.map((field) => ({ field, value: "20" }))
                    )
                  }
                  title={`Đặt toàn bộ ${editableAttr20.length} chỉ số 1–20 trong nhóm này lên tối đa 20`}
                  className="text-[10.5px] font-semibold text-accent hover:brightness-110 transition cursor-pointer shrink-0"
                >
                  Max 20 ({editableAttr20.length})
                </button>
              )}
            </div>

            <div className="p-1.5 grid grid-cols-1 lg:grid-cols-2 gap-1">
              {grp.items.map((item) => renderGeneralFieldCard(ctx, item))}
            </div>
          </section>
        );
      })}
    </div>
  );
}
