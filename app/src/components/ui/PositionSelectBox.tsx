import React, {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Search, X } from "lucide-react";
import type { PitchPositionCode } from "../../utils/advancedSearch";
import {
  formatPositionString,
  parsePositionTokens,
  setPitchPositionsInString,
  togglePitchPositionInString,
} from "../../utils/databaseFilterEngine";

export interface PositionSelectBoxProps {
  /** Comma-separated FM position string, e.g. "AML,AMR" or "". */
  value: string;
  onChange: (nextValue: string) => void;
  /** Optional callback triggered when user clicks "Quét ngay" inside the dropdown. */
  onApplyAndScan?: () => void;
  disabled?: boolean;
  /** Prefix label inside trigger (default: "Vị trí"). */
  label?: string;
  /** Placeholder when empty (default: "Tất cả"). */
  placeholder?: string;
  "aria-label"?: string;
  className?: string;
}

interface PositionOptionItem {
  code: PitchPositionCode;
  nameVi: string;
}

interface PositionGroupDef {
  id: string;
  label: string;
  items: readonly PositionOptionItem[];
}

interface PositionPresetDef {
  id: string;
  label: string;
  codes: readonly PitchPositionCode[];
}

const POSITION_GROUPS: readonly PositionGroupDef[] = [
  {
    id: "gk",
    label: "Thủ môn",
    items: [{ code: "GK", nameVi: "Thủ môn" }],
  },
  {
    id: "def",
    label: "Hậu vệ",
    items: [
      { code: "DL", nameVi: "Hậu vệ trái" },
      { code: "DC", nameVi: "Trung vệ" },
      { code: "DR", nameVi: "Hậu vệ phải" },
      { code: "WBL", nameVi: "HVC trái" },
      { code: "WBR", nameVi: "HVC phải" },
    ],
  },
  {
    id: "mid",
    label: "Tiền vệ",
    items: [
      { code: "DM", nameVi: "TV phòng ngự" },
      { code: "ML", nameVi: "TV cánh trái" },
      { code: "MC", nameVi: "TV trung tâm" },
      { code: "MR", nameVi: "TV cánh phải" },
      { code: "AMC", nameVi: "TV tấn công" },
    ],
  },
  {
    id: "att",
    label: "Tiền đạo & Cánh",
    items: [
      { code: "AML", nameVi: "Tiền đạo trái" },
      { code: "AMR", nameVi: "Tiền đạo phải" },
      { code: "ST", nameVi: "Trung phong" },
    ],
  },
];

const POSITION_PRESETS: readonly PositionPresetDef[] = [
  { id: "gk", label: "Thủ môn", codes: ["GK"] },
  { id: "def", label: "Hậu vệ", codes: ["DL", "DC", "DR", "WBL", "WBR"] },
  { id: "mid", label: "Tiền vệ", codes: ["DM", "ML", "MC", "MR", "AMC"] },
  {
    id: "wing",
    label: "Chạy cánh",
    codes: ["WBL", "WBR", "ML", "MR", "AML", "AMR"],
  },
  { id: "att", label: "Tiền đạo", codes: ["AML", "AMR", "ST"] },
];

const VIEWPORT_MARGIN = 10;
const GAP = 6;
const MENU_WIDTH = 356;

interface PopoverPos {
  left: number;
  top?: number;
  bottom?: number;
  maxHeight: number;
}

function sameCodeSet(
  a: readonly PitchPositionCode[],
  b: readonly PitchPositionCode[]
): boolean {
  if (a.length !== b.length) return false;
  const setA = new Set(a);
  return b.every((c) => setA.has(c));
}

export const PositionSelectBox: React.FC<PositionSelectBoxProps> = ({
  value,
  onChange,
  onApplyAndScan,
  disabled = false,
  label = "Vị trí",
  placeholder = "Tất cả",
  "aria-label": ariaLabel = "Chọn vị trí cầu thủ",
  className,
}) => {
  const reactId = useId();
  const popoverId = `${reactId}-pos-popover`;
  const triggerRef = useRef<HTMLDivElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<PopoverPos | null>(null);

  const { pitchCodes, extraTokens } = useMemo(
    () => parsePositionTokens(value),
    [value]
  );

  const totalSelected = pitchCodes.length + extraTokens.length;

  const matchedPreset = useMemo(() => {
    if (extraTokens.length > 0 || pitchCodes.length < 2) return null;
    return (
      POSITION_PRESETS.find((preset) => sameCodeSet(pitchCodes, preset.codes)) ??
      null
    );
  }, [pitchCodes, extraTokens.length]);

  const computePos = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const width = Math.min(MENU_WIDTH, vw - VIEWPORT_MARGIN * 2);

    const spaceBelow = vh - rect.bottom - VIEWPORT_MARGIN - GAP;
    const spaceAbove = rect.top - VIEWPORT_MARGIN - GAP;
    const openAbove = spaceBelow < 320 && spaceAbove > spaceBelow;

    let left = rect.left;
    if (left + width > vw - VIEWPORT_MARGIN) {
      left = Math.max(VIEWPORT_MARGIN, rect.right - width);
    }
    if (left < VIEWPORT_MARGIN) left = VIEWPORT_MARGIN;

    if (openAbove) {
      setPos({
        left,
        bottom: vh - rect.top + GAP,
        maxHeight: Math.max(220, Math.min(460, spaceAbove)),
      });
    } else {
      setPos({
        left,
        top: rect.bottom + GAP,
        maxHeight: Math.max(220, Math.min(460, spaceBelow)),
      });
    }
  }, []);

  useLayoutEffect(() => {
    if (!open) {
      setPos(null);
      return;
    }
    computePos();
  }, [open, computePos]);

  useEffect(() => {
    if (!open) return;

    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (
        (target && triggerRef.current?.contains(target)) ||
        (target && menuRef.current?.contains(target))
      ) {
        return;
      }
      setOpen(false);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setOpen(false);
      }
    };

    const onScrollOrResize = (e: Event) => {
      const target = e.target as Node | null;
      if (target && menuRef.current?.contains(target)) return;
      computePos();
    };

    window.addEventListener("mousedown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("resize", onScrollOrResize);
    window.addEventListener("scroll", onScrollOrResize, true);
    return () => {
      window.removeEventListener("mousedown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("resize", onScrollOrResize);
      window.removeEventListener("scroll", onScrollOrResize, true);
    };
  }, [open, computePos]);

  useEffect(() => {
    if (disabled && open) setOpen(false);
  }, [disabled, open]);

  const handleToggleCode = (code: PitchPositionCode) => {
    onChange(togglePitchPositionInString(value, code));
  };

  const handleTogglePreset = (preset: PositionPresetDef) => {
    if (extraTokens.length === 0 && sameCodeSet(pitchCodes, preset.codes)) {
      onChange("");
    } else {
      onChange(setPitchPositionsInString("", preset.codes));
    }
  };

  const handleRemoveExtraToken = (token: string) => {
    const nextExtras = extraTokens.filter((t) => t !== token);
    onChange(formatPositionString(pitchCodes, nextExtras));
  };

  const handleClearAll = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    onChange("");
  };

  const fullTitle =
    totalSelected > 0
      ? `Vị trí đang lọc: ${[...pitchCodes, ...extraTokens].join(", ")}`
      : "Bấm để chọn 1 hoặc nhiều vị trí cầu thủ";

  const popover =
    open && typeof document !== "undefined"
      ? createPortal(
          <div
            ref={menuRef}
            id={popoverId}
            role="dialog"
            aria-label={ariaLabel}
            onMouseDown={(e) => e.stopPropagation()}
            className="surface-modal fixed z-[1000] rounded-xl p-2.5 flex flex-col gap-2.5 animate-enter"
            style={{
              left: pos?.left ?? -9999,
              top: pos?.top,
              bottom: pos?.bottom,
              width: MENU_WIDTH,
              maxWidth: `calc(100vw - ${VIEWPORT_MARGIN * 2}px)`,
              maxHeight: pos?.maxHeight ?? 440,
              visibility: pos ? "visible" : "hidden",
            }}
          >
            {/* Header */}
            <div className="flex items-center justify-between gap-2 px-0.5 shrink-0">
              <div className="flex items-center gap-1.5">
                <span className="text-[11.5px] font-bold ink-primary">
                  Chọn vị trí
                </span>
                <span className="px-1.5 py-0.5 rounded-md surface-well text-[10px] font-bold tabular-nums ink-secondary">
                  {totalSelected > 0 ? `${totalSelected} đã chọn` : "Chọn nhiều"}
                </span>
              </div>
              {totalSelected > 0 && (
                <button
                  type="button"
                  onClick={handleClearAll}
                  className="text-[11px] font-semibold ink-muted hover:ink-primary px-1.5 py-0.5 rounded-md btn-ghost cursor-pointer"
                >
                  Xóa hết
                </button>
              )}
            </div>

            {/* Quick Line Presets */}
            <div className="flex flex-wrap items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => onChange("")}
                className={`h-6 px-2 rounded-full text-[10.5px] font-semibold transition cursor-pointer ${
                  totalSelected === 0
                    ? "bg-accent text-[var(--accent-fg)]"
                    : "surface-well ink-secondary hover:ink-primary"
                }`}
              >
                Tất cả
              </button>
              {POSITION_PRESETS.map((preset) => {
                const active =
                  extraTokens.length === 0 &&
                  sameCodeSet(pitchCodes, preset.codes);
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handleTogglePreset(preset)}
                    className={`h-6 px-2 rounded-full text-[10.5px] font-semibold transition cursor-pointer ${
                      active
                        ? "bg-accent text-[var(--accent-fg)]"
                        : "surface-well ink-secondary hover:ink-primary"
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>

            {/* Grouped 14-Position Multi-Select Grid */}
            <div className="overflow-y-auto min-h-0 flex-1 space-y-2.5 pr-0.5">
              {POSITION_GROUPS.map((group) => (
                <div key={group.id} className="space-y-1">
                  <div className="px-0.5 text-[10px] font-bold uppercase tracking-wider ink-muted">
                    {group.label}
                  </div>
                  <div className="grid grid-cols-2 gap-1">
                    {group.items.map((item) => {
                      const selected = pitchCodes.includes(item.code);
                      return (
                        <button
                          key={item.code}
                          type="button"
                          aria-pressed={selected}
                          onClick={() => handleToggleCode(item.code)}
                          className={`h-8 px-2 rounded-lg flex items-center justify-between gap-1.5 text-left transition cursor-pointer ${
                            selected
                              ? "bg-accent-soft text-accent"
                              : "surface-well ink-secondary hover:ink-primary"
                          }`}
                        >
                          <span className="flex items-center gap-1.5 min-w-0">
                            <span
                              className={`min-w-[32px] text-center px-1 py-0.5 rounded text-[10px] font-extrabold tracking-wide tabular-nums ${
                                selected
                                  ? "bg-accent text-[var(--accent-fg)]"
                                  : "surface-card ink-primary"
                              }`}
                            >
                              {item.code}
                            </span>
                            <span className="text-[11px] font-semibold truncate">
                              {item.nameVi}
                            </span>
                          </span>
                          {selected && (
                            <Check className="w-3.5 h-3.5 text-accent shrink-0" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}

              {extraTokens.length > 0 && (
                <div className="space-y-1 pt-0.5">
                  <div className="px-0.5 text-[10px] font-bold uppercase tracking-wider ink-muted">
                    Mã vị trí tùy chỉnh
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {extraTokens.map((tok) => (
                      <button
                        key={tok}
                        type="button"
                        onClick={() => handleRemoveExtraToken(tok)}
                        className="h-6 px-2 rounded-md bg-accent-soft text-accent text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer"
                        title={`Bỏ mã ${tok}`}
                      >
                        <span>{tok}</span>
                        <X className="w-3 h-3" />
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="flex items-center justify-between gap-2 pt-1 shrink-0">
              <span className="text-[10.5px] ink-muted truncate">
                Khớp bất kỳ vị trí đã chọn
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="h-7 px-2.5 rounded-lg btn-tonal text-[11px] font-semibold cursor-pointer"
                >
                  Xong
                </button>
                {onApplyAndScan && (
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      onApplyAndScan();
                    }}
                    className="h-7 px-2.5 rounded-lg bg-accent text-[var(--accent-fg)] text-[11px] font-bold inline-flex items-center gap-1 hover:opacity-90 transition cursor-pointer"
                  >
                    <Search className="w-3 h-3" />
                    <span>Quét ngay</span>
                  </button>
                )}
              </div>
            </div>
          </div>,
          document.body
        )
      : null;

  const allCodes = [...pitchCodes, ...extraTokens];

  return (
    <>
      <div
        ref={triggerRef}
        className={`surface-well inline-flex items-center h-8 rounded-lg transition ${
          totalSelected > 0 ? "bg-accent-soft/45" : ""
        } ${disabled ? "opacity-55 pointer-events-none" : ""} ${
          className ?? ""
        }`}
      >
        <button
          type="button"
          disabled={disabled}
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-controls={open ? popoverId : undefined}
          aria-label={ariaLabel}
          title={fullTitle}
          onClick={() => setOpen((v) => !v)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" || e.key === " ") {
              e.preventDefault();
              setOpen(true);
            } else if (e.key === "Enter") {
              e.preventDefault();
              if (open) {
                setOpen(false);
                onApplyAndScan?.();
              } else {
                setOpen(true);
              }
            }
          }}
          className="h-full pl-2 pr-1.5 inline-flex items-center gap-1.5 cursor-pointer text-left rounded-lg focus:outline-none"
        >
          <span className="text-[10.5px] font-medium ink-muted whitespace-nowrap">
            {label}
          </span>

          {totalSelected === 0 ? (
            <span className="text-[11.5px] font-semibold ink-muted opacity-65 whitespace-nowrap">
              {placeholder}
            </span>
          ) : matchedPreset ? (
            <span className="px-1.5 py-0.5 rounded-md bg-accent-soft text-accent text-[10.5px] font-bold whitespace-nowrap">
              {matchedPreset.label} ({pitchCodes.length})
            </span>
          ) : (
            <span className="inline-flex items-center gap-1">
              {allCodes.slice(0, 2).map((code) => (
                <span
                  key={code}
                  className="px-1.5 py-0.5 rounded-md bg-accent-soft text-accent text-[10.5px] font-extrabold tracking-wide whitespace-nowrap"
                >
                  {code}
                </span>
              ))}
              {allCodes.length > 2 && (
                <span className="px-1.5 py-0.5 rounded-md surface-card text-[10px] font-bold ink-secondary tabular-nums whitespace-nowrap">
                  +{allCodes.length - 2}
                </span>
              )}
            </span>
          )}

          <ChevronDown
            className={`w-3 h-3 shrink-0 ink-muted transition-transform ${
              open ? "rotate-180" : ""
            }`}
          />
        </button>

        {totalSelected > 0 && !disabled && (
          <button
            type="button"
            onClick={handleClearAll}
            title="Xóa lọc vị trí"
            aria-label="Xóa lọc vị trí"
            className="h-6 w-5 mr-1 rounded-md inline-flex items-center justify-center ink-muted hover:ink-primary hover:bg-[var(--bg-row-hover)] transition cursor-pointer"
          >
            <X className="w-3 h-3" />
          </button>
        )}
      </div>
      {popover}
    </>
  );
};

export default PositionSelectBox;
