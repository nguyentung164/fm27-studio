import React, { useEffect, useRef, useState } from "react";
import { CalendarClock, Ruler } from "lucide-react";
import type { HeightUnit, WagePeriod, WeightUnit } from "../types";

export interface UnitPrefsPopoverProps {
  wagePeriod: WagePeriod;
  onChangeWagePeriod: (next: WagePeriod) => void;
  heightUnit: HeightUnit;
  onChangeHeightUnit: (next: HeightUnit) => void;
  weightUnit: WeightUnit;
  onChangeWeightUnit: (next: WeightUnit) => void;
  autoSnapshotEnabled: boolean;
  onToggleAutoSnapshot: (next: boolean) => void;
}

const WAGE_OPTIONS: ReadonlyArray<{
  value: WagePeriod;
  label: string;
  suffix: string;
}> = [
  { value: "weekly", label: "Tuần", suffix: "/w" },
  { value: "monthly", label: "Tháng", suffix: "/thg" },
  { value: "yearly", label: "Năm", suffix: "/năm" },
];

const HEIGHT_OPTIONS: ReadonlyArray<{ value: HeightUnit; label: string }> = [
  { value: "cm", label: "cm" },
  { value: "ft", label: "ft/in" },
];

const WEIGHT_OPTIONS: ReadonlyArray<{ value: WeightUnit; label: string }> = [
  { value: "kg", label: "kg" },
  { value: "lbs", label: "lbs" },
];

export const UnitPrefsPopover: React.FC<UnitPrefsPopoverProps> = ({
  wagePeriod,
  onChangeWagePeriod,
  heightUnit,
  onChangeHeightUnit,
  weightUnit,
  onChangeWeightUnit,
  autoSnapshotEnabled,
  onToggleAutoSnapshot,
}) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [open]);

  const hasCustomUnits =
    wagePeriod !== "weekly" || heightUnit !== "cm" || weightUnit !== "kg";

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        data-tauri-drag-region="false"
        onClick={() => setOpen((o) => !o)}
        className={`relative w-7 h-7 rounded-lg flex items-center justify-center transition cursor-pointer ${
          open ? "bg-accent-soft text-accent" : "btn-ghost"
        }`}
        title="Đơn vị hiển thị (Lương, Chiều cao, Cân nặng) & Tự động chụp tăng trưởng"
        aria-label="Đơn vị hiển thị & Tùy chọn"
        aria-expanded={open}
        aria-haspopup="menu"
      >
        <Ruler className="w-3.5 h-3.5" />
        {hasCustomUnits && !open && (
          <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-accent" />
        )}
      </button>

      {open && (
        <div
          role="menu"
          className="animate-enter surface-modal absolute right-0 top-8 z-50 w-[272px] rounded-2xl p-3 space-y-3"
        >
          {/* Wage Period Selector */}
          <div className="space-y-1.5">
            <div className="text-[10px] font-semibold uppercase tracking-wider ink-muted">
              Đơn vị lương
            </div>
            <div className="surface-well grid grid-cols-3 p-1 rounded-xl gap-1">
              {WAGE_OPTIONS.map((opt) => {
                const selected = wagePeriod === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => onChangeWagePeriod(opt.value)}
                    className={`h-8 rounded-lg px-1.5 text-[11px] font-semibold inline-flex flex-col items-center justify-center leading-tight transition cursor-pointer ${
                      selected
                        ? "surface-card text-accent font-bold"
                        : "ink-secondary hover:text-[var(--ink-primary)]"
                    }`}
                  >
                    <span>{opt.label}</span>
                    <span className="text-[9.5px] opacity-75 font-mono-code">
                      {opt.suffix}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Height & Weight Unit Selectors */}
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1.5">
              <div className="text-[10px] font-semibold uppercase tracking-wider ink-muted">
                Chiều cao
              </div>
              <div className="surface-well grid grid-cols-2 p-1 rounded-xl gap-1">
                {HEIGHT_OPTIONS.map((opt) => {
                  const selected = heightUnit === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => onChangeHeightUnit(opt.value)}
                      className={`h-7 rounded-lg text-[11px] font-semibold transition cursor-pointer ${
                        selected
                          ? "surface-card text-accent font-bold"
                          : "ink-secondary hover:text-[var(--ink-primary)]"
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="text-[10px] font-semibold uppercase tracking-wider ink-muted">
                Cân nặng
              </div>
              <div className="surface-well grid grid-cols-2 p-1 rounded-xl gap-1">
                {WEIGHT_OPTIONS.map((opt) => {
                  const selected = weightUnit === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => onChangeWeightUnit(opt.value)}
                      className={`h-7 rounded-lg text-[11px] font-semibold transition cursor-pointer ${
                        selected
                          ? "surface-card text-accent font-bold"
                          : "ink-secondary hover:text-[var(--ink-primary)]"
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Monthly Auto Squad Snapshot Toggle */}
          <div className="surface-elevated rounded-xl px-2.5 py-2 flex items-center justify-between gap-2.5">
            <div className="flex items-start gap-2 min-w-0">
              <CalendarClock className="w-3.5 h-3.5 text-accent shrink-0 mt-0.5" />
              <div className="min-w-0">
                <div className="text-[11.5px] font-semibold ink-primary leading-snug">
                  Tự động chụp Tăng trưởng hàng tháng
                </div>
                <div className="text-[10px] ink-muted leading-snug mt-0.5">
                  Tự lưu CA/PA toàn đội khi sang tháng mới
                </div>
              </div>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={autoSnapshotEnabled}
              aria-label="Tự động chụp Tăng trưởng hàng tháng"
              onClick={() => onToggleAutoSnapshot(!autoSnapshotEnabled)}
              className={`relative w-9 h-5 rounded-full transition-colors shrink-0 cursor-pointer ${
                autoSnapshotEnabled ? "bg-accent" : "surface-well"
              }`}
            >
              <span
                className={`block w-3.5 h-3.5 rounded-full bg-white shadow-sm transition-transform duration-150 ${
                  autoSnapshotEnabled ? "translate-x-[19px]" : "translate-x-[3px]"
                }`}
              />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default UnitPrefsPopover;
