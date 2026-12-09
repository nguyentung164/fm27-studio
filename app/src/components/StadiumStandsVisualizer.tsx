import React, { useMemo } from "react";
import {
  Building2,
  Check,
  Flame,
  Loader2,
  Maximize2,
  Ruler,
  ShieldCheck,
  Umbrella,
  Users,
} from "lucide-react";

export type StadiumStandId =
  | "north"
  | "south"
  | "east"
  | "west"
  | "ne"
  | "nw"
  | "se"
  | "sw";

export interface StadiumStandData {
  id: StadiumStandId;
  label: string;
  capacity: number;
  hasRoof: boolean;
  isSeated: boolean;
  hasTunnel: boolean;
  editable?: boolean;
}

export interface StadiumMetrics {
  capacity: number;
  seatingCapacity: number;
  usedCapacity: number;
  expansionCapacity: number;
  covered: boolean;
  undersoilHeating: boolean;
  pitchLength?: number;
  pitchWidth?: number;
  intlLength?: number;
  intlWidth?: number;
  minLength?: number;
  decay?: number;
}

export interface StadiumStandsVisualizerProps {
  dark: boolean;
  stadiumName: string;
  stadiumUid?: number;
  stands: StadiumStandData[];
  metrics: StadiumMetrics;
  readOnly?: boolean;
  busy?: boolean;
  onUpdateMetric: <K extends keyof StadiumMetrics>(
    key: K,
    value: StadiumMetrics[K]
  ) => void;
  onUpdateStand?: (
    standId: StadiumStandId,
    patch: Partial<
      Pick<StadiumStandData, "capacity" | "hasRoof" | "isSeated" | "hasTunnel">
    >
  ) => void;
  onApply?: () => void | Promise<void>;
}

const DEFAULT_STAND_LABELS: Readonly<Record<StadiumStandId, string>> = {
  nw: "Góc Tây Bắc (NW)",
  north: "Khán đài Bắc (North)",
  ne: "Góc Đông Bắc (NE)",
  west: "Khán đài Tây (West)",
  east: "Khán đài Đông (East)",
  sw: "Góc Tây Nam (SW)",
  south: "Khán đài Nam (South)",
  se: "Góc Đông Nam (SE)",
};

const ALL_STAND_IDS: readonly StadiumStandId[] = [
  "nw",
  "north",
  "ne",
  "west",
  "east",
  "sw",
  "south",
  "se",
];

function parseNonNegativeInt(raw: string, max = 500_000): number {
  const digits = raw.replace(/[^\d]/g, "");
  if (!digits) return 0;
  const n = parseInt(digits, 10);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(max, n));
}

function clampPercent(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.max(0, Math.min(100, val));
}

// ---------------------------------------------------------------------------
// Internal Stand Block Sub-Component
// ---------------------------------------------------------------------------

interface StandBlockProps {
  stand: StadiumStandData;
  dark: boolean;
  isCorner: boolean;
  readOnly: boolean;
  canEditStand: boolean;
  onUpdateStand?: StadiumStandsVisualizerProps["onUpdateStand"];
}

const StandBlock: React.FC<StandBlockProps> = ({
  stand,
  dark,
  isCorner,
  readOnly,
  canEditStand,
  onUpdateStand,
}) => {
  const editable = Boolean(canEditStand && !readOnly && stand.editable !== false);
  const isActiveStand = stand.capacity > 0;

  const toggleFlag = (
    key: "hasRoof" | "isSeated" | "hasTunnel",
    cur: boolean
  ) => {
    if (!editable || !onUpdateStand) return;
    onUpdateStand(stand.id, { [key]: !cur });
  };

  return (
    <div
      className={`rounded-xl p-2.5 flex flex-col justify-between gap-2 transition ${
        isActiveStand ? "surface-elevated" : "surface-well opacity-80"
      } ${isCorner ? "min-h-[86px]" : "min-h-[92px]"}`}
    >
      {/* Stand Header & Capacity */}
      <div className="flex items-start justify-between gap-1.5">
        <span
          title={stand.label}
          className="text-[10.5px] font-bold uppercase tracking-wide ink-secondary leading-tight truncate"
        >
          {stand.label}
        </span>
        {stand.hasRoof && (
          <Umbrella
            className={`w-3 h-3 shrink-0 ${
              dark ? "text-sky-400" : "text-sky-600"
            }`}
            aria-label="Có mái che"
          />
        )}
      </div>

      {/* Capacity Input or Read-Only Metric */}
      <div className="flex items-center gap-1.5">
        {editable ? (
          <input
            type="text"
            inputMode="numeric"
            value={stand.capacity > 0 ? stand.capacity.toLocaleString("en-US") : "0"}
            aria-label={`Sức chứa ${stand.label}`}
            onChange={(e) =>
              onUpdateStand?.(stand.id, {
                capacity: parseNonNegativeInt(e.target.value, 250_000),
              })
            }
            className="w-full h-7 px-2 rounded-lg surface-well text-[12px] font-bold ink-primary text-right tabular-nums outline-none"
          />
        ) : (
          <div className="w-full h-7 px-2 rounded-lg surface-well flex items-center justify-end text-[12px] font-bold ink-primary tabular-nums">
            {stand.capacity.toLocaleString("en-US")}
          </div>
        )}
      </div>

      {/* R / S / T Toggle Pills */}
      <div className="flex items-center justify-between gap-1">
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={!editable}
            aria-pressed={stand.hasRoof}
            onClick={() => toggleFlag("hasRoof", stand.hasRoof)}
            title="R — Mái che khán đài (Roof)"
            className={`w-6 h-5 rounded-md text-[10px] font-extrabold transition flex items-center justify-center ${
              editable ? "cursor-pointer" : "cursor-default"
            } ${
              stand.hasRoof
                ? dark
                  ? "bg-sky-500/22 text-sky-300"
                  : "bg-sky-500/18 text-sky-700"
                : "surface-well ink-muted opacity-70"
            }`}
          >
            R
          </button>
          <button
            type="button"
            disabled={!editable}
            aria-pressed={stand.isSeated}
            onClick={() => toggleFlag("isSeated", stand.isSeated)}
            title="S — Ghế ngồi (Seated)"
            className={`w-6 h-5 rounded-md text-[10px] font-extrabold transition flex items-center justify-center ${
              editable ? "cursor-pointer" : "cursor-default"
            } ${
              stand.isSeated
                ? "bg-accent-soft text-accent"
                : "surface-well ink-muted opacity-70"
            }`}
          >
            S
          </button>
          <button
            type="button"
            disabled={!editable}
            aria-pressed={stand.hasTunnel}
            onClick={() => toggleFlag("hasTunnel", stand.hasTunnel)}
            title="T — Đường hầm cầu thủ (Tunnel)"
            className={`w-6 h-5 rounded-md text-[10px] font-extrabold transition flex items-center justify-center ${
              editable ? "cursor-pointer" : "cursor-default"
            } ${
              stand.hasTunnel
                ? dark
                  ? "bg-amber-500/22 text-amber-300"
                  : "bg-amber-500/18 text-amber-700"
                : "surface-well ink-muted opacity-70"
            }`}
          >
            T
          </button>
        </div>

        <span className="text-[9.5px] ink-muted tabular-nums">
          {stand.isSeated ? "Ghế" : "Đứng"}
        </span>
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// Internal Metric Field & Switch
// ---------------------------------------------------------------------------

interface MetricNumberRowProps {
  label: string;
  value: number | undefined;
  unit?: string;
  readOnly: boolean;
  max?: number;
  onChange: (val: number) => void;
}

const MetricNumberRow: React.FC<MetricNumberRowProps> = ({
  label,
  value,
  unit,
  readOnly,
  max = 500_000,
  onChange,
}) => {
  const safeVal = typeof value === "number" && Number.isFinite(value) ? value : 0;
  return (
    <div className="flex items-center justify-between gap-3 py-1">
      <span className="text-[12px] ink-secondary truncate">{label}</span>
      <div className="flex items-center gap-1.5 shrink-0">
        {readOnly ? (
          <span className="h-7 min-w-[92px] px-2.5 rounded-lg surface-well inline-flex items-center justify-end text-[12px] font-semibold ink-primary tabular-nums">
            {safeVal.toLocaleString("en-US")}
          </span>
        ) : (
          <input
            type="text"
            inputMode="numeric"
            value={safeVal.toLocaleString("en-US")}
            aria-label={label}
            onChange={(e) => onChange(parseNonNegativeInt(e.target.value, max))}
            className="h-7 w-[108px] px-2.5 rounded-lg surface-well text-[12px] font-semibold ink-primary text-right tabular-nums outline-none"
          />
        )}
        {unit && (
          <span className="text-[11px] ink-muted w-6 shrink-0">{unit}</span>
        )}
      </div>
    </div>
  );
};

interface TonalSwitchRowProps {
  label: string;
  checked: boolean;
  readOnly: boolean;
  icon: React.ReactNode;
  onChange: (next: boolean) => void;
}

const TonalSwitchRow: React.FC<TonalSwitchRowProps> = ({
  label,
  checked,
  readOnly,
  icon,
  onChange,
}) => (
  <button
    type="button"
    disabled={readOnly}
    aria-pressed={checked}
    onClick={() => !readOnly && onChange(!checked)}
    className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl transition ${
      readOnly ? "cursor-default opacity-80" : "cursor-pointer"
    } ${checked ? "bg-accent-soft" : "surface-well"}`}
  >
    <span className="inline-flex items-center gap-2 text-[12px] font-medium ink-primary">
      <span className={checked ? "text-accent" : "ink-muted"}>{icon}</span>
      <span>{label}</span>
    </span>
    <span
      className={`w-9 h-5 rounded-full p-0.5 transition flex items-center shrink-0 ${
        checked ? "bg-accent justify-end" : "surface-elevated justify-start"
      }`}
    >
      <span className="w-4 h-4 rounded-full bg-white shadow-sm" />
    </span>
  </button>
);

// ---------------------------------------------------------------------------
// Main Component
// ---------------------------------------------------------------------------

export const StadiumStandsVisualizer: React.FC<StadiumStandsVisualizerProps> = ({
  dark,
  stadiumName,
  stadiumUid,
  stands,
  metrics,
  readOnly = false,
  busy = false,
  onUpdateMetric,
  onUpdateStand,
  onApply,
}) => {
  // Normalize 8 stands cleanly so every slot is always present
  const standMap = useMemo(() => {
    const map = new Map<StadiumStandId, StadiumStandData>();
    for (const s of stands) {
      map.set(s.id, s);
    }
    for (const id of ALL_STAND_IDS) {
      if (!map.has(id)) {
        map.set(id, {
          id,
          label: DEFAULT_STAND_LABELS[id],
          capacity: 0,
          hasRoof: false,
          isSeated: true,
          hasTunnel: false,
          editable: false,
        });
      }
    }
    return map;
  }, [stands]);

  const totalStandsCapacity = useMemo(() => {
    let sum = 0;
    for (const s of standMap.values()) {
      sum += Math.max(0, s.capacity || 0);
    }
    return sum;
  }, [standMap]);

  const seatedPct =
    metrics.capacity > 0
      ? clampPercent(Math.round((metrics.seatingCapacity / metrics.capacity) * 100))
      : 0;
  const usedPct =
    metrics.capacity > 0
      ? clampPercent(Math.round((metrics.usedCapacity / metrics.capacity) * 100))
      : 0;

  const decayVal =
    typeof metrics.decay === "number" && Number.isFinite(metrics.decay)
      ? Math.max(0, Math.min(20, metrics.decay))
      : undefined;

  const decayPct =
    decayVal !== undefined ? Math.round((decayVal / 20) * 100) : 0;

  const decayTone =
    decayVal === undefined
      ? "bg-accent"
      : decayVal <= 5
      ? "bg-emerald-500"
      : decayVal <= 12
      ? "bg-amber-400"
      : "bg-rose-500";

  const canEditStand = Boolean(onUpdateStand);

  const renderStand = (id: StadiumStandId, isCorner: boolean) => (
    <StandBlock
      stand={standMap.get(id)!}
      dark={dark}
      isCorner={isCorner}
      readOnly={readOnly}
      canEditStand={canEditStand}
      onUpdateStand={onUpdateStand}
    />
  );

  return (
    <div className="space-y-3.5">
      {/* Header & Legend */}
      <div className="surface-card rounded-2xl p-4 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-accent-soft text-accent flex items-center justify-center shrink-0">
              <Building2 className="w-4.5 h-4.5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-[14.5px] font-bold ink-primary truncate">
                  {stadiumName || "Sân vận động"}
                </h3>
                {stadiumUid !== undefined && stadiumUid > 0 && (
                  <span className="px-2 py-0.5 rounded-full surface-elevated text-[10.5px] font-mono-code ink-muted tabular-nums">
                    #{stadiumUid}
                  </span>
                )}
              </div>
              <p className="text-[11px] ink-muted mt-0.5">
                R = Mái che · S = Ghế ngồi · T = Đường hầm
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {totalStandsCapacity > 0 && (
              <span className="px-2.5 py-1 rounded-full surface-elevated text-[11px] font-semibold ink-secondary tabular-nums">
                Tổng 8 khán đài: {totalStandsCapacity.toLocaleString("en-US")}
              </span>
            )}

            {onApply && (
              <button
                type="button"
                disabled={readOnly || busy}
                onClick={() => void onApply()}
                className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-xl btn-primary text-[12px] cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
              >
                {busy ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                )}
                <span>Áp dụng</span>
              </button>
            )}
          </div>
        </div>

        {/* 8-Stand Top-Down Stadium Bowl Grid */}
        <div className="grid grid-cols-1 md:grid-cols-[minmax(148px,0.92fr)_minmax(260px,1.85fr)_minmax(148px,0.92fr)] gap-2.5 items-stretch">
          {/* Row 1: NW - North - NE */}
          {renderStand("nw", true)}
          {renderStand("north", false)}
          {renderStand("ne", true)}

          {/* Row 2: West - Football Pitch - East */}
          <div className="flex flex-col justify-center">
            {renderStand("west", false)}
          </div>

          {/* Center Green Tonal Football Pitch */}
          <div
            className="relative rounded-2xl overflow-hidden min-h-[190px] flex items-center justify-center select-none"
            style={{
              background:
                "radial-gradient(120% 90% at 50% 50%, #1f5c3e 0%, #15402b 58%, #0d2a1c 100%)",
              boxShadow: dark
                ? "0 16px 34px -14px rgba(0,0,0,0.75), inset 0 1px 0 rgba(255,255,255,0.1)"
                : "0 14px 30px -14px rgba(10,42,26,0.34), inset 0 1px 0 rgba(255,255,255,0.18)",
            }}
          >
            {/* Vertical Mowed Turf Stripes */}
            <div
              className="absolute inset-0 pointer-events-none"
              style={{
                background:
                  "repeating-linear-gradient(90deg, rgba(255,255,255,0.045) 0px, rgba(255,255,255,0.045) 26px, rgba(0,0,0,0.03) 26px, rgba(0,0,0,0.03) 52px)",
              }}
            />

            {/* Crisp Non-Scaling Landscape SVG Pitch Lines */}
            <svg
              viewBox="0 0 220 140"
              preserveAspectRatio="none"
              className="absolute inset-0 w-full h-full opacity-35 pointer-events-none"
            >
              {/* Touchlines */}
              <rect
                x="10"
                y="10"
                width="200"
                height="120"
                fill="none"
                stroke="white"
                strokeWidth="1.2"
                vectorEffect="non-scaling-stroke"
              />
              {/* Halfway Line */}
              <line
                x1="110"
                y1="10"
                x2="110"
                y2="130"
                stroke="white"
                strokeWidth="1.2"
                vectorEffect="non-scaling-stroke"
              />
              {/* Center Circle & Spot */}
              <circle
                cx="110"
                cy="70"
                r="19"
                fill="none"
                stroke="white"
                strokeWidth="1.2"
                vectorEffect="non-scaling-stroke"
              />
              <circle cx="110" cy="70" r="1.8" fill="white" />
              {/* Left Penalty & Goal Box */}
              <rect
                x="10"
                y="34"
                width="32"
                height="72"
                fill="none"
                stroke="white"
                strokeWidth="1.2"
                vectorEffect="non-scaling-stroke"
              />
              <rect
                x="10"
                y="52"
                width="12"
                height="36"
                fill="none"
                stroke="white"
                strokeWidth="1.2"
                vectorEffect="non-scaling-stroke"
              />
              {/* Right Penalty & Goal Box */}
              <rect
                x="178"
                y="34"
                width="32"
                height="72"
                fill="none"
                stroke="white"
                strokeWidth="1.2"
                vectorEffect="non-scaling-stroke"
              />
              <rect
                x="198"
                y="52"
                width="12"
                height="36"
                fill="none"
                stroke="white"
                strokeWidth="1.2"
                vectorEffect="non-scaling-stroke"
              />
              {/* Goals */}
              <rect
                x="5"
                y="59"
                width="5"
                height="22"
                fill="none"
                stroke="white"
                strokeWidth="1"
                vectorEffect="non-scaling-stroke"
              />
              <rect
                x="210"
                y="59"
                width="5"
                height="22"
                fill="none"
                stroke="white"
                strokeWidth="1"
                vectorEffect="non-scaling-stroke"
              />
            </svg>

            {/* Center Pitch HUD Badge */}
            <div className="relative z-10 flex flex-col items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#071810]/72 backdrop-blur-sm text-center">
              <div className="text-[10px] font-bold uppercase tracking-widest text-emerald-300/85">
                Sức chứa sân
              </div>
              <div className="text-[20px] font-extrabold text-white tabular-nums leading-none">
                {metrics.capacity.toLocaleString("en-US")}
              </div>
              <div className="flex items-center gap-2 text-[10.5px] text-emerald-100/80 tabular-nums">
                {metrics.pitchLength && metrics.pitchWidth ? (
                  <span>
                    {metrics.pitchLength}m × {metrics.pitchWidth}m
                  </span>
                ) : (
                  <span>{seatedPct}% ghế ngồi</span>
                )}
                {metrics.covered && (
                  <span className="px-1.5 py-0.5 rounded bg-sky-500/25 text-sky-200 font-semibold">
                    Mái che
                  </span>
                )}
                {metrics.undersoilHeating && (
                  <span className="px-1.5 py-0.5 rounded bg-amber-500/25 text-amber-200 font-semibold">
                    Sưởi sân
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-col justify-center">
            {renderStand("east", false)}
          </div>

          {/* Row 3: SW - South - SE */}
          {renderStand("sw", true)}
          {renderStand("south", false)}
          {renderStand("se", true)}
        </div>
      </div>

      {/* Bottom 2-Column Grid: Left = Capacity, Right = Pitch Dimensions & Decay */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
        {/* Left: Capacity & Roof/Heating */}
        <div className="surface-card rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-accent" />
              <h4 className="text-[12.5px] font-bold uppercase tracking-wider ink-primary">
                Sức chứa (Capacity)
              </h4>
            </div>
            <span className="text-[11px] ink-muted tabular-nums">
              {seatedPct}% ghế · {usedPct}% sử dụng
            </span>
          </div>

          <div className="space-y-1">
            <MetricNumberRow
              label="Sức chứa tối đa (Capacity)"
              value={metrics.capacity}
              readOnly={readOnly}
              onChange={(v) => onUpdateMetric("capacity", v)}
            />
            <MetricNumberRow
              label="Ghế ngồi (Seated)"
              value={metrics.seatingCapacity}
              readOnly={readOnly}
              onChange={(v) => onUpdateMetric("seatingCapacity", v)}
            />
            <MetricNumberRow
              label="Đang sử dụng (Used)"
              value={metrics.usedCapacity}
              readOnly={readOnly}
              onChange={(v) => onUpdateMetric("usedCapacity", v)}
            />
            <MetricNumberRow
              label="Khả năng mở rộng (Expansion)"
              value={metrics.expansionCapacity}
              readOnly={readOnly}
              onChange={(v) => onUpdateMetric("expansionCapacity", v)}
            />
          </div>

          {/* Visual Utilization Meter */}
          <div className="space-y-1.5 pt-1">
            <div className="flex items-center justify-between text-[10.5px] ink-muted">
              <span>Tỉ lệ ghế ngồi</span>
              <span className="font-semibold ink-primary tabular-nums">{seatedPct}%</span>
            </div>
            <div className="h-2 w-full rounded-full surface-well overflow-hidden">
              <div
                className="h-full rounded-full bg-accent transition-all duration-300"
                style={{ width: `${seatedPct}%` }}
              />
            </div>
          </div>

          {/* Covered & Undersoil Heating Toggles */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
            <TonalSwitchRow
              label="Mái che (Covered)"
              checked={metrics.covered}
              readOnly={readOnly}
              icon={<Umbrella className="w-3.5 h-3.5" />}
              onChange={(v) => onUpdateMetric("covered", v)}
            />
            <TonalSwitchRow
              label="Sưởi mặt sân"
              checked={metrics.undersoilHeating}
              readOnly={readOnly}
              icon={<Flame className="w-3.5 h-3.5" />}
              onChange={(v) => onUpdateMetric("undersoilHeating", v)}
            />
          </div>
        </div>

        {/* Right: Pitch Dimensions & Surface Decay */}
        <div className="surface-card rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Ruler className="w-4 h-4 text-accent" />
              <h4 className="text-[12.5px] font-bold uppercase tracking-wider ink-primary">
                Kích thước & Tình trạng mặt sân
              </h4>
            </div>
            {metrics.pitchLength && metrics.pitchWidth && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-accent-soft text-accent text-[10.5px] font-bold tabular-nums">
                <Maximize2 className="w-3 h-3" />
                {metrics.pitchLength} × {metrics.pitchWidth} m
              </span>
            )}
          </div>

          <div className="space-y-1">
            <MetricNumberRow
              label="Chiều dài sân (Pitch Length)"
              value={metrics.pitchLength}
              unit="m"
              max={150}
              readOnly={readOnly}
              onChange={(v) => onUpdateMetric("pitchLength", v)}
            />
            <MetricNumberRow
              label="Chiều rộng sân (Pitch Width)"
              value={metrics.pitchWidth}
              unit="m"
              max={120}
              readOnly={readOnly}
              onChange={(v) => onUpdateMetric("pitchWidth", v)}
            />
            <MetricNumberRow
              label="Chiều dài Quốc tế (Intl Length)"
              value={metrics.intlLength}
              unit="m"
              max={150}
              readOnly={readOnly}
              onChange={(v) => onUpdateMetric("intlLength", v)}
            />
            <MetricNumberRow
              label="Chiều rộng Quốc tế (Intl Width)"
              value={metrics.intlWidth}
              unit="m"
              max={120}
              readOnly={readOnly}
              onChange={(v) => onUpdateMetric("intlWidth", v)}
            />
            <MetricNumberRow
              label="Chiều dài tối thiểu (Min Length)"
              value={metrics.minLength}
              unit="m"
              max={150}
              readOnly={readOnly}
              onChange={(v) => onUpdateMetric("minLength", v)}
            />
            <MetricNumberRow
              label="Độ xuống cấp sân (Decay 0–20)"
              value={metrics.decay}
              unit="/20"
              max={20}
              readOnly={readOnly}
              onChange={(v) => onUpdateMetric("decay", v)}
            />
          </div>

          {/* Surface Decay Visual Bar */}
          {decayVal !== undefined && (
            <div className="pt-1 space-y-1.5">
              <div className="flex items-center justify-between text-[10.5px]">
                <span className="inline-flex items-center gap-1 ink-muted">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  Độ xuống cấp sân vận động
                </span>
                <span className="font-bold ink-primary tabular-nums">
                  {decayVal}/20{" "}
                  <span className="font-normal ink-muted">
                    ({decayVal <= 5 ? "Rất tốt" : decayVal <= 12 ? "Trung bình" : "Xuống cấp"})
                  </span>
                </span>
              </div>
              <div className="h-2 w-full rounded-full surface-well overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${decayTone}`}
                  style={{ width: `${decayPct}%` }}
                />
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
