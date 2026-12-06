import React, { useEffect, useMemo, useRef, useState } from "react";
import { Lock, Minus, Plus, Sparkles } from "lucide-react";
import type { FieldItem } from "../types";
import { normalizeSearch } from "../utils/text";

export interface PitchVisualizerProps {
  fields: FieldItem[];
  drafts: Record<string, string>;
  isGk: boolean;
  onChange: (field: FieldItem, nextValue: string) => void;
  onBatchChange: (changes: Array<{ field: FieldItem; value: string }>) => void;
  dark: boolean;
}

interface PosCoord {
  code: string;
  labelVi: string;
  match: RegExp;
  x: number;
  y: number;
}

/**
 * Normalize position/foot labels by stripping accents & turning punctuation
 * like parentheses/hyphens/slashes into clean spaces.
 * Examples:
 * - "Defender (Left)" -> "defender left"
 * - "Hậu vệ (Trái)" -> "hau ve trai"
 * - "Wing-Back (Right)" -> "wing back right"
 */
function normalizePosName(raw: string): string {
  return normalizeSearch(raw)
    .replace(/[()[\]{}\-_/.,:]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// Comprehensive bilingual FM27 position matchers (Vietnamese + English, parenthesized & compact)
// Order matters slightly: Wing Back & Attacking Midfielder are matched via strict anchors.
const POSITIONS: PosCoord[] = [
  {
    code: "GK",
    labelVi: "Thủ môn",
    match: /^(gk|goalkeeper|goal keeper|thu mon)$/i,
    x: 50,
    y: 89,
  },
  {
    code: "WBL",
    labelVi: "Hậu vệ biên trái",
    match:
      /^(wbl|wb l|wing back left|wing back l|wingback left|hau ve canh trai|hau ve bien trai|hau ve bien tan cong trai|hau ve canh tan cong trai|hau ve bien cong trai)$/i,
    x: 16,
    y: 60,
  },
  {
    code: "WBR",
    labelVi: "Hậu vệ biên phải",
    match:
      /^(wbr|wb r|wing back right|wing back r|wingback right|hau ve canh phai|hau ve bien phai|hau ve bien tan cong phai|hau ve canh tan cong phai|hau ve bien cong phai)$/i,
    x: 84,
    y: 60,
  },
  {
    code: "DL",
    labelVi: "Hậu vệ trái",
    match: /^(dl|d l|defender left|defender l|left back|full back left|hau ve trai)$/i,
    x: 18,
    y: 74,
  },
  {
    code: "DC",
    labelVi: "Trung vệ",
    match:
      /^(dc|d c|cb|defender centre|defender center|defender central|defender c|centre back|center back|central defender|hau ve trung tam|trung ve)$/i,
    x: 50,
    y: 75,
  },
  {
    code: "DR",
    labelVi: "Hậu vệ phải",
    match: /^(dr|d r|defender right|defender r|right back|full back right|hau ve phai)$/i,
    x: 82,
    y: 74,
  },
  {
    code: "DM",
    labelVi: "Tiền vệ phòng ngự",
    match:
      /^(dm|dmc|dm c|defensive midfielder|defensive midfielder centre|defensive midfielder center|defensive midfielder central|defensive mid|tien ve phong ngu|tien ve phong ngu trung tam|tien ve phong ngu giua|tien ve tru)$/i,
    x: 50,
    y: 61,
  },
  {
    code: "AML",
    labelVi: "Tiền vệ công trái",
    match:
      /^(aml|am l|lw|attacking midfielder left|attacking midfielder l|attacking mid left|left winger|tien ve tan cong trai|tien ve cong trai|tien dao canh trai)$/i,
    x: 18,
    y: 29,
  },
  {
    code: "AMC",
    labelVi: "Tiền vệ công giữa",
    match:
      /^(amc|am c|cam|attacking midfielder centre|attacking midfielder center|attacking midfielder central|attacking midfielder c|attacking midfielder|attacking mid centre|attacking mid center|tien ve tan cong trung tam|tien ve tan cong giua|tien ve cong trung tam|tien ve cong giua|tien ve tan cong)$/i,
    x: 50,
    y: 29,
  },
  {
    code: "AMR",
    labelVi: "Tiền vệ công phải",
    match:
      /^(amr|am r|rw|attacking midfielder right|attacking midfielder r|attacking mid right|right winger|tien ve tan cong phai|tien ve cong phai|tien dao canh phai)$/i,
    x: 82,
    y: 29,
  },
  {
    code: "ML",
    labelVi: "Tiền vệ trái",
    match:
      /^(ml|m l|lm|midfielder left|midfielder l|left midfielder|tien ve trai|tien ve canh trai)$/i,
    x: 18,
    y: 45,
  },
  {
    code: "MC",
    labelVi: "Tiền vệ trung tâm",
    match:
      /^(mc|m c|cm|midfielder centre|midfielder center|midfielder central|midfielder c|central midfielder|tien ve trung tam|tien ve giua)$/i,
    x: 50,
    y: 46,
  },
  {
    code: "MR",
    labelVi: "Tiền vệ phải",
    match:
      /^(mr|m r|rm|midfielder right|midfielder r|right midfielder|tien ve phai|tien ve canh phai)$/i,
    x: 82,
    y: 45,
  },
  {
    code: "ST",
    labelVi: "Tiền đạo cắm",
    match:
      /^(st|stc|st c|cf|striker|striker centre|striker center|striker central|striker c|centre forward|center forward|tien dao|tien dao cam|tien dao trung tam|tien dao giua)$/i,
    x: 50,
    y: 13,
  },
];

const LEFT_FOOT_RX = /^(left foot|foot left|chan trai|chan thuan trai|do thuan chan trai)$/i;
const RIGHT_FOOT_RX = /^(right foot|foot right|chan phai|chan thuan phai|do thuan chan phai)$/i;

interface DotPalette {
  bg: string;
  fg: string;
  tier: string;
}

function posDotPalette(val: number): DotPalette {
  if (val >= 18) return { bg: "#22d36b", fg: "#04150a", tier: "Tự nhiên" };
  if (val >= 15) return { bg: "#84cc16", fg: "#091402", tier: "Thành thạo" };
  if (val >= 11) return { bg: "#f4b731", fg: "#1a1102", tier: "Đạt yêu cầu" };
  if (val >= 6) return { bg: "#f97316", fg: "#ffffff", tier: "Gượng ép" };
  return { bg: "rgba(18, 25, 22, 0.88)", fg: "#8f9cae", tier: "Không quen" };
}

function footRatingLabel(val: number): string {
  if (val >= 18) return "Rất thuận";
  if (val >= 15) return "Thuận tốt";
  if (val >= 11) return "Khá ổn";
  if (val >= 6) return "Hơi yếu";
  return "Rất yếu";
}

function clampAttr(val: number, min = 1, max = 20): number {
  if (!Number.isFinite(val) || Number.isNaN(val)) return min;
  return Math.max(min, Math.min(max, Math.round(val)));
}

function sliderFillPct(val: number, min = 1, max = 20): number {
  const safeVal = Number.isFinite(val) && !Number.isNaN(val) ? val : min;
  const span = Math.max(1, max - min);
  return Math.max(0, Math.min(100, ((safeVal - min) / span) * 100));
}

export const PitchVisualizer: React.FC<PitchVisualizerProps> = ({
  fields,
  drafts,
  isGk,
  onChange,
  onBatchChange,
  dark,
}) => {
  const fieldsFingerprint = useMemo(
    () => fields.map((f) => f.stableKey).join("|"),
    [fields]
  );

  // Separate numeric fields and match positions + preferred feet without double-claiming
  const { mapped, leftFoot, rightFoot, extraNumericFields } = useMemo(() => {
    const numericFields = fields.filter((f) => f.kind === "number");
    const claimed = new Set<string>();

    const nextMapped = POSITIONS.map((pos) => {
      const found = numericFields.find(
        (item) => !claimed.has(item.id) && pos.match.test(normalizePosName(item.name))
      );
      if (found) claimed.add(found.id);
      return { ...pos, field: found };
    });

    const nextLeftFoot = numericFields.find(
      (item) => !claimed.has(item.id) && LEFT_FOOT_RX.test(normalizePosName(item.name))
    );
    if (nextLeftFoot) claimed.add(nextLeftFoot.id);

    const nextRightFoot = numericFields.find(
      (item) => !claimed.has(item.id) && RIGHT_FOOT_RX.test(normalizePosName(item.name))
    );
    if (nextRightFoot) claimed.add(nextRightFoot.id);

    const nextExtra = numericFields.filter((item) => !claimed.has(item.id));

    return {
      mapped: nextMapped,
      leftFoot: nextLeftFoot,
      rightFoot: nextRightFoot,
      extraNumericFields: nextExtra,
    };
  }, [fields]);

  // Smooth local slider drag state so dragging pushes ONE clean undo step on release
  const [sliderDrag, setSliderDrag] = useState<{
    stableKey: string;
    value: string;
  } | null>(null);
  const sliderDragRef = useRef<{
    field: FieldItem;
    stableKey: string;
    value: string;
  } | null>(null);

  const getCommittedRaw = (f?: FieldItem): string => {
    if (!f) return "1";
    return drafts[f.id] !== undefined ? drafts[f.id] : f.value;
  };

  const getVal = (f?: FieldItem): number => {
    if (!f) return 1;
    const raw =
      sliderDrag && sliderDrag.stableKey === f.stableKey
        ? sliderDrag.value
        : getCommittedRaw(f);
    const parsed = parseInt(raw, 10);
    return Number.isNaN(parsed) ? 1 : parsed;
  };

  const isFieldDirty = (f?: FieldItem): boolean =>
    Boolean(f && drafts[f.id] !== undefined && drafts[f.id] !== f.value);

  // Default to the player's highest-rated position based on base values
  const bestPosField = useMemo(() => {
    const candidates = mapped.filter((m) => m.field);
    if (candidates.length === 0) return undefined;
    return [...candidates].sort((a, b) => {
      const va = parseInt(a.field!.value || "0", 10) || 0;
      const vb = parseInt(b.field!.value || "0", 10) || 0;
      return vb - va;
    })[0]?.field;
  }, [mapped]);

  const initialSelectedStableKey =
    bestPosField?.stableKey ??
    mapped.find((m) => m.field)?.field?.stableKey ??
    null;

  const [selectedStableKey, setSelectedStableKey] = useState<string | null>(
    initialSelectedStableKey
  );

  const initialSelectedKeyRef = useRef<string | null>(initialSelectedStableKey);
  initialSelectedKeyRef.current = initialSelectedStableKey;
  const editedExtraRef = useRef<Map<string, string>>(new Map());
  const focusedExtraKeyRef = useRef<string | null>(null);
  const prevExtraValuesRef = useRef<Map<string, string>>(new Map());

  const commitSliderDragRef = useRef<() => void>(() => {});
  commitSliderDragRef.current = () => {
    const pending = sliderDragRef.current;
    if (!pending) return;
    sliderDragRef.current = null;
    setSliderDrag(null);
    const committed = getCommittedRaw(pending.field);
    if (pending.value !== committed) {
      onChange(pending.field, pending.value);
    }
  };

  const isSliderDragging = sliderDrag !== null;
  useEffect(() => {
    if (!isSliderDragging) return;
    const handlePointerEnd = () => commitSliderDragRef.current();
    window.addEventListener("pointerup", handlePointerEnd);
    window.addEventListener("mouseup", handlePointerEnd);
    window.addEventListener("touchend", handlePointerEnd);
    return () => {
      window.removeEventListener("pointerup", handlePointerEnd);
      window.removeEventListener("mouseup", handlePointerEnd);
      window.removeEventListener("touchend", handlePointerEnd);
    };
  }, [isSliderDragging]);

  // Lock selection to the best position only when the field schema changes (keyed by stableKey!)
  // so adoptFreshOpenEntity never resets the user's selected pitch position.
  useEffect(() => {
    setSelectedStableKey(initialSelectedKeyRef.current);
    editedExtraRef.current.clear();
    sliderDragRef.current = null;
    setSliderDrag(null);
  }, [fieldsFingerprint]);

  // Clear stale pre-edit entries whenever extra field values update externally while unfocused
  useEffect(() => {
    const nextVals = new Map<string, string>();
    for (const f of extraNumericFields) {
      nextVals.set(f.stableKey, f.value);
      const prev = prevExtraValuesRef.current.get(f.stableKey);
      if (prev !== undefined && prev !== f.value && focusedExtraKeyRef.current !== f.stableKey) {
        editedExtraRef.current.delete(f.stableKey);
      }
    }
    prevExtraValuesRef.current = nextVals;
  }, [extraNumericFields]);

  const activeField = useMemo(() => {
    if (selectedStableKey) {
      const explicit = mapped.find(
        (m) => m.field?.stableKey === selectedStableKey
      )?.field;
      if (explicit) return explicit;
    }
    return bestPosField ?? mapped.find((m) => m.field)?.field;
  }, [selectedStableKey, mapped, bestPosField]);

  const activePosMeta = useMemo(
    () => mapped.find((m) => m.field?.stableKey === activeField?.stableKey),
    [mapped, activeField]
  );

  // Smart batch targets for "Đa năng" (all editable outfield positions) vs "Đặt GK = 20"
  const smartBatchTargets = useMemo((): FieldItem[] => {
    if (isGk) {
      const gk = mapped.find((m) => m.code === "GK")?.field;
      return gk && !gk.isReadOnly ? [gk] : [];
    }
    return mapped
      .filter((m) => m.code !== "GK" && m.field && !m.field.isReadOnly)
      .map((m) => m.field!);
  }, [isGk, mapped]);

  const editableFeet = useMemo(
    () => [leftFoot, rightFoot].filter((f): f is FieldItem => Boolean(f && !f.isReadOnly)),
    [leftFoot, rightFoot]
  );

  const pendingBatchTargets = smartBatchTargets.filter((f) => getVal(f) !== 20);
  const pendingFeetTargets = editableFeet.filter((f) => getVal(f) !== 20);

  const activeVal = getVal(activeField);
  const activeMin = activeField?.min ?? 1;
  const activeMax = activeField?.max ?? 20;
  const activeFillPct = sliderFillPct(activeVal, activeMin, activeMax);
  const activePalette = posDotPalette(activeVal);
  const trackEmptyColor = dark ? "rgba(148,156,176,0.24)" : "rgba(15,23,42,0.14)";

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Stadium Turf Tactical Pitch (Pure Tonal Elevation) */}
        <div className="lg:col-span-6 flex flex-col gap-3">
          <div
            className="relative w-full aspect-[4/5] max-h-[468px] rounded-[20px] overflow-hidden select-none"
            style={{
              background:
                "radial-gradient(120% 70% at 50% 0%, #1b4332 0%, #123124 45%, #0c2219 100%)",
              boxShadow: dark
                ? "0 22px 52px -18px rgba(0, 0, 0, 0.72), inset 0 1px 0 rgba(255, 255, 255, 0.07)"
                : "0 20px 44px -16px rgba(10, 38, 25, 0.30), inset 0 1px 0 rgba(255, 255, 255, 0.14)",
            }}
          >
            {/* Subtle Mowed Stadium Turf Stripes */}
            <div
              className="absolute inset-0 pointer-events-none"
              style={{
                background:
                  "repeating-linear-gradient(180deg, rgba(255,255,255,0.036) 0px, rgba(255,255,255,0.036) 38px, rgba(0,0,0,0.03) 38px, rgba(0,0,0,0.03) 76px)",
              }}
            />

            {/* Soft Floodlight Vignette */}
            <div
              className="absolute inset-0 pointer-events-none"
              style={{
                background:
                  "radial-gradient(circle at 50% 50%, transparent 45%, rgba(4, 14, 10, 0.45) 100%)",
              }}
            />

            {/* Crisp Architectural SVG Pitch Lines */}
            <svg
              viewBox="0 0 100 125"
              preserveAspectRatio="none"
              className="absolute inset-0 w-full h-full opacity-30 pointer-events-none"
            >
              {/* Outer Touchlines */}
              <rect x="4" y="4" width="92" height="117" fill="none" stroke="white" strokeWidth="0.65" />
              {/* Halfway Line & Center Circle */}
              <line x1="4" y1="62.5" x2="96" y2="62.5" stroke="white" strokeWidth="0.6" />
              <circle cx="50" cy="62.5" r="11.5" fill="none" stroke="white" strokeWidth="0.6" />
              <circle cx="50" cy="62.5" r="0.95" fill="white" />
              {/* Top Penalty Area & Goal Box */}
              <rect x="23" y="4" width="54" height="18.5" fill="none" stroke="white" strokeWidth="0.6" />
              <rect x="37" y="4" width="26" height="6.8" fill="none" stroke="white" strokeWidth="0.6" />
              <circle cx="50" cy="15.5" r="0.7" fill="white" />
              <path d="M 41 22.5 A 10 10 0 0 0 59 22.5" fill="none" stroke="white" strokeWidth="0.55" />
              {/* Bottom Penalty Area & Goal Box */}
              <rect x="23" y="102.5" width="54" height="18.5" fill="none" stroke="white" strokeWidth="0.6" />
              <rect x="37" y="114.2" width="26" height="6.8" fill="none" stroke="white" strokeWidth="0.6" />
              <circle cx="50" cy="109.5" r="0.7" fill="white" />
              <path d="M 41 102.5 A 10 10 0 0 1 59 102.5" fill="none" stroke="white" strokeWidth="0.55" />
              {/* Corner Arcs */}
              <path d="M 4 7.5 A 3.5 3.5 0 0 0 7.5 4" fill="none" stroke="white" strokeWidth="0.55" />
              <path d="M 92.5 4 A 3.5 3.5 0 0 0 96 7.5" fill="none" stroke="white" strokeWidth="0.55" />
              <path d="M 4 117.5 A 3.5 3.5 0 0 1 7.5 121" fill="none" stroke="white" strokeWidth="0.55" />
              <path d="M 92.5 121 A 3.5 3.5 0 0 1 96 117.5" fill="none" stroke="white" strokeWidth="0.55" />
            </svg>

            {/* Position Pill Nodes (Pure Elevated Glow) */}
            {mapped.map((m) => {
              if (!m.field) return null;
              const val = getVal(m.field);
              const palette = posDotPalette(val);
              const isSelected = activeField?.stableKey === m.field.stableKey;
              const dirty = isFieldDirty(m.field);

              return (
                <button
                  key={m.code}
                  type="button"
                  onClick={() => setSelectedStableKey(m.field!.stableKey)}
                  title={`${m.field.name}: ${val}/20 (${palette.tier})${
                    m.field.isReadOnly ? " · Chỉ đọc" : ""
                  }`}
                  style={{
                    left: `${m.x}%`,
                    top: `${m.y}%`,
                    backgroundColor: palette.bg,
                    color: palette.fg,
                    transform: isSelected
                      ? "translate(-50%, -50%) scale(1.14)"
                      : "translate(-50%, -50%) scale(1)",
                    boxShadow: isSelected
                      ? "0 0 0 4px rgba(255,255,255,0.35), 0 12px 26px rgba(0,0,0,0.48)"
                      : "0 6px 16px rgba(0,0,0,0.38)",
                  }}
                  className={`absolute w-11 h-11 rounded-full flex flex-col items-center justify-center transition-all duration-150 cursor-pointer hover:brightness-105 ${
                    isSelected ? "z-20" : "z-10"
                  }`}
                >
                  {dirty && (
                    <span
                      className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-white shadow"
                      style={{ boxShadow: "0 0 8px rgba(255,255,255,0.85)" }}
                    />
                  )}
                  <span className="text-[9px] font-bold leading-none tracking-wide opacity-90">
                    {m.code}
                  </span>
                  <span className="text-[12.5px] font-extrabold leading-tight tabular-nums">
                    {val}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Subtle Proficiency Legend */}
          <div className="surface-card rounded-[14px] px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] ink-secondary">
            {[
              { color: "#22d36b", label: "18–20 Tự nhiên" },
              { color: "#84cc16", label: "15–17 Thành thạo" },
              { color: "#f4b731", label: "11–14 Đạt yêu cầu" },
              { color: "#f97316", label: "6–10 Gượng ép" },
            ].map((item) => (
              <span key={item.label} className="inline-flex items-center gap-1.5 font-medium">
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: item.color }}
                />
                {item.label}
              </span>
            ))}
          </div>
        </div>

        {/* Right Inspector Column */}
        <div className="lg:col-span-6 flex flex-col gap-4">
          {/* Selected Position Control Card */}
          {activeField ? (
            <div
              className={`surface-card rounded-[18px] p-5 transition ${
                isFieldDirty(activeField) ? "field-dirty" : ""
              }`}
            >
              <div className="flex items-start justify-between gap-3 mb-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider ink-muted">
                    <span>Vị trí đang chọn</span>
                    {activePosMeta && (
                      <span className="px-2 py-0.5 rounded-full bg-accent-soft text-accent text-[10px] font-bold">
                        {activePosMeta.code}
                      </span>
                    )}
                    {activeField.isReadOnly && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full surface-elevated ink-muted text-[10px]">
                        <Lock className="w-2.5 h-2.5" /> Chỉ đọc
                      </span>
                    )}
                  </div>
                  <div className="text-[18px] font-bold ink-primary truncate mt-1">
                    {activeField.name}
                  </div>
                  <div className="text-[12px] ink-secondary mt-0.5">
                    Mức độ: <span className="font-semibold ink-primary">{activePalette.tier}</span>
                  </div>
                </div>

                <div className="surface-elevated rounded-[14px] px-3.5 py-2 flex items-baseline gap-1 shrink-0">
                  <span className="text-[28px] leading-none font-bold tabular-nums text-accent">
                    {activeVal}
                  </span>
                  <span className="text-[12px] font-medium ink-muted">/ 20</span>
                </div>
              </div>

              <input
                type="range"
                min={activeMin}
                max={activeMax}
                disabled={activeField.isReadOnly}
                value={clampAttr(activeVal, activeMin, activeMax)}
                onChange={(e) => {
                  if (activeField.isReadOnly) return;
                  setSelectedStableKey(activeField.stableKey);
                  const next = {
                    field: activeField,
                    stableKey: activeField.stableKey,
                    value: e.target.value,
                  };
                  sliderDragRef.current = next;
                  setSliderDrag({
                    stableKey: activeField.stableKey,
                    value: e.target.value,
                  });
                }}
                onPointerUp={() => commitSliderDragRef.current()}
                onMouseUp={() => commitSliderDragRef.current()}
                onTouchEnd={() => commitSliderDragRef.current()}
                onKeyUp={() => commitSliderDragRef.current()}
                onBlur={() => commitSliderDragRef.current()}
                className="studio-slider w-full disabled:opacity-45 disabled:cursor-not-allowed"
                style={{
                  background: `linear-gradient(to right, var(--accent) 0%, var(--accent) ${activeFillPct}%, ${trackEmptyColor} ${activeFillPct}%, ${trackEmptyColor} 100%)`,
                }}
              />

              <div className="grid grid-cols-5 gap-2 mt-4">
                {[1, 10, 15, 18, 20].map((preset) => {
                  const isCurrent = activeVal === preset;
                  return (
                    <button
                      key={preset}
                      type="button"
                      disabled={activeField.isReadOnly}
                      onClick={() => {
                        if (activeField.isReadOnly) return;
                        setSelectedStableKey(activeField.stableKey);
                        if (sliderDragRef.current?.stableKey === activeField.stableKey) {
                          sliderDragRef.current = null;
                          setSliderDrag(null);
                        }
                        onChange(activeField, String(preset));
                      }}
                      className={`h-8 rounded-[10px] text-[12px] font-semibold transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                        isCurrent ? "btn-primary" : "btn-tonal"
                      }`}
                    >
                      {preset === 20 ? "20 · Tự nhiên" : preset}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="surface-card rounded-[18px] p-6 text-center text-[13px] ink-muted">
              Không tìm thấy dữ liệu vị trí tiêu chuẩn cho cầu thủ này.
            </div>
          )}

          {/* Preferred Feet Card */}
          {(leftFoot || rightFoot) && (
            <div className="surface-card rounded-[18px] p-5">
              <div className="flex items-center justify-between gap-2 mb-4">
                <div>
                  <div className="text-[11px] font-semibold uppercase tracking-wider ink-muted">
                    Độ thuận 2 chân
                  </div>
                  <div className="text-[13px] font-semibold ink-primary mt-0.5">
                    Preferred Feet
                  </div>
                </div>
                {editableFeet.length > 1 && (
                  <button
                    type="button"
                    disabled={pendingFeetTargets.length === 0}
                    onClick={() => {
                      if (pendingFeetTargets.length === 0) return;
                      onBatchChange(
                        pendingFeetTargets.map((f) => ({ field: f, value: "20" }))
                      );
                    }}
                    className="btn-tonal h-7 px-3 rounded-[8px] text-[11.5px] font-semibold cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                  >
                    {pendingFeetTargets.length === 0
                      ? "Đã thuận 2 chân 20/20"
                      : "Thuận 2 chân 20/20"}
                  </button>
                )}
              </div>

              <div className="space-y-4">
                {[leftFoot, rightFoot]
                  .filter((ft): ft is FieldItem => Boolean(ft))
                  .map((f) => {
                    const v = getVal(f);
                    const footMin = f.min ?? 1;
                    const footMax = f.max ?? 20;
                    const footFillPct = sliderFillPct(v, footMin, footMax);
                    const dirty = isFieldDirty(f);
                    return (
                      <div
                        key={f.id}
                        className={`rounded-[12px] p-3 transition ${
                          dirty ? "field-dirty" : "surface-well"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 mb-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="text-[13px] font-semibold ink-primary truncate">
                              {f.name}
                            </span>
                            <span className="text-[11px] ink-muted">
                              · {footRatingLabel(v)}
                            </span>
                            {f.isReadOnly && (
                              <Lock className="w-3 h-3 ink-muted shrink-0" />
                            )}
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="text-[13px] font-bold tabular-nums text-accent">
                              {v}/20
                            </span>
                            <button
                              type="button"
                              disabled={f.isReadOnly || v === 20}
                              onClick={() => {
                                if (f.isReadOnly || v === 20) return;
                                if (sliderDragRef.current?.stableKey === f.stableKey) {
                                  sliderDragRef.current = null;
                                  setSliderDrag(null);
                                }
                                onChange(f, "20");
                              }}
                              className="btn-tonal h-6 px-2 rounded-[7px] text-[11px] font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                            >
                              {v === 20 ? "20/20" : "Max 20"}
                            </button>
                          </div>
                        </div>
                        <input
                          type="range"
                          min={footMin}
                          max={footMax}
                          disabled={f.isReadOnly}
                          value={clampAttr(v, footMin, footMax)}
                          onChange={(e) => {
                            if (f.isReadOnly) return;
                            const next = {
                              field: f,
                              stableKey: f.stableKey,
                              value: e.target.value,
                            };
                            sliderDragRef.current = next;
                            setSliderDrag({
                              stableKey: f.stableKey,
                              value: e.target.value,
                            });
                          }}
                          onPointerUp={() => commitSliderDragRef.current()}
                          onMouseUp={() => commitSliderDragRef.current()}
                          onTouchEnd={() => commitSliderDragRef.current()}
                          onKeyUp={() => commitSliderDragRef.current()}
                          onBlur={() => commitSliderDragRef.current()}
                          className="studio-slider w-full disabled:opacity-45 disabled:cursor-not-allowed"
                          style={{
                            background: `linear-gradient(to right, var(--accent) 0%, var(--accent) ${footFillPct}%, ${trackEmptyColor} ${footFillPct}%, ${trackEmptyColor} 100%)`,
                          }}
                        />
                      </div>
                    );
                  })}
              </div>
            </div>
          )}

          {/* Smart Batch Action Card (1 Batch Call — Never gives Strikers GK=20!) */}
          <div className="surface-card rounded-[18px] p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="text-[12.5px] font-semibold ink-primary">
                {isGk ? "Tối ưu vị trí Thủ môn" : "Đa năng toàn diện (Bỏ qua GK)"}
              </div>
              <div className="text-[11.5px] ink-muted mt-0.5">
                {smartBatchTargets.length > 0 && pendingBatchTargets.length === 0
                  ? isGk
                    ? "Chỉ số vị trí Thủ môn đã đạt mức Tự nhiên 20/20."
                    : `Tất cả ${smartBatchTargets.length} vị trí sân cỏ đã đạt 20/20.`
                  : isGk
                  ? "Đặt chỉ số vị trí Thủ môn lên mức Tự nhiên 20/20."
                  : `Ghi 1 lượt ${pendingBatchTargets.length}/${smartBatchTargets.length} vị trí sân cỏ lên 20/20, giữ nguyên GK.`}
              </div>
            </div>
            <button
              type="button"
              disabled={pendingBatchTargets.length === 0}
              onClick={() => {
                if (pendingBatchTargets.length === 0) return;
                onBatchChange(
                  pendingBatchTargets.map((field) => ({ field, value: "20" }))
                );
              }}
              className="btn-primary inline-flex items-center gap-1.5 shrink-0 h-9 px-4 rounded-[10px] text-[12.5px] cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {smartBatchTargets.length > 0 && pendingBatchTargets.length === 0
                ? "Đã 20/20"
                : isGk
                ? "Đặt GK = 20"
                : `Đa năng (${smartBatchTargets.length} vị trí)`}
            </button>
          </div>
        </div>
      </div>

      {/* Extra Unmatched Numeric Fields Footer (Ensures NOTHING is silently hidden!) */}
      {extraNumericFields.length > 0 && (
        <div className="surface-card rounded-[16px] overflow-hidden">
          <div className="surface-elevated px-4 py-2.5 flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider ink-secondary">
              Thuộc tính vị trí bổ sung ({extraNumericFields.length})
            </span>
            <span className="text-[11px] ink-muted">Các trường số khác thuộc mục Vị trí</span>
          </div>
          <div className="p-2 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-1.5">
            {extraNumericFields.map((f) => {
              const rawVal = drafts[f.id] ?? f.value;
              const parsed = parseInt(rawVal || "0", 10);
              const safeNum = Number.isNaN(parsed) ? 0 : parsed;
              const minVal = f.min ?? 0;
              const maxVal = f.max ?? 20;
              const dirty = isFieldDirty(f);

              return (
                <div
                  key={f.id}
                  className={`flex items-center justify-between gap-2 px-3 py-2 rounded-[10px] transition ${
                    dirty ? "field-dirty" : "surface-well"
                  }`}
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="text-[12.5px] font-medium ink-primary truncate" title={f.name}>
                      {f.name}
                    </span>
                    {f.isReadOnly && <Lock className="w-3 h-3 ink-muted shrink-0" />}
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {!f.isReadOnly && (
                      <button
                        type="button"
                        onClick={() => {
                          editedExtraRef.current.delete(f.stableKey);
                          onChange(f, String(Math.max(minVal, safeNum - (f.step ?? 1))));
                        }}
                        className="btn-tonal w-6 h-6 rounded-[7px] flex items-center justify-center cursor-pointer"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                    )}
                    <input
                      type="text"
                      inputMode="numeric"
                      disabled={f.isReadOnly}
                      value={rawVal}
                      onFocus={() => {
                        focusedExtraKeyRef.current = f.stableKey;
                      }}
                      onChange={(e) => {
                        if (f.isReadOnly) return;
                        const nextRaw = e.target.value;
                        if (!/^-?\d*$/.test(nextRaw)) return;
                        if (!editedExtraRef.current.has(f.stableKey)) {
                          editedExtraRef.current.set(
                            f.stableKey,
                            drafts[f.id] !== undefined ? drafts[f.id] : f.value
                          );
                        }
                        onChange(f, nextRaw);
                      }}
                      onKeyDown={(e) => {
                        if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                        if (e.key === "Enter") {
                          e.preventDefault();
                          e.currentTarget.blur();
                        }
                      }}
                      onBlur={() => {
                        if (focusedExtraKeyRef.current === f.stableKey) {
                          focusedExtraKeyRef.current = null;
                        }
                        if (
                          f.isReadOnly ||
                          (drafts[f.id] === undefined &&
                            !editedExtraRef.current.has(f.stableKey))
                        ) {
                          return;
                        }
                        const fallback =
                          editedExtraRef.current.get(f.stableKey) ?? f.value;
                        editedExtraRef.current.delete(f.stableKey);
                        const trimmed = rawVal.trim();
                        const n = parseInt(trimmed, 10);
                        if (trimmed === "" || trimmed === "-" || Number.isNaN(n)) {
                          if (fallback !== rawVal) onChange(f, fallback);
                        } else {
                          const clamped = Math.max(minVal, Math.min(maxVal, n));
                          if (String(clamped) !== rawVal) onChange(f, String(clamped));
                        }
                      }}
                      className="w-12 h-6 text-center text-[12.5px] font-bold tabular-nums rounded-[7px] bg-transparent ink-primary outline-none disabled:opacity-50"
                    />
                    {!f.isReadOnly && (
                      <button
                        type="button"
                        onClick={() => {
                          editedExtraRef.current.delete(f.stableKey);
                          onChange(f, String(Math.min(maxVal, safeNum + (f.step ?? 1))));
                        }}
                        className="btn-tonal w-6 h-6 rounded-[7px] flex items-center justify-center cursor-pointer"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
