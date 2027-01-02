import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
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
  readOnlyMode: boolean;
  kitColorsLockedByLicense?: boolean;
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
  onSetFreezeFields?: (
    items: { field: FieldItem; value: string }[],
    freeze: boolean
  ) => void | Promise<void>;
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
// Shared Freeze Conflict Popover Badge (Explicit Restore vs Update Target)
// =========================================================================
const FreezeConflictBadge: React.FC<{
  ctx: EntityFieldRenderContext;
  f: FieldItem;
  val: string;
  freezeRule: FreezeRule;
  liveDrifted: boolean;
  variant: "full" | "card" | "compact";
}> = ({ ctx, f, val, freezeRule, liveDrifted, variant }) => {
  const { dark, currencySymbol, commitFieldChange, onUpdateFreezeTarget } = ctx;
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const popRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (
        popRef.current?.contains(target) ||
        btnRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    const onScroll = () => setOpen(false);
    window.addEventListener("mousedown", onDown, true);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      window.removeEventListener("mousedown", onDown, true);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [open]);

  const targetDisplay = freezeRule.displayValue || freezeRule.targetValue;
  const liveDisplay = formatFieldDisplay(f, f.value, currencySymbol);
  const currentDisplay = formatFieldDisplay(f, val, currencySymbol);
  const canUpdateTarget = Boolean(onUpdateFreezeTarget);

  const openPopover = () => {
    const rect = btnRef.current?.getBoundingClientRect();
    if (!rect) return;
    const popW = 224;
    const popH = liveDrifted ? 114 : 84;
    const left = Math.max(
      10,
      Math.min(window.innerWidth - popW - 10, rect.right - popW)
    );
    const top =
      rect.bottom + popH + 8 <= window.innerHeight
        ? rect.bottom + 6
        : Math.max(10, rect.top - popH - 6);
    setPos({ top, left });
    setOpen(true);
  };

  const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (e.shiftKey && onUpdateFreezeTarget) {
      onUpdateFreezeTarget(freezeRule.id, val, currentDisplay);
      setOpen(false);
      return;
    }
    if (!liveDrifted && !canUpdateTarget) return;
    if (open) {
      setOpen(false);
    } else {
      openPopover();
    }
  };

  const accent =
    typeof document !== "undefined"
      ? document.querySelector("[data-accent]")?.getAttribute("data-accent") ??
        "emerald"
      : "emerald";

  const label =
    variant === "full"
      ? liveDrifted
        ? `Tụt → ${targetDisplay}`
        : `Khóa ${targetDisplay}`
      : variant === "card"
      ? liveDrifted
        ? `❄${freezeRule.targetValue}`
        : `Khóa ${freezeRule.targetValue}`
      : `❄${freezeRule.targetValue}`;

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        onClick={handleClick}
        aria-expanded={open}
        title={
          liveDrifted
            ? `FM27 đang là ${liveDisplay} (dưới mức khóa ${targetDisplay}) — Bấm để chọn Kéo về ${targetDisplay} hoặc Đổi mốc khóa`
            : `Đang khóa ở ${targetDisplay} (nháp: ${currentDisplay}) — Bấm để đồng bộ mốc khóa ngay`
        }
        className={`shrink-0 inline-flex items-center gap-0.5 rounded-full font-bold tabular-nums leading-none transition ${
          variant === "full"
            ? "px-2 py-0.5 text-[10px] max-w-[130px]"
            : variant === "card"
            ? "px-1.5 py-0.5 text-[9.5px] max-w-[78px]"
            : "px-1 py-0.5 text-[9px]"
        } ${
          dark
            ? "bg-amber-500/20 text-amber-300 hover:bg-amber-500/32"
            : "bg-amber-500/20 text-amber-800 hover:bg-amber-500/32"
        } ${
          liveDrifted || canUpdateTarget ? "cursor-pointer" : "cursor-default"
        }`}
      >
        {variant === "full" && (
          <AlertTriangle className="w-2.5 h-2.5 shrink-0" />
        )}
        <span className="truncate">{label}</span>
      </button>

      {open &&
        pos &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={popRef}
            data-theme={dark ? "dark" : "light"}
            data-accent={accent}
            style={{ top: pos.top, left: pos.left, width: 224 }}
            className="fixed z-[9990] surface-card rounded-xl p-2 shadow-2xl space-y-1.5"
          >
            <div className="px-1 text-[10.5px] leading-snug ink-secondary">
              <div className="font-bold ink-primary truncate">{f.name}</div>
              <div>
                Mốc khóa:{" "}
                <span className="font-bold text-amber-400 tabular-nums">
                  {targetDisplay}
                </span>{" "}
                · {liveDrifted ? "FM27" : "Nháp"}:{" "}
                <span className="font-bold ink-primary tabular-nums">
                  {liveDrifted ? liveDisplay : currentDisplay}
                </span>
              </div>
            </div>
            <div className="flex flex-col gap-1">
              {liveDrifted && (
                <button
                  type="button"
                  onClick={() => {
                    commitFieldChange(f, freezeRule.targetValue);
                    setOpen(false);
                  }}
                  className="btn-primary h-7 px-2.5 rounded-lg text-[11px] font-bold flex items-center justify-between cursor-pointer"
                >
                  <span>Kéo lại về mức khóa</span>
                  <span className="tabular-nums">{targetDisplay}</span>
                </button>
              )}
              {canUpdateTarget && onUpdateFreezeTarget && (
                <button
                  type="button"
                  onClick={() => {
                    onUpdateFreezeTarget(freezeRule.id, val, currentDisplay);
                    setOpen(false);
                  }}
                  className="btn-tonal h-7 px-2.5 rounded-lg text-[11px] font-semibold flex items-center justify-between cursor-pointer"
                >
                  <span>
                    {liveDrifted
                      ? "Đổi mốc khóa theo FM27"
                      : "Đổi mốc khóa ngay"}
                  </span>
                  <span className="tabular-nums">
                    {liveDrifted ? liveDisplay : currentDisplay}
                  </span>
                </button>
              )}
            </div>
          </div>,
          document.body
        )}
    </>
  );
};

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
  const isFieldDirty =
    ctx.drafts[f.id] !== undefined && ctx.drafts[f.id] !== f.value;
  const liveDrifted = Boolean(
    !isFieldDirty &&
      !f.isReadOnly &&
      freezeRule &&
      hasFreezeValueConflict(f, f.value, freezeRule)
  );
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
        <FreezeConflictBadge
          ctx={ctx}
          f={f}
          val={val}
          freezeRule={freezeRule}
          liveDrifted={liveDrifted}
          variant="full"
        />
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
            <FreezeConflictBadge
              ctx={ctx}
              f={f}
              val={val}
              freezeRule={freezeRule}
              liveDrifted={Boolean(
                !isDirty &&
                  !f.isReadOnly &&
                  hasFreezeValueConflict(f, f.value, freezeRule)
              )}
              variant="card"
            />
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
    drafts,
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
            <FreezeConflictBadge
              ctx={ctx}
              f={f}
              val={val}
              freezeRule={freezeRule}
              liveDrifted={Boolean(
                !isDirty &&
                  !f.isReadOnly &&
                  hasFreezeValueConflict(f, f.value, freezeRule)
              )}
              variant="card"
            />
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
      className={`group row-zebra row-interactive rounded-lg flex items-center gap-1.5 px-1.5 py-1 min-h-[26px] transition-colors ${roleToneClass} ${
        isDirty ? "field-dirty" : vaultRec ? "field-vault-modified" : ""
      } ${f.isReadOnly ? "opacity-70" : ""}`}
    >
      {/* Clean Name + Role Dot Cluster (Badges moved out so names never jump/truncate on hover) */}
      <div className="flex items-center gap-1 flex-[1_1_116px] min-w-[92px] max-w-[156px]">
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
      </div>

      {/* Interactive Click-or-Drag Slim Scrub Bar + Floating Hover Steppers (reclaims 36px/row) */}
      <div className="relative flex-1 min-w-[44px] flex items-center">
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
          className={`w-full py-1.5 touch-none ${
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
        {!f.isReadOnly && (
          <div
            onPointerDown={(e) => e.stopPropagation()}
            className="absolute right-0 top-1/2 -translate-y-1/2 flex items-center gap-0.5 rounded-md px-0.5 surface-elevated shadow-sm opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto focus-within:opacity-100 focus-within:pointer-events-auto transition-opacity"
          >
            <button
              type="button"
              onClick={() =>
                commitFieldChange(f, String(Math.max(minVal, safeNum - step)))
              }
              aria-label={`Giảm ${f.name}`}
              className="btn-ghost w-4 h-4 rounded-[4px] flex items-center justify-center cursor-pointer"
            >
              <Minus className="w-2.5 h-2.5" />
            </button>
            <button
              type="button"
              onClick={() =>
                commitFieldChange(f, String(Math.min(maxVal, safeNum + step)))
              }
              aria-label={`Tăng ${f.name}`}
              className="btn-ghost w-4 h-4 rounded-[4px] flex items-center justify-center cursor-pointer"
            >
              <Plus className="w-2.5 h-2.5" />
            </button>
          </div>
        )}
      </div>

      {/* Compact Right Status + Value Cluster (Fixed snowflake slot eliminates hover layout shift) */}
      <div className="flex items-center gap-1 shrink-0">
        {vaultRec && (
          <button
            type="button"
            onClick={() => void onRestoreField(vaultRec)}
            title={`Khôi phục giá trị gốc (${
              vaultRec.originalDisplay ||
              formatFieldDisplay(f, vaultRec.originalValue, currencySymbol)
            })`}
            className="shrink-0 inline-flex items-center px-1 py-0.5 rounded-full bg-accent-soft text-accent text-[9px] font-semibold leading-none cursor-pointer hover:brightness-110 transition tabular-nums"
          >
            {vaultRec.originalValue}
          </button>
        )}
        {freezeRule && freezeConflict && (
          <FreezeConflictBadge
            ctx={ctx}
            f={f}
            val={val}
            freezeRule={freezeRule}
            liveDrifted={Boolean(
              !isDirty &&
                !f.isReadOnly &&
                hasFreezeValueConflict(f, f.value, freezeRule)
            )}
            variant="compact"
          />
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
            className={`shrink-0 w-4 h-4 rounded-full flex items-center justify-center transition cursor-pointer ${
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
                : `opacity-0 group-hover:opacity-100 focus:opacity-100 ink-muted ${
                    dark ? "hover:text-sky-400" : "hover:text-sky-600"
                  }`
            }`}
          >
            <Snowflake className="w-2.5 h-2.5" />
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
      </div>
    </div>
  );
}
