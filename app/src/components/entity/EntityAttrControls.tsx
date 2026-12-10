import React from "react";
import {
  AlertTriangle,
  Loader2,
  Lock,
  Minus,
  Plus,
  RotateCcw,
  Snowflake,
} from "lucide-react";
import type {
  EntityResponse,
  FieldItem,
  FieldMetaResponse,
  FreezeRule,
  HeightUnit,
  RamInjuryEntry,
  VaultRecord,
  WagePeriod,
  WeightUnit,
} from "../../types";
import {
  formatFieldDisplay,
  formatPotentialBadge,
  getDynamicPaCeiling,
  isRecommendedCaField,
} from "../../utils/fieldMeta";
import type { AttrHighlightTier, EditorRoleProfile } from "../../utils/roleAttributes";
import { cleanPathLabel } from "../../utils/text";
import {
  barTone,
  invertedBarTone,
  invertedNumTone,
  numTone,
} from "./entityHelpers";

export interface EntityFieldRenderContext {
  entity: EntityResponse;
  dark: boolean;
  connected: boolean;
  currencySymbol: string;
  wagePeriod: WagePeriod;
  heightUnit: HeightUnit;
  weightUnit: WeightUnit;
  injuryCatalog?: RamInjuryEntry[];
  onOpenInjuryDictionary?: (initialQuery?: string) => void;
  isPlayer: boolean;
  isSearching: boolean;
  gameDate?: string;
  refYear: number;
  drafts: Record<string, string>;
  caField?: FieldItem;
  paField?: FieldItem;
  liveCa: number;
  livePa: number;
  activeRoleProfile: EditorRoleProfile | null;

  scrubPreview: { fieldId: string; value: number } | null;
  setScrubPreview: React.Dispatch<
    React.SetStateAction<{ fieldId: string; value: number } | null>
  >;
  scrubPreviewRef: React.MutableRefObject<{ fieldId: string; value: number } | null>;

  sliderDrag: { fieldId: string; value: string } | null;
  setSliderDrag: React.Dispatch<
    React.SetStateAction<{ fieldId: string; value: string } | null>
  >;
  sliderDragRef: React.MutableRefObject<{ field: FieldItem; value: string } | null>;
  commitSliderDragRef: React.MutableRefObject<() => void>;

  colorTextDrafts: Record<string, string>;
  setColorTextDrafts: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  colorPickerPreview: { fieldKey: string; value: string } | null;
  setColorPickerPreview: React.Dispatch<
    React.SetStateAction<{ fieldKey: string; value: string } | null>
  >;
  colorCommitTimerRef: React.MutableRefObject<ReturnType<typeof setTimeout> | null>;
  pendingColorCommitRef: React.MutableRefObject<{
    field: FieldItem;
    value: string;
  } | null>;
  flushPendingColorCommitRef: React.MutableRefObject<() => void>;

  dateTextDrafts: Record<string, string>;
  setDateTextDrafts: React.Dispatch<React.SetStateAction<Record<string, string>>>;

  openEnumKey: string | null;
  setOpenEnumKey: React.Dispatch<React.SetStateAction<string | null>>;
  enumSearch: string;
  setEnumSearch: React.Dispatch<React.SetStateAction<string>>;
  fieldMetaCache: Map<string, FieldMetaResponse>;
  fieldMetaError: Record<string, string>;
  loadingMetaKey: string | null;
  optionalTickedOverride: Record<string, boolean>;
  togglingOptionalKey: string | null;
  enumBaselineRef: React.MutableRefObject<
    Map<string, { value: string; displayValue: string }>
  >;
  clearingDbFieldKey: string | null;

  getValue: (f: FieldItem) => string;
  getVaultRecord: (f: FieldItem) => VaultRecord | undefined;
  getFreezeRule: (f: FieldItem) => FreezeRule | undefined;
  hasFreezeValueConflict: (
    f: FieldItem,
    currentVal: string,
    rule?: FreezeRule
  ) => boolean;
  commitFieldChange: (f: FieldItem, nextValue: string) => void;
  commitBatchChanges: (changes: Array<{ field: FieldItem; value: string }>) => void;
  handleNumericInputFocus: (f: FieldItem) => void;
  handleNumericInputChange: (f: FieldItem, nextValue: string) => void;
  handleNumericInputKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => void;
  handleNumericInputBlur: (
    f: FieldItem,
    currentVal: string,
    minVal?: number,
    maxVal?: number,
    skipZero?: boolean
  ) => void;
  handleToggleEnumDropdown: (f: FieldItem) => Promise<void>;
  loadFieldMetaForField: (f: FieldItem) => Promise<void>;
  handleToggleOptionalClick: (f: FieldItem, currentTicked: boolean) => Promise<void>;
  handleClearDbRecordField: (f: FieldItem) => Promise<void>;
  onOpenDbPicker: (f: FieldItem) => void;
  onRestoreField: (record: VaultRecord) => Promise<void>;
  onToggleFreezeField: (field: FieldItem, currentValue: string) => void;
  onUpdateFreezeTarget?: (
    ruleId: string,
    newValue: string,
    displayValue?: string
  ) => void;
  hasLoadFieldMeta: boolean;
  hasToggleOptionalField: boolean;
  hasSetDbRecordField: boolean;
  hasSearchDbRecords: boolean;
}

// =========================================================================
// Shared Card Header Metadata (Optional Toggle + Vault + Freeze Conflict/Toggle)
// =========================================================================
export function renderCardBadges(
  ctx: EntityFieldRenderContext,
  f: FieldItem,
  val: string,
  vaultRec?: VaultRecord,
  freezeRule?: FreezeRule
) {
  const {
    dark,
    connected,
    currencySymbol,
    fieldMetaCache,
    optionalTickedOverride,
    togglingOptionalKey,
    hasFreezeValueConflict,
    hasToggleOptionalField,
    handleToggleOptionalClick,
    onRestoreField,
    onUpdateFreezeTarget,
    onToggleFreezeField,
  } = ctx;

  const sk = f.stableKey;
  const cachedMeta = fieldMetaCache.get(sk);
  const isOptionalField = Boolean(f.isOptional || cachedMeta?.isOptional);
  const isOptionalTicked =
    optionalTickedOverride[sk] ??
    f.isOptionalFieldTicked ??
    cachedMeta?.isOptionalFieldTicked ??
    true;
  const isFreezeActive = Boolean(freezeRule && freezeRule.enabled);
  const isFreezePaused = Boolean(freezeRule && !freezeRule.enabled);
  const freezeConflict = hasFreezeValueConflict(f, val, freezeRule);

  return (
    <div className="flex items-center gap-1.5 shrink-0 flex-wrap justify-end">
      {isOptionalField && hasToggleOptionalField && !f.isReadOnly && (
        <button
          type="button"
          disabled={!connected || togglingOptionalKey === sk}
          onClick={() => void handleToggleOptionalClick(f, isOptionalTicked)}
          title={
            !connected
              ? "Chưa kết nối FM27"
              : isOptionalTicked
              ? "Trường tùy chọn đang bật — bấm để tắt"
              : "Trường tùy chọn đang tắt — bấm để bật"
          }
          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
            isOptionalTicked
              ? "bg-accent-soft text-accent"
              : "surface-elevated ink-muted hover:text-[var(--ink-primary)]"
          }`}
        >
          {togglingOptionalKey === sk ? (
            <Loader2 className="w-2.5 h-2.5 animate-spin" />
          ) : (
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                isOptionalTicked ? "bg-accent" : "bg-current opacity-50"
              }`}
            />
          )}
          <span>{isOptionalTicked ? "Bật mục" : "Đang tắt"}</span>
        </button>
      )}
      {vaultRec && (
        <button
          type="button"
          onClick={() => void onRestoreField(vaultRec)}
          title="Khôi phục giá trị gốc trong Vault"
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-accent-soft text-accent text-[10.5px] font-semibold cursor-pointer hover:brightness-110 transition max-w-[140px]"
        >
          <RotateCcw className="w-2.5 h-2.5 shrink-0" />
          <span className="truncate">
            Gốc:{" "}
            {vaultRec.originalDisplay ||
              formatFieldDisplay(f, vaultRec.originalValue, currencySymbol)}
          </span>
        </button>
      )}
      {freezeRule && freezeConflict && (
        <button
          type="button"
          onClick={() => {
            if (onUpdateFreezeTarget) {
              onUpdateFreezeTarget(
                freezeRule.id,
                val,
                formatFieldDisplay(f, val, currencySymbol)
              );
            }
          }}
          title={
            onUpdateFreezeTarget
              ? `Đang khóa ở ${
                  freezeRule.displayValue || freezeRule.targetValue
                }, khác giá trị hiện tại (${formatFieldDisplay(
                  f,
                  val,
                  currencySymbol
                )}) — bấm để đồng bộ mục tiêu khóa`
              : `Đang khóa ở ${
                  freezeRule.displayValue || freezeRule.targetValue
                } — lưu thay đổi sẽ tự đồng bộ mục tiêu khóa`
          }
          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold tabular-nums max-w-[130px] transition ${
            dark
              ? "bg-amber-500/18 text-amber-300 hover:bg-amber-500/28"
              : "bg-amber-500/18 text-amber-800 hover:bg-amber-500/28"
          } ${onUpdateFreezeTarget ? "cursor-pointer" : "cursor-default"}`}
        >
          <AlertTriangle className="w-2.5 h-2.5 shrink-0" />
          <span className="truncate">
            Khóa {freezeRule.displayValue || freezeRule.targetValue}
          </span>
        </button>
      )}
      {!f.isReadOnly && (
        <button
          type="button"
          onClick={() => onToggleFreezeField(f, val)}
          title={
            isFreezeActive
              ? `Đang đóng băng (${
                  freezeRule!.displayValue || freezeRule!.targetValue
                }) — bấm để bỏ`
              : isFreezePaused
              ? "Đóng băng đang tạm dừng — bấm để bật lại"
              : "Đóng băng trường này (Auto-Freeze)"
          }
          className={`w-6 h-6 rounded-full flex items-center justify-center transition cursor-pointer ${
            isFreezeActive
              ? dark
                ? "text-sky-400 bg-sky-400/15"
                : "text-sky-600 bg-sky-500/15"
              : isFreezePaused
              ? `${
                  dark
                    ? "bg-white/[0.06] hover:text-sky-400"
                    : "bg-slate-900/[0.07] hover:text-sky-600"
                } ink-muted opacity-70 hover:opacity-100`
              : `btn-ghost ink-muted ${
                  dark ? "hover:text-sky-400" : "hover:text-sky-600"
                }`
          }`}
        >
          <Snowflake className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
}

// =========================================================================
// Compact CA / Recommended CA / PA Card (Slim ~56px strip with inline stepper + scrub bar)
// =========================================================================
export function renderCompactAbilityCard(
  ctx: EntityFieldRenderContext,
  f: FieldItem
) {
  const {
    dark,
    currencySymbol,
    isPlayer,
    drafts,
    caField,
    paField,
    liveCa,
    livePa,
    scrubPreview,
    setScrubPreview,
    scrubPreviewRef,
    getValue,
    getVaultRecord,
    getFreezeRule,
    hasFreezeValueConflict,
    commitFieldChange,
    commitBatchChanges,
    handleNumericInputFocus,
    handleNumericInputChange,
    handleNumericInputKeyDown,
    handleNumericInputBlur,
    onRestoreField,
    onToggleFreezeField,
    onUpdateFreezeTarget,
  } = ctx;

  const val = getValue(f);
  const isDirty = drafts[f.id] !== undefined && drafts[f.id] !== f.value;
  const vaultRec = getVaultRecord(f);
  const freezeRule = getFreezeRule(f);
  const isFreezeActive = Boolean(freezeRule && freezeRule.enabled);
  const isFreezePaused = Boolean(freezeRule && !freezeRule.enabled);
  const freezeConflict = hasFreezeValueConflict(f, val, freezeRule);
  const parsed = parseInt(val || "0", 10);
  const safeNum = Number.isNaN(parsed) ? 0 : parsed;
  const minVal = f.min ?? 0;
  const maxVal = f.max ?? 200;
  const step = Math.max(1, f.step ?? 1);
  const isDynamicPa = f.semanticType === "ability200" && minVal === -10;
  const dynamicPaInfo =
    isDynamicPa && safeNum < 0 ? formatPotentialBadge(safeNum) : null;
  const isScrubbing = scrubPreview?.fieldId === f.id;
  const displayNum = isScrubbing ? scrubPreview.value : safeNum;
  const displayVal = isScrubbing ? String(scrubPreview.value) : val;
  const barMin = isDynamicPa ? 1 : Math.max(0, minVal);
  const barMax = Math.max(barMin + 1, maxVal);
  const pct = Math.max(
    0,
    Math.min(
      100,
      displayNum < barMin
        ? 0
        : ((displayNum - barMin) / (barMax - barMin)) * 100
    )
  );

  const computeAbilityScrub = (e: React.PointerEvent<HTMLDivElement>): number => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return Math.max(barMin, safeNum);
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const raw = barMin + ratio * (barMax - barMin);
    const snapped = barMin + Math.round((raw - barMin) / step) * step;
    return Math.max(barMin, Math.min(barMax, snapped));
  };

  const handleStepDown = () => {
    let next = safeNum - step;
    if (isDynamicPa && next === 0) next = -1;
    next = Math.max(minVal, next);
    commitFieldChange(f, String(next));
  };

  const handleStepUp = () => {
    let next = safeNum + step;
    if (isDynamicPa && next === 0) next = 1;
    next = Math.min(maxVal, next);
    commitFieldChange(f, String(next));
  };

  return (
    <div
      key={f.id}
      className={`surface-card rounded-xl h-full p-2.5 flex flex-col justify-between gap-1.5 transition min-w-0 ${
        isDirty ? "field-dirty" : vaultRec ? "field-vault-modified" : ""
      } ${f.isReadOnly ? "opacity-75" : ""}`}
    >
      {/* Top Row: Title + Freeze/Vault + Inline Stepper/Input */}
      <div className="flex items-center justify-between gap-1.5 min-w-0">
        <div className="flex items-center gap-1 min-w-0 flex-1">
          <span
            className="text-[12px] font-semibold ink-primary truncate"
            title={
              f.isReadOnly
                ? `${f.name} — Trường này bị FM27 khóa (chỉ đọc)`
                : f.name
            }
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
          {vaultRec && (
            <button
              type="button"
              onClick={() => void onRestoreField(vaultRec)}
              title={`Khôi phục giá trị gốc (${
                vaultRec.originalDisplay ||
                formatFieldDisplay(f, vaultRec.originalValue, currencySymbol)
              })`}
              className="shrink-0 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-accent-soft text-accent text-[9.5px] font-semibold cursor-pointer hover:brightness-110 transition"
            >
              {vaultRec.originalValue}
            </button>
          )}
          {freezeRule && freezeConflict && (
            <button
              type="button"
              onClick={() => {
                if (onUpdateFreezeTarget) {
                  onUpdateFreezeTarget(
                    freezeRule.id,
                    val,
                    formatFieldDisplay(f, val, currencySymbol)
                  );
                }
              }}
              title={
                onUpdateFreezeTarget
                  ? `Đang khóa ở ${
                      freezeRule.displayValue || freezeRule.targetValue
                    }, khác giá trị hiện tại (${val}) — bấm để đồng bộ`
                  : `Đang khóa ở ${
                      freezeRule.displayValue || freezeRule.targetValue
                    }`
              }
              className={`shrink-0 px-1.5 py-0.5 rounded-full text-[9.5px] font-bold tabular-nums max-w-[72px] truncate ${
                dark
                  ? "bg-amber-500/18 text-amber-300 hover:bg-amber-500/28"
                  : "bg-amber-500/18 text-amber-800 hover:bg-amber-500/28"
              } ${onUpdateFreezeTarget ? "cursor-pointer" : "cursor-default"}`}
            >
              Khóa {freezeRule.displayValue || freezeRule.targetValue}
            </button>
          )}
          {!f.isReadOnly && (
            <button
              type="button"
              onClick={() => onToggleFreezeField(f, val)}
              title={
                isFreezeActive
                  ? `Đang đóng băng (${
                      freezeRule!.displayValue || freezeRule!.targetValue
                    }) — bấm để bỏ`
                  : isFreezePaused
                  ? "Đóng băng đang tạm dừng — bấm để bật lại"
                  : "Đóng băng trường này (Auto-Freeze)"
              }
              className={`shrink-0 w-5 h-5 rounded-full flex items-center justify-center transition cursor-pointer ${
                isFreezeActive
                  ? dark
                    ? "text-sky-400 bg-sky-400/15"
                    : "text-sky-600 bg-sky-500/15"
                  : isFreezePaused
                  ? `${
                      dark
                        ? "bg-white/[0.06] hover:text-sky-400"
                        : "bg-slate-900/[0.07] hover:text-sky-600"
                    } ink-muted opacity-70 hover:opacity-100`
                  : `btn-ghost ink-muted ${
                      dark ? "hover:text-sky-400" : "hover:text-sky-600"
                    }`
              }`}
            >
              <Snowflake className="w-3 h-3" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          {!f.isReadOnly && (
            <button
              type="button"
              onClick={handleStepDown}
              aria-label={`Giảm ${f.name}`}
              className="btn-tonal w-6 h-6 rounded-md flex items-center justify-center cursor-pointer"
            >
              <Minus className="w-2.5 h-2.5" />
            </button>
          )}
          <input
            type="text"
            inputMode="numeric"
            disabled={f.isReadOnly}
            value={displayVal}
            title={f.isReadOnly ? "Trường này bị FM27 khóa (chỉ đọc)" : undefined}
            onFocus={() => handleNumericInputFocus(f)}
            onChange={(e) => handleNumericInputChange(f, e.target.value)}
            onKeyDown={handleNumericInputKeyDown}
            onBlur={() =>
              handleNumericInputBlur(f, val, minVal, maxVal, isDynamicPa)
            }
            className={`surface-well w-11 h-6 px-1 text-center text-[12.5px] font-bold tabular-nums rounded-md outline-none disabled:opacity-55 disabled:cursor-not-allowed ${
              f.isReadOnly
                ? "ink-muted"
                : isDynamicPa && displayNum < 0
                ? dark
                  ? "text-[#38bdf8]"
                  : "text-[#0369a1]"
                : numTone(Math.max(barMin, displayNum), barMin, barMax, dark)
            }`}
          />
          {!f.isReadOnly && (
            <button
              type="button"
              onClick={handleStepUp}
              aria-label={`Tăng ${f.name}`}
              className="btn-tonal w-6 h-6 rounded-md flex items-center justify-center cursor-pointer"
            >
              <Plus className="w-2.5 h-2.5" />
            </button>
          )}
        </div>
      </div>

      {/* Bottom Row: Interactive Slim Slider Bar + Compact Range Caption */}
      <div className="flex items-center gap-2">
        <div
          onPointerDown={(e) => {
            if (f.isReadOnly) return;
            try {
              e.currentTarget.setPointerCapture(e.pointerId);
            } catch {
              // Ignore synthetic pointer events
            }
            const next = computeAbilityScrub(e);
            scrubPreviewRef.current = { fieldId: f.id, value: next };
            setScrubPreview({ fieldId: f.id, value: next });
          }}
          onPointerMove={(e) => {
            if (f.isReadOnly || scrubPreviewRef.current?.fieldId !== f.id) return;
            if ((e.buttons & 1) === 0) return;
            const next = computeAbilityScrub(e);
            if (next !== scrubPreviewRef.current.value) {
              scrubPreviewRef.current = { fieldId: f.id, value: next };
              setScrubPreview({ fieldId: f.id, value: next });
            }
          }}
          onPointerUp={(e) => {
            if (f.isReadOnly || scrubPreviewRef.current?.fieldId !== f.id) return;
            const finalVal = computeAbilityScrub(e);
            scrubPreviewRef.current = null;
            setScrubPreview(null);
            if (String(finalVal) !== val) commitFieldChange(f, String(finalVal));
          }}
          onPointerCancel={() => {
            if (scrubPreviewRef.current?.fieldId === f.id) {
              scrubPreviewRef.current = null;
              setScrubPreview(null);
            }
          }}
          title={
            f.isReadOnly
              ? "Trường này bị FM27 khóa (chỉ đọc)"
              : `Kéo trực tiếp (${barMin}–${barMax})`
          }
          className={`flex-1 py-1 touch-none ${
            f.isReadOnly ? "cursor-not-allowed opacity-45" : "cursor-ew-resize"
          }`}
        >
          <div className="h-1.5 rounded-full overflow-hidden surface-well">
            <div
              className={`h-full rounded-full ${
                isScrubbing ? "" : "transition-all duration-100"
              }`}
              style={{
                width: `${pct}%`,
                backgroundColor: f.isReadOnly
                  ? "var(--ink-muted)"
                  : barTone(Math.max(barMin, displayNum), barMin, barMax),
              }}
            />
          </div>
        </div>

        <span className="text-[10px] ink-muted tabular-nums shrink-0">
          {dynamicPaInfo?.rangeText
            ? `PA ${dynamicPaInfo.label}`
            : isDynamicPa
            ? "−10..200"
            : `${minVal}–${maxVal}`}
        </span>
      </div>
    </div>
  );
}

// =========================================================================
// Compact Reputation Card (Slim equal-height 0–10,000 strip with Max + scrub)
// =========================================================================
export function renderCompactReputationCard(
  ctx: EntityFieldRenderContext,
  f: FieldItem
) {
  const {
    dark,
    currencySymbol,
    isPlayer,
    drafts,
    caField,
    paField,
    liveCa,
    livePa,
    scrubPreview,
    setScrubPreview,
    scrubPreviewRef,
    getValue,
    getVaultRecord,
    getFreezeRule,
    hasFreezeValueConflict,
    commitFieldChange,
    commitBatchChanges,
    handleNumericInputFocus,
    handleNumericInputChange,
    handleNumericInputKeyDown,
    handleNumericInputBlur,
    onRestoreField,
    onToggleFreezeField,
    onUpdateFreezeTarget,
  } = ctx;

  const val = getValue(f);
  const isDirty = drafts[f.id] !== undefined && drafts[f.id] !== f.value;
  const vaultRec = getVaultRecord(f);
  const freezeRule = getFreezeRule(f);
  const isFreezeActive = Boolean(freezeRule && freezeRule.enabled);
  const isFreezePaused = Boolean(freezeRule && !freezeRule.enabled);
  const freezeConflict = hasFreezeValueConflict(f, val, freezeRule);
  const parsed = parseInt(val || "0", 10);
  const safeNum = Number.isNaN(parsed) ? 0 : parsed;
  const minVal = f.min ?? 0;
  const maxVal = f.max ?? 10000;
  const step = Math.max(1, f.step ?? 100);
  const isScrubbing = scrubPreview?.fieldId === f.id;
  const displayNum = isScrubbing ? scrubPreview.value : safeNum;
  const displayVal = isScrubbing ? String(scrubPreview.value) : val;
  const span = Math.max(1, maxVal - minVal);
  const pct = Math.max(
    0,
    Math.min(100, ((Math.max(minVal, displayNum) - minVal) / span) * 100)
  );

  const computeRepScrub = (e: React.PointerEvent<HTMLDivElement>): number => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return Math.max(minVal, safeNum);
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const raw = minVal + ratio * (maxVal - minVal);
    const snapped = minVal + Math.round((raw - minVal) / step) * step;
    return Math.max(minVal, Math.min(maxVal, snapped));
  };

  const handleStepDown = () => {
    commitFieldChange(f, String(Math.max(minVal, safeNum - step)));
  };

  const handleStepUp = () => {
    commitFieldChange(f, String(Math.min(maxVal, safeNum + step)));
  };

  return (
    <div
      key={f.id}
      className={`surface-card rounded-xl h-full p-2.5 flex flex-col justify-between gap-1.5 transition min-w-0 ${
        isDirty ? "field-dirty" : vaultRec ? "field-vault-modified" : ""
      } ${f.isReadOnly ? "opacity-75" : ""}`}
    >
      <div className="flex items-center justify-between gap-1.5 min-w-0">
        <div className="flex items-center gap-1 min-w-0 flex-1">
          <span
            className="text-[12px] font-semibold ink-primary truncate"
            title={
              f.isReadOnly
                ? `${f.name} — Trường này bị FM27 khóa (chỉ đọc)`
                : f.name
            }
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
          {vaultRec && (
            <button
              type="button"
              onClick={() => void onRestoreField(vaultRec)}
              title={`Khôi phục giá trị gốc (${
                vaultRec.originalDisplay ||
                formatFieldDisplay(f, vaultRec.originalValue, currencySymbol)
              })`}
              className="shrink-0 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-accent-soft text-accent text-[9.5px] font-semibold cursor-pointer hover:brightness-110 transition"
            >
              {vaultRec.originalValue}
            </button>
          )}
          {freezeRule && freezeConflict && (
            <button
              type="button"
              onClick={() => {
                if (onUpdateFreezeTarget) {
                  onUpdateFreezeTarget(
                    freezeRule.id,
                    val,
                    formatFieldDisplay(f, val, currencySymbol)
                  );
                }
              }}
              title={
                onUpdateFreezeTarget
                  ? `Đang khóa ở ${
                      freezeRule.displayValue || freezeRule.targetValue
                    }, khác giá trị hiện tại (${val}) — bấm để đồng bộ`
                  : `Đang khóa ở ${
                      freezeRule.displayValue || freezeRule.targetValue
                    }`
              }
              className={`shrink-0 px-1.5 py-0.5 rounded-full text-[9.5px] font-bold tabular-nums max-w-[72px] truncate ${
                dark
                  ? "bg-amber-500/18 text-amber-300 hover:bg-amber-500/28"
                  : "bg-amber-500/18 text-amber-800 hover:bg-amber-500/28"
              } ${onUpdateFreezeTarget ? "cursor-pointer" : "cursor-default"}`}
            >
              Khóa {freezeRule.displayValue || freezeRule.targetValue}
            </button>
          )}
          {!f.isReadOnly && (
            <button
              type="button"
              onClick={() => onToggleFreezeField(f, val)}
              title={
                isFreezeActive
                  ? `Đang đóng băng (${
                      freezeRule!.displayValue || freezeRule!.targetValue
                    }) — bấm để bỏ`
                  : isFreezePaused
                  ? "Đóng băng đang tạm dừng — bấm để bật lại"
                  : "Đóng băng trường này (Auto-Freeze)"
              }
              className={`shrink-0 w-5 h-5 rounded-full flex items-center justify-center transition cursor-pointer ${
                isFreezeActive
                  ? dark
                    ? "text-sky-400 bg-sky-400/15"
                    : "text-sky-600 bg-sky-500/15"
                  : isFreezePaused
                  ? `${
                      dark
                        ? "bg-white/[0.06] hover:text-sky-400"
                        : "bg-slate-900/[0.07] hover:text-sky-600"
                    } ink-muted opacity-70 hover:opacity-100`
                  : `btn-ghost ink-muted ${
                      dark ? "hover:text-sky-400" : "hover:text-sky-600"
                    }`
              }`}
            >
              <Snowflake className="w-3 h-3" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          {!f.isReadOnly && (
            <button
              type="button"
              onClick={handleStepDown}
              aria-label={`Giảm ${f.name}`}
              className="btn-tonal w-6 h-6 rounded-md flex items-center justify-center cursor-pointer"
            >
              <Minus className="w-2.5 h-2.5" />
            </button>
          )}
          <input
            type="text"
            inputMode="numeric"
            disabled={f.isReadOnly}
            value={displayVal}
            title={f.isReadOnly ? "Trường này bị FM27 khóa (chỉ đọc)" : undefined}
            onFocus={() => handleNumericInputFocus(f)}
            onChange={(e) => handleNumericInputChange(f, e.target.value)}
            onKeyDown={handleNumericInputKeyDown}
            onBlur={() => handleNumericInputBlur(f, val, minVal, maxVal)}
            className={`surface-well w-[58px] h-6 px-1 text-center text-[12px] font-bold tabular-nums rounded-md outline-none disabled:opacity-55 disabled:cursor-not-allowed ${
              f.isReadOnly
                ? "ink-muted"
                : numTone(Math.max(minVal, displayNum), minVal, maxVal, dark)
            }`}
          />
          {!f.isReadOnly && (
            <button
              type="button"
              onClick={handleStepUp}
              aria-label={`Tăng ${f.name}`}
              className="btn-tonal w-6 h-6 rounded-md flex items-center justify-center cursor-pointer"
            >
              <Plus className="w-2.5 h-2.5" />
            </button>
          )}
          {!f.isReadOnly && (
            <button
              type="button"
              onClick={() => commitFieldChange(f, String(maxVal))}
              title={`Đặt tối đa ${maxVal.toLocaleString("en-US")}`}
              className="btn-tonal h-6 px-1.5 rounded-md text-[10px] font-semibold cursor-pointer ml-0.5"
            >
              Max
            </button>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2">
        <div
          onPointerDown={(e) => {
            if (f.isReadOnly) return;
            try {
              e.currentTarget.setPointerCapture(e.pointerId);
            } catch {
              // Ignore synthetic pointer events
            }
            const next = computeRepScrub(e);
            scrubPreviewRef.current = { fieldId: f.id, value: next };
            setScrubPreview({ fieldId: f.id, value: next });
          }}
          onPointerMove={(e) => {
            if (f.isReadOnly || scrubPreviewRef.current?.fieldId !== f.id) return;
            if ((e.buttons & 1) === 0) return;
            const next = computeRepScrub(e);
            if (next !== scrubPreviewRef.current.value) {
              scrubPreviewRef.current = { fieldId: f.id, value: next };
              setScrubPreview({ fieldId: f.id, value: next });
            }
          }}
          onPointerUp={(e) => {
            if (f.isReadOnly || scrubPreviewRef.current?.fieldId !== f.id) return;
            const finalVal = computeRepScrub(e);
            scrubPreviewRef.current = null;
            setScrubPreview(null);
            if (String(finalVal) !== val) commitFieldChange(f, String(finalVal));
          }}
          onPointerCancel={() => {
            if (scrubPreviewRef.current?.fieldId === f.id) {
              scrubPreviewRef.current = null;
              setScrubPreview(null);
            }
          }}
          title={
            f.isReadOnly
              ? "Trường này bị FM27 khóa (chỉ đọc)"
              : `Kéo trực tiếp (${minVal.toLocaleString("en-US")}–${maxVal.toLocaleString(
                  "en-US"
                )})`
          }
          className={`flex-1 py-1 touch-none ${
            f.isReadOnly ? "cursor-not-allowed opacity-45" : "cursor-ew-resize"
          }`}
        >
          <div className="h-1.5 rounded-full overflow-hidden surface-well">
            <div
              className={`h-full rounded-full ${
                isScrubbing ? "" : "transition-all duration-100"
              }`}
              style={{
                width: `${pct}%`,
                backgroundColor: f.isReadOnly
                  ? "var(--ink-muted)"
                  : barTone(Math.max(minVal, displayNum), minVal, maxVal),
              }}
            />
          </div>
        </div>

        <span className="text-[10px] ink-muted tabular-nums shrink-0">
          {minVal.toLocaleString("en-US")}–{maxVal.toLocaleString("en-US")}
        </span>
      </div>
    </div>
  );
}

// =========================================================================
// Compact Attribute Scrub Row (3-Column Inspector — Pure Tonal Depth)
// =========================================================================
export function renderCompactAttrRow(
  ctx: EntityFieldRenderContext,
  f: FieldItem,
  invertedTone = false,
  roleTier: AttrHighlightTier | null = null
) {
  const {
    dark,
    currencySymbol,
    drafts,
    activeRoleProfile,
    scrubPreview,
    setScrubPreview,
    scrubPreviewRef,
    getValue,
    getVaultRecord,
    getFreezeRule,
    hasFreezeValueConflict,
    commitFieldChange,
    handleNumericInputFocus,
    handleNumericInputChange,
    handleNumericInputKeyDown,
    handleNumericInputBlur,
    onRestoreField,
    onToggleFreezeField,
    onUpdateFreezeTarget,
  } = ctx;

  const val = getValue(f);
  const isDirty = drafts[f.id] !== undefined && drafts[f.id] !== f.value;
  const vaultRec = getVaultRecord(f);
  const freezeRule = getFreezeRule(f);
  const isFreezeActive = Boolean(freezeRule && freezeRule.enabled);
  const isFreezePaused = Boolean(freezeRule && !freezeRule.enabled);
  const freezeConflict = hasFreezeValueConflict(f, val, freezeRule);
  const minVal = f.min ?? (f.semanticType === "attr20" ? 1 : 0);
  const maxVal = f.max ?? 20;
  const step = Math.max(1, f.step ?? 1);
  const parsed = parseInt(val || "0", 10);
  const safeNum = Number.isNaN(parsed) ? minVal : parsed;
  const isScrubbing = scrubPreview?.fieldId === f.id;
  const displayNum = isScrubbing ? scrubPreview.value : safeNum;
  const displayVal = isScrubbing ? String(scrubPreview.value) : val;
  const span = Math.max(1, maxVal - minVal);
  const pct = Math.max(0, Math.min(100, ((displayNum - minVal) / span) * 100));

  const computeScrubValue = (e: React.PointerEvent<HTMLDivElement>): number => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return safeNum;
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const raw = minVal + ratio * (maxVal - minVal);
    const snapped = minVal + Math.round((raw - minVal) / step) * step;
    return Math.max(minVal, Math.min(maxVal, snapped));
  };

  const roleToneClass =
    roleTier === "key"
      ? "attr-role-key"
      : roleTier === "preferable"
      ? "attr-role-pref"
      : "";
  const roleHintText =
    roleTier && activeRoleProfile
      ? roleTier === "key"
        ? `Chỉ số CHÍNH cho vai trò ${activeRoleProfile.code} · ${activeRoleProfile.nameVi}`
        : `Chỉ số PHỤ (khuyên dùng) cho vai trò ${activeRoleProfile.code} · ${activeRoleProfile.nameVi}`
      : "";

  return (
    <div
      key={f.id}
      title={
        f.isReadOnly
          ? "Trường này bị FM27 khóa (chỉ đọc)"
          : roleHintText || undefined
      }
      className={`group row-zebra row-interactive rounded-lg flex items-center gap-2 px-1.5 py-1 min-h-[26px] transition-colors ${roleToneClass} ${
        isDirty ? "field-dirty" : vaultRec ? "field-vault-modified" : ""
      } ${f.isReadOnly ? "opacity-70" : ""}`}
    >
      {/* Name + Role Tier Dot + Vault Original + Freeze Conflict / Subtle Hover Freeze */}
      <div className="flex items-center gap-1 w-[108px] xl:w-[134px] shrink-0 min-w-0">
        {roleTier && (
          <span
            title={roleHintText}
            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
              roleTier === "key"
                ? dark
                  ? "bg-emerald-400"
                  : "bg-emerald-500"
                : dark
                ? "bg-sky-400"
                : "bg-sky-500"
            }`}
          />
        )}
        <span
          className={`text-[12px] truncate ${
            roleTier === "key" ? "font-semibold" : "font-medium"
          } ${
            f.isReadOnly
              ? "ink-secondary"
              : roleTier === "key"
              ? dark
                ? "text-emerald-200"
                : "text-emerald-900"
              : roleTier === "preferable"
              ? dark
                ? "text-sky-200"
                : "text-sky-900"
              : "ink-primary"
          }`}
          title={
            f.isReadOnly
              ? `${f.name} — Trường này bị FM27 khóa (chỉ đọc)`
              : `${f.name}${roleHintText ? ` — ${roleHintText}` : ""}${
                  f.path ? ` (${cleanPathLabel(f.path)})` : ""
                }`
          }
        >
          {f.name}
        </span>
        {f.isReadOnly && (
          <span
            title="Trường này bị FM27 khóa (chỉ đọc)"
            className="inline-flex items-center shrink-0 ink-muted"
          >
            <Lock className="w-2.5 h-2.5" />
          </span>
        )}
        {vaultRec && (
          <button
            type="button"
            onClick={() => void onRestoreField(vaultRec)}
            title={`Khôi phục giá trị gốc (${
              vaultRec.originalDisplay ||
              formatFieldDisplay(f, vaultRec.originalValue, currencySymbol)
            })`}
            className="shrink-0 inline-flex items-center px-1 py-0.5 rounded-full bg-accent-soft text-accent text-[9px] font-semibold leading-none cursor-pointer hover:brightness-110 transition"
          >
            {vaultRec.originalValue}
          </button>
        )}
        {freezeRule && freezeConflict && (
          <button
            type="button"
            onClick={() => {
              if (onUpdateFreezeTarget) {
                onUpdateFreezeTarget(
                  freezeRule.id,
                  val,
                  formatFieldDisplay(f, val, currencySymbol)
                );
              }
            }}
            title={
              onUpdateFreezeTarget
                ? `Đang khóa ở ${
                    freezeRule.displayValue || freezeRule.targetValue
                  }, khác giá trị hiện tại (${val}) — bấm để đồng bộ mục tiêu khóa`
                : `Đang khóa ở ${
                    freezeRule.displayValue || freezeRule.targetValue
                  } — lưu thay đổi sẽ đồng bộ mục tiêu khóa`
            }
            className={`shrink-0 px-1 py-0.5 rounded-full text-[9px] font-bold leading-none tabular-nums transition max-w-[64px] truncate ${
              dark
                ? "bg-amber-500/18 text-amber-300 hover:bg-amber-500/28"
                : "bg-amber-500/18 text-amber-800 hover:bg-amber-500/28"
            } ${onUpdateFreezeTarget ? "cursor-pointer" : "cursor-default"}`}
          >
            Khóa {freezeRule.displayValue || freezeRule.targetValue}
          </button>
        )}
        {!f.isReadOnly && (
          <button
            type="button"
            onClick={() => onToggleFreezeField(f, val)}
            title={
              isFreezeActive
                ? `Đang đóng băng ở ${
                    freezeRule!.displayValue || freezeRule!.targetValue
                  } (bấm để bỏ)`
                : isFreezePaused
                ? "Đóng băng đang tạm dừng — bấm để bật lại"
                : "Đóng băng chỉ số này (Auto-Freeze)"
            }
            className={`shrink-0 w-4 h-4 rounded-full items-center justify-center transition cursor-pointer ${
              isFreezeActive
                ? dark
                  ? "flex text-sky-400 bg-sky-400/15"
                  : "flex text-sky-600 bg-sky-500/15"
                : isFreezePaused
                ? `flex ${
                    dark
                      ? "bg-white/[0.06] hover:text-sky-400"
                      : "bg-slate-900/[0.07] hover:text-sky-600"
                  } ink-muted opacity-70 hover:opacity-100`
                : `hidden group-hover:flex ink-muted ${
                    dark ? "hover:text-sky-400" : "hover:text-sky-600"
                  }`
            }`}
          >
            <Snowflake className="w-2.5 h-2.5" />
          </button>
        )}
      </div>

      {/* Interactive Click-or-Drag Slim Scrub Bar */}
      <div
        onPointerDown={(e) => {
          if (f.isReadOnly) return;
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {
            // Ignore synthetic pointer events
          }
          const next = computeScrubValue(e);
          scrubPreviewRef.current = { fieldId: f.id, value: next };
          setScrubPreview({ fieldId: f.id, value: next });
        }}
        onPointerMove={(e) => {
          if (f.isReadOnly || scrubPreviewRef.current?.fieldId !== f.id) return;
          if ((e.buttons & 1) === 0) return;
          const next = computeScrubValue(e);
          if (next !== scrubPreviewRef.current.value) {
            scrubPreviewRef.current = { fieldId: f.id, value: next };
            setScrubPreview({ fieldId: f.id, value: next });
          }
        }}
        onPointerUp={(e) => {
          if (f.isReadOnly || scrubPreviewRef.current?.fieldId !== f.id) return;
          const finalVal = computeScrubValue(e);
          scrubPreviewRef.current = null;
          setScrubPreview(null);
          if (String(finalVal) !== val) commitFieldChange(f, String(finalVal));
        }}
        onPointerCancel={() => {
          if (scrubPreviewRef.current?.fieldId === f.id) {
            scrubPreviewRef.current = null;
            setScrubPreview(null);
          }
        }}
        title={
          f.isReadOnly
            ? "Trường này bị FM27 khóa (chỉ đọc)"
            : invertedTone
            ? `Bấm hoặc kéo trực tiếp (${minVal}–${maxVal} · càng thấp càng tốt)`
            : `Bấm hoặc kéo trực tiếp (${minVal}–${maxVal})`
        }
        className={`flex-1 min-w-[36px] py-1.5 touch-none ${
          f.isReadOnly ? "cursor-not-allowed opacity-40" : "cursor-ew-resize"
        }`}
      >
        <div className="h-1.5 rounded-full overflow-hidden surface-well">
          <div
            className={`h-full rounded-full ${
              isScrubbing ? "" : "transition-all duration-100"
            }`}
            style={{
              width: `${pct}%`,
              backgroundColor: f.isReadOnly
                ? "var(--ink-muted)"
                : invertedTone
                ? invertedBarTone(displayNum)
                : barTone(displayNum, minVal, maxVal),
            }}
          />
        </div>
      </div>

      {/* Tactile Hover Steppers + Crisp Right-Aligned Value Input */}
      <div className="flex items-center gap-0.5 shrink-0">
        {!f.isReadOnly && (
          <button
            type="button"
            onClick={() =>
              commitFieldChange(f, String(Math.max(minVal, safeNum - step)))
            }
            aria-label={`Giảm ${f.name}`}
            className="btn-ghost w-4 h-4 rounded-[5px] flex items-center justify-center opacity-0 group-hover:opacity-100 focus:opacity-100 transition cursor-pointer"
          >
            <Minus className="w-2.5 h-2.5" />
          </button>
        )}
        <input
          type="text"
          inputMode="numeric"
          disabled={f.isReadOnly}
          value={displayVal}
          title={f.isReadOnly ? "Trường này bị FM27 khóa (chỉ đọc)" : undefined}
          onFocus={() => handleNumericInputFocus(f)}
          onChange={(e) => handleNumericInputChange(f, e.target.value)}
          onKeyDown={handleNumericInputKeyDown}
          onBlur={() => handleNumericInputBlur(f, val, minVal, maxVal)}
          className={`w-7 h-5 text-right pr-0.5 focus:text-center focus:pr-0 text-[12px] font-bold tabular-nums rounded-[5px] bg-transparent outline-none focus:bg-[var(--bg-well)] transition ${
            f.isReadOnly
              ? "ink-muted"
              : invertedTone
              ? invertedNumTone(displayNum, dark)
              : numTone(displayNum, minVal, maxVal, dark)
          } disabled:opacity-65 disabled:cursor-not-allowed`}
        />
        {!f.isReadOnly && (
          <button
            type="button"
            onClick={() =>
              commitFieldChange(f, String(Math.min(maxVal, safeNum + step)))
            }
            aria-label={`Tăng ${f.name}`}
            className="btn-ghost w-4 h-4 rounded-[5px] flex items-center justify-center opacity-0 group-hover:opacity-100 focus:opacity-100 transition cursor-pointer"
          >
            <Plus className="w-2.5 h-2.5" />
          </button>
        )}
      </div>
    </div>
  );
}
