import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Lock,
  Palette,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Shirt,
  Unlock,
} from "lucide-react";
import type { FieldItem } from "../../types";
import {
  FM27_SHIRT_STYLE_COUNT,
  groupClubKitFields,
  isKitStyleField,
  parseKitStyleNumber,
  resolveKitPreviewColors,
  type ClubKitPartGroup,
  type ClubKitSetGroup,
  type LicensedKitsInspectState,
} from "../../utils/clubKits";
import { normalizeHexColor } from "../../utils/fieldMeta";
import { AppSelect } from "../ui/AppSelect";
import { parseRgba } from "./entityHelpers";
import type { EntityFieldRenderContext } from "./EntityAttrControls";
import { renderGeneralFieldCard } from "./EntityGeneralFieldRows";
import { Fm27KitPreviewStrip } from "./Fm27KitPreviewCanvas";

export interface LicensedKitsBannerProps {
  clubName: string;
  dark: boolean;
  connected: boolean;
  readOnlyMode: boolean;
  state: LicensedKitsInspectState;
  toggling: boolean;
  toggleError: string | null;
  onRefresh: () => void;
  onToggleLicensedKits: (enableLicensed: boolean) => void;
  compact?: boolean;
}

export const LicensedKitsBanner: React.FC<LicensedKitsBannerProps> = ({
  clubName,
  dark,
  connected,
  readOnlyMode,
  state,
  toggling,
  toggleError,
  onRefresh,
  onToggleLicensedKits,
  compact = false,
}) => {
  if (!connected) {
    return (
      <div className="surface-card rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <Lock className="w-4 h-4 ink-muted shrink-0" />
          <div className="min-w-0">
            <div className="text-[12px] font-bold ink-primary">
              Đang ngoại tuyến
            </div>
            <p className="text-[11px] ink-muted">
              Kết nối FM27 đang chạy để kiểm tra trạng thái áo bản quyền và đổi màu áo.
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (readOnlyMode) {
    return (
      <div className="surface-card rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <Lock className="w-4 h-4 text-amber-400 shrink-0" />
          <div className="min-w-0">
            <div className="text-[12px] font-bold ink-primary">
              Chế độ Chỉ Đọc đang bật
            </div>
            <p className="text-[11px] ink-muted">
              Tắt chế độ Chỉ Đọc để chỉnh màu áo hoặc chuyển chế độ áo đấu bản quyền.
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (state.status === "loading" || state.status === "idle") {
    return (
      <div className="surface-card rounded-xl px-3.5 py-2.5 flex items-center gap-2">
        <Loader2 className="w-3.5 h-3.5 animate-spin text-accent shrink-0" />
        <span className="text-[11.5px] ink-secondary">
          Đang kiểm tra tùy chọn áo đấu bản quyền của {clubName} trong FM27...
        </span>
      </div>
    );
  }

  if (state.status === "unavailable") {
    return (
      <div className="surface-card rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <ShieldAlert className="w-4 h-4 ink-muted shrink-0" />
          <div className="min-w-0">
            <div className="text-[12px] font-semibold ink-primary">
              Chưa đọc được trạng thái áo đấu bản quyền
            </div>
            <p className="text-[11px] ink-muted">
              {toggleError || state.message}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          className="btn-tonal h-7 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
        >
          <RefreshCw className="w-3 h-3" />
          <span>Kiểm tra lại</span>
        </button>
      </div>
    );
  }

  if (state.status === "licensed") {
    const amberCard = dark
      ? "bg-amber-500/10 border border-amber-400/25"
      : "bg-amber-500/8 border border-amber-500/30";
    const amberBadge = dark
      ? "bg-amber-500/20 text-amber-200"
      : "bg-amber-500/15 text-amber-800";

    return (
      <div
        className={`rounded-xl ${amberCard} ${
          compact ? "px-3 py-2" : "px-3.5 py-2.5"
        } flex flex-wrap items-center justify-between gap-2.5`}
      >
        <div className="flex items-start gap-2.5 min-w-0 flex-1">
          <span
            className={`inline-flex items-center justify-center w-7 h-7 rounded-lg shrink-0 mt-0.5 ${amberBadge}`}
          >
            <Lock className="w-3.5 h-3.5" />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[12px] font-bold ink-primary">
                Đang dùng áo đấu bản quyền
              </span>
              <span
                className={`px-1.5 py-0.5 rounded-md text-[10px] font-semibold ${amberBadge}`}
              >
                Khóa ghi màu
              </span>
            </div>
            <p className="text-[11px] ink-secondary mt-0.5 leading-snug">
              FM27 giữ mẫu áo chính thức và từ chối đổi màu khi tùy chọn này đang bật. Bấm{" "}
              <strong className="ink-primary">Dùng màu tùy chỉnh</strong> để mở khóa chỉnh màu ngay tại đây và áp dụng vào trận 3D.
            </p>
            {(toggleError || (state.disabled && state.hint)) && (
              <p className="text-[11px] text-rose-400 mt-1">
                {toggleError || state.hint}
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            disabled={toggling || !state.canToggle}
            onClick={() => onToggleLicensedKits(false)}
            title={
              state.disabled
                ? state.hint || "FM27 đang khóa thao tác này"
                : `Tắt áo đấu bản quyền cho ${clubName} để tự do đổi màu áo`
            }
            className="btn-primary h-8 px-3 rounded-lg text-[11.5px] font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {toggling ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Unlock className="w-3.5 h-3.5" />
            )}
            <span>{toggling ? "Đang mở khóa..." : "Dùng màu tùy chỉnh"}</span>
          </button>
          <button
            type="button"
            disabled={toggling}
            onClick={onRefresh}
            title="Kiểm tra lại trạng thái áo bản quyền từ FM27"
            className="btn-tonal w-8 h-8 rounded-lg inline-flex items-center justify-center cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    );
  }

  const emeraldCard = dark
    ? "bg-emerald-500/8 border border-emerald-400/20"
    : "bg-emerald-500/7 border border-emerald-600/20";
  const emeraldBadge = dark
    ? "bg-emerald-500/20 text-emerald-300"
    : "bg-emerald-500/15 text-emerald-800";

  return (
    <div
      className={`rounded-xl ${emeraldCard} ${
        compact ? "px-3 py-2" : "px-3.5 py-2"
      } flex flex-wrap items-center justify-between gap-2.5`}
    >
      <div className="flex items-center gap-2.5 min-w-0 flex-1">
        <span
          className={`inline-flex items-center justify-center w-6.5 h-6.5 rounded-lg shrink-0 ${emeraldBadge}`}
        >
          <CheckCircle2 className="w-3.5 h-3.5" />
        </span>
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[12px] font-bold ink-primary">
              Đang dùng màu tùy chỉnh
            </span>
            <span
              className={`px-1.5 py-0.5 rounded-md text-[10px] font-semibold ${emeraldBadge}`}
            >
              Sẵn sàng chỉnh
            </span>
          </div>
          {!compact && (
            <p className="text-[11px] ink-muted leading-snug">
              Màu và kiểu áo bạn chỉnh sẽ ghi thẳng vào FM27 và hiển thị trong trận 3D. Có thể bật lại mẫu chính thức bất kỳ lúc nào.
            </p>
          )}
          {toggleError && (
            <p className="text-[11px] text-rose-400 mt-0.5">{toggleError}</p>
          )}
        </div>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        {state.canToggle && (
          <button
            type="button"
            disabled={toggling}
            onClick={() => onToggleLicensedKits(true)}
            title={`Bật lại áo đấu bản quyền chính thức cho ${clubName}`}
            className="btn-tonal h-7 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            {toggling ? (
              <Loader2 className="w-3 h-3 animate-spin" />
            ) : (
              <RotateCcw className="w-3 h-3" />
            )}
            <span>{toggling ? "Đang bật lại..." : "Bật lại áo bản quyền"}</span>
          </button>
        )}
        <button
          type="button"
          disabled={toggling}
          onClick={onRefresh}
          title="Kiểm tra lại trạng thái từ FM27"
          className="btn-tonal w-7 h-7 rounded-lg inline-flex items-center justify-center cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className="w-3 h-3" />
        </button>
      </div>
    </div>
  );
};

interface KitStyleSelectorRowProps {
  ctx: EntityFieldRenderContext;
  field: FieldItem;
  maxStyle: number;
}

const KitStyleSelectorRow: React.FC<KitStyleSelectorRowProps> = ({
  ctx,
  field,
  maxStyle,
}) => {
  const {
    connected,
    readOnlyMode,
    kitColorsLockedByLicense,
    drafts,
    fieldMetaCache,
    loadingMetaKey,
    hasLoadFieldMeta,
    loadFieldMetaForField,
    getValue,
    commitFieldChange,
  } = ctx;

  const sk = field.stableKey;
  const isDraft = field.id in drafts;
  const rawVal = getValue(field);
  const meta = fieldMetaCache.get(sk);
  const rawOptions = meta?.options ?? [];
  // FM27's FieldTypeKitStyle includes a placeholder { value: "0", label: "0" } at index 0.
  // Filter it out when real named styles exist so counts match FM27's In-Game Editor (e.g. 25/56, 4/10, 7/15).
  const options = useMemo(() => {
    const filtered = rawOptions.filter(
      (o) => !(String(o.value).trim() === "0" && String(o.label).trim() === "0")
    );
    return filtered.length > 0 ? filtered : rawOptions;
  }, [rawOptions]);
  const isLoadingMeta = loadingMetaKey === sk;

  const lockedByLicense = Boolean(kitColorsLockedByLicense);
  const canEdit =
    !field.isReadOnly && connected && !readOnlyMode && !lockedByLicense;

  const parsedNum = parseKitStyleNumber(rawVal, 1, maxStyle) ?? 1;
  const currentOptIdx = options.findIndex(
    (o) => String(o.value) === String(rawVal)
  );
  const totalCount = options.length > 0 ? options.length : maxStyle;
  const displayIndex = currentOptIdx >= 0 ? currentOptIdx + 1 : parsedNum;
  const displayName =
    (currentOptIdx >= 0 ? options[currentOptIdx]?.label : "") ||
    (field.displayValue && field.displayValue !== rawVal
      ? field.displayValue
      : `Phong cách #${parsedNum}`);

  const selectOptions = useMemo(
    () =>
      options.map((opt, idx) => ({
        value: String(opt.value),
        label: opt.label,
        hint: `${idx + 1}/${options.length}`,
        searchText: `${opt.label} ${opt.value} ${idx + 1}`,
      })),
    [options]
  );

  const stepStyle = (delta: number) => {
    if (!canEdit) return;
    if (options.length > 0) {
      const baseIdx =
        currentOptIdx >= 0 ? currentOptIdx : Math.max(0, parsedNum - 1);
      const nextIdx = (baseIdx + delta + options.length) % options.length;
      const nextOpt = options[nextIdx];
      if (nextOpt) commitFieldChange(field, String(nextOpt.value));
      return;
    }
    const nextNum = ((parsedNum - 1 + delta + maxStyle) % maxStyle) + 1;
    commitFieldChange(field, String(nextNum));
  };

  const rowTone = isDraft
    ? "row-draft rounded-lg"
    : "surface-elevated row-interactive rounded-lg";

  return (
    <div
      className={`${rowTone} px-2.5 py-2 flex flex-wrap items-center justify-between gap-2 xl:col-span-2`}
    >
      <div className="flex items-center gap-2 min-w-0 flex-1">
        <Shirt className="w-3.5 h-3.5 text-accent shrink-0" />
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[12px] font-semibold ink-primary">
              {field.name || "Phong cách áo"}
            </span>
            <span className="px-1.5 py-0.5 rounded-md surface-well text-[10px] font-bold tabular-nums ink-secondary">
              {displayIndex}/{totalCount}
            </span>
            {lockedByLicense && (
              <span
                title="Đang bật áo bản quyền — bấm 'Dùng màu tùy chỉnh' phía trên để mở khóa"
                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-amber-500/12 text-amber-400 text-[9.5px] font-semibold leading-none"
              >
                <Lock className="w-2.5 h-2.5 shrink-0" />
                <span>Bản quyền</span>
              </span>
            )}
          </div>
          <div className="text-[11px] ink-muted truncate">{displayName}</div>
        </div>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        {canEdit ? (
          <>
            <button
              type="button"
              onClick={() => stepStyle(-1)}
              title="Kiểu trước"
              className="btn-tonal w-7 h-7 rounded-lg inline-flex items-center justify-center cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => stepStyle(1)}
              title="Kiểu tiếp theo"
              className="btn-tonal w-7 h-7 rounded-lg inline-flex items-center justify-center cursor-pointer"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>

            <AppSelect
              value={String(rawVal)}
              onChange={(nextVal) => commitFieldChange(field, nextVal)}
              options={selectOptions}
              placeholder={<span className="ink-primary">{displayName}</span>}
              loading={isLoadingMeta}
              size="sm"
              align="end"
              menuWidth={260}
              searchable={selectOptions.length > 8}
              searchPlaceholder="Tìm phong cách..."
              aria-label={`Chọn ${field.name || "Phong cách"}`}
              onOpen={() => {
                if (!meta && hasLoadFieldMeta) {
                  void loadFieldMetaForField(field);
                }
              }}
              emptyText="Chưa tải được danh sách phong cách"
              className="surface-well h-7 px-2.5 rounded-lg text-[11.5px] font-semibold ink-primary w-[210px] hover:bg-[var(--bg-row-hover)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            />
          </>
        ) : (
          <span className="px-2 py-0.5 rounded-md surface-well text-[11px] font-semibold ink-secondary truncate max-w-[190px]">
            {displayName}
          </span>
        )}
      </div>
    </div>
  );
};

export interface ClubKitsPanelProps {
  ctx: EntityFieldRenderContext;
  kitFields: FieldItem[];
  licensedKitsState: LicensedKitsInspectState;
  togglingLicensedKits: boolean;
  licensedKitsToggleError: string | null;
  onRefreshLicensedKits: () => void;
  onToggleLicensedKits: (enableLicensed: boolean) => void;
}

export const ClubKitsPanel: React.FC<ClubKitsPanelProps> = ({
  ctx,
  kitFields,
  licensedKitsState,
  togglingLicensedKits,
  licensedKitsToggleError,
  onRefreshLicensedKits,
  onToggleLicensedKits,
}) => {
  const {
    entity,
    dark,
    connected,
    readOnlyMode,
    drafts,
    colorPickerPreview,
    getValue,
  } = ctx;

  const kitSets = useMemo(() => groupClubKitFields(kitFields), [kitFields]);
  const [selectedSetKey, setSelectedSetKey] = useState<string>("__first__");
  const [previewStyleBySet, setPreviewStyleBySet] = useState<
    Record<string, number>
  >({});
  const partRefs = useRef<Record<string, HTMLElement | null>>({});

  useEffect(() => {
    setSelectedSetKey("__first__");
    setPreviewStyleBySet({});
  }, [entity.refKey]);

  const effectiveSetKey =
    selectedSetKey === "all"
      ? "all"
      : kitSets.some((s) => s.key === selectedSetKey)
      ? selectedSetKey
      : kitSets[0]?.key ?? "all";

  const resolveFieldHex = (field: FieldItem): string | null => {
    const sk = field.stableKey;
    if (colorPickerPreview?.fieldKey === sk) {
      return normalizeHexColor(colorPickerPreview.value);
    }
    const val = getValue(field);
    return (
      normalizeHexColor(val) ??
      parseRgba(val || field.displayValue || "")?.hex ??
      normalizeHexColor(field.displayValue) ??
      null
    );
  };

  const visibleSets: ClubKitSetGroup[] =
    effectiveSetKey === "all"
      ? kitSets
      : kitSets.filter((s) => s.key === effectiveSetKey);

  const swatchBorder = dark
    ? "1px solid rgba(255,255,255,0.24)"
    : "1px solid rgba(15,23,42,0.24)";

  const renderPartFields = (part: ClubKitPartGroup) => {
    const maxStyle =
      part.kind === "shorts"
        ? 10
        : part.kind === "socks"
        ? 15
        : FM27_SHIRT_STYLE_COUNT;
    return part.fields.map((item) => {
      if (isKitStyleField(item)) {
        return (
          <KitStyleSelectorRow
            key={item.id}
            ctx={ctx}
            field={item}
            maxStyle={maxStyle}
          />
        );
      }
      return renderGeneralFieldCard(ctx, item);
    });
  };

  return (
    <div className="space-y-2.5">
      <LicensedKitsBanner
        clubName={entity.name}
        dark={dark}
        connected={connected}
        readOnlyMode={readOnlyMode}
        state={licensedKitsState}
        toggling={togglingLicensedKits}
        toggleError={licensedKitsToggleError}
        onRefresh={onRefreshLicensedKits}
        onToggleLicensedKits={onToggleLicensedKits}
      />

      {kitSets.length > 1 && (
        <div
          className="surface-card rounded-xl p-1.5 flex flex-wrap items-center gap-1"
          role="tablist"
          aria-label="Chọn bộ đồ thi đấu"
        >
          {kitSets.map((set) => {
            const active = effectiveSetKey === set.key;
            const preview = resolveKitPreviewColors(
              set,
              resolveFieldHex,
              getValue
            );
            const setDraftCount = set.fields.filter(
              (f) => f.id in drafts
            ).length;
            return (
              <button
                key={set.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSelectedSetKey(set.key)}
                className={`h-7.5 px-2.5 rounded-lg text-[11.5px] font-semibold inline-flex items-center gap-1.5 transition cursor-pointer ${
                  active
                    ? "bg-accent-soft text-accent shadow-xs"
                    : "row-interactive ink-secondary"
                }`}
              >
                <span
                  className="inline-flex items-center rounded-[4px] overflow-hidden shrink-0"
                  style={{ border: swatchBorder }}
                  aria-hidden="true"
                >
                  <span
                    className="w-2.5 h-3.5 block"
                    style={{ backgroundColor: preview.shirtMain }}
                  />
                  <span
                    className="w-1.5 h-3.5 block"
                    style={{ backgroundColor: preview.shortsMain }}
                  />
                </span>
                <span>{set.shortLabel}</span>
                {setDraftCount > 0 && (
                  <span className="px-1 py-0.2 rounded-full text-[9.5px] font-bold bg-amber-500/20 text-amber-400 tabular-nums">
                    {setDraftCount}
                  </span>
                )}
              </button>
            );
          })}

          <button
            type="button"
            role="tab"
            aria-selected={effectiveSetKey === "all"}
            onClick={() => setSelectedSetKey("all")}
            className={`ml-auto h-7.5 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 transition cursor-pointer ${
              effectiveSetKey === "all"
                ? "bg-accent-soft text-accent"
                : "row-interactive ink-muted"
            }`}
          >
            <Palette className="w-3 h-3" />
            <span>Tất cả ({kitSets.length})</span>
          </button>
        </div>
      )}

      {visibleSets.map((set) => {
        const preview = resolveKitPreviewColors(set, resolveFieldHex, getValue);
        const shirtPart = set.parts.find((p) => p.kind === "shirt");
        const hasLiveShirtStyleField = Boolean(
          shirtPart?.fields.some(isKitStyleField)
        );
        const effectiveStyleId = hasLiveShirtStyleField
          ? preview.shirtStyleId
          : previewStyleBySet[set.key] ?? preview.shirtStyleId;

        const setDraftCount = set.fields.filter((f) => f.id in drafts).length;
        const lockedByLicense = Boolean(ctx.kitColorsLockedByLicense);
        const editableCount = lockedByLicense
          ? 0
          : set.fields.filter(
              (f) => !f.isReadOnly && connected && !readOnlyMode
            ).length;

        return (
          <div
            key={set.key}
            className="grid grid-cols-1 lg:grid-cols-[276px_minmax(0,1fr)] items-start gap-3"
          >
            {/* Sticky Live FM27 2D Kit Preview Dock — stays visible while scrolling parts */}
            <aside className="surface-card rounded-xl p-3 space-y-2.5 lg:sticky lg:top-2 self-start">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <Shirt className="w-3.5 h-3.5 text-accent shrink-0" />
                    <span className="text-[12.5px] font-bold ink-primary truncate">
                      {set.fullLabel}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                    <span className="px-1.5 py-0.5 rounded-md surface-elevated text-[10px] font-semibold ink-muted tabular-nums">
                      Phong cách {effectiveStyleId}/{FM27_SHIRT_STYLE_COUNT}
                    </span>
                    {setDraftCount > 0 && (
                      <span className="px-1.5 py-0.5 rounded-md bg-amber-500/18 text-amber-400 text-[10px] font-bold tabular-nums">
                        {setDraftCount} chờ lưu
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <Fm27KitPreviewStrip
                colors={preview}
                styleOverride={effectiveStyleId}
                dark={dark}
                layout="dock"
              />

              {/* Live HEX summary chips */}
              <div className="grid grid-cols-3 gap-1 text-[10px] ink-muted">
                <div
                  className="surface-elevated rounded-lg px-1.5 py-1 flex items-center gap-1 min-w-0"
                  title={`Màu nền áo: ${preview.shirtMain}`}
                >
                  <span
                    className="w-2.5 h-2.5 rounded-[3px] shrink-0"
                    style={{
                      backgroundColor: preview.shirtMain,
                      border: swatchBorder,
                    }}
                  />
                  <span className="font-mono-code truncate">{preview.shirtMain}</span>
                </div>
                <div
                  className="surface-elevated rounded-lg px-1.5 py-1 flex items-center gap-1 min-w-0"
                  title={`Màu nền quần: ${preview.shortsMain}`}
                >
                  <span
                    className="w-2.5 h-2.5 rounded-[3px] shrink-0"
                    style={{
                      backgroundColor: preview.shortsMain,
                      border: swatchBorder,
                    }}
                  />
                  <span className="font-mono-code truncate">{preview.shortsMain}</span>
                </div>
                <div
                  className="surface-elevated rounded-lg px-1.5 py-1 flex items-center gap-1 min-w-0"
                  title={`Màu nền tất: ${preview.socksMain}`}
                >
                  <span
                    className="w-2.5 h-2.5 rounded-[3px] shrink-0"
                    style={{
                      backgroundColor: preview.socksMain,
                      border: swatchBorder,
                    }}
                  />
                  <span className="font-mono-code truncate">{preview.socksMain}</span>
                </div>
              </div>

              {/* Quick-jump part anchor pills */}
              {set.parts.length > 1 && (
                <div className="flex flex-wrap gap-1 pt-0.5">
                  {set.parts.map((part) => {
                    const anchorKey = `${set.key}_${part.key}`;
                    return (
                      <button
                        key={anchorKey}
                        type="button"
                        onClick={() => {
                          partRefs.current[anchorKey]?.scrollIntoView({
                            behavior: "smooth",
                            block: "start",
                          });
                        }}
                        className="btn-tonal h-6 px-2 rounded-md text-[10.5px] font-semibold cursor-pointer"
                      >
                        {part.label}
                      </button>
                    );
                  })}
                </div>
              )}

              {!hasLiveShirtStyleField && (
                <div className="flex items-center justify-between gap-1.5 pt-1 border-t border-white/5">
                  <span className="text-[10px] ink-muted">Xem thử mẫu áo:</span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        setPreviewStyleBySet((prev) => ({
                          ...prev,
                          [set.key]:
                            ((effectiveStyleId - 2 + FM27_SHIRT_STYLE_COUNT) %
                              FM27_SHIRT_STYLE_COUNT) +
                            1,
                        }))
                      }
                      className="btn-tonal w-6 h-6 rounded-md inline-flex items-center justify-center cursor-pointer"
                      title="Xem thử kiểu áo trước"
                    >
                      <ChevronLeft className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setPreviewStyleBySet((prev) => ({
                          ...prev,
                          [set.key]:
                            (effectiveStyleId % FM27_SHIRT_STYLE_COUNT) + 1,
                        }))
                      }
                      className="btn-tonal w-6 h-6 rounded-md inline-flex items-center justify-center cursor-pointer"
                      title="Xem thử kiểu áo tiếp theo"
                    >
                      <ChevronRight className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              )}

              <div className="text-[10.5px] font-semibold">
                {lockedByLicense ? (
                  <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-500/12 text-amber-400 w-full justify-center">
                    <Lock className="w-3 h-3" />
                    <span>Đang khóa bởi áo bản quyền</span>
                  </span>
                ) : editableCount > 0 ? (
                  <div className="text-center ink-muted tabular-nums">
                    {editableCount}/{set.fields.length} mục có thể chỉnh
                  </div>
                ) : null}
              </div>
            </aside>

            {/* Right Column: Scrollable Part Editor Cards */}
            <div className="space-y-2.5 min-w-0">
              {set.parts.map((part) => {
                const anchorKey = `${set.key}_${part.key}`;
                return (
                  <section
                    key={anchorKey}
                    ref={(el) => {
                      partRefs.current[anchorKey] = el;
                    }}
                    className="surface-card rounded-xl overflow-hidden min-w-0 scroll-mt-2"
                  >
                    <div className="surface-elevated px-3 py-1.5 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-[11px] font-bold uppercase tracking-wider ink-secondary truncate">
                          {part.label}
                        </span>
                        <span className="text-[10.5px] font-semibold tabular-nums ink-muted">
                          {part.fields.length}
                        </span>
                      </div>
                    </div>

                    <div className="p-1.5 grid grid-cols-1 xl:grid-cols-2 gap-1">
                      {renderPartFields(part)}
                    </div>
                  </section>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
};
