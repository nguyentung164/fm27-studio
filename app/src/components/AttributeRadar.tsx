import React, { useId } from "react";

export interface RadarAxis {
  label: string;
  short: string;
  value: number; // 0..20
}

interface AttributeRadarProps {
  axes: RadarAxis[];
  compareAxes?: RadarAxis[];
  size?: number;
  dark: boolean;
}

export const AttributeRadar: React.FC<AttributeRadarProps> = ({
  axes,
  compareAxes,
  size = 176,
  dark,
}) => {
  const uid = useId().replace(/:/g, "");
  const count = axes.length;
  if (count < 3) return null;

  const cx = size / 2;
  const cy = size / 2;
  const maxR = size * 0.305;
  const rings = [1, 0.75, 0.5, 0.25];

  const pointAt = (idx: number, ratio: number) => {
    const angle = (Math.PI * 2 * idx) / count - Math.PI / 2;
    return {
      x: cx + Math.cos(angle) * maxR * ratio,
      y: cy + Math.sin(angle) * maxR * ratio,
    };
  };

  const toPoly = (list: RadarAxis[]) =>
    list.map((a, i) => pointAt(i, Math.max(0.06, Math.min(1, a.value / 20))));

  const dataPoints = toPoly(axes);
  const polygonStr = dataPoints.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");

  const comparePoints = compareAxes && compareAxes.length === count ? toPoly(compareAxes) : null;
  const comparePolyStr = comparePoints
    ? comparePoints.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ")
    : null;

  const primaryGradId = `radar-pri-${uid}`;
  const compareGradId = `radar-cmp-${uid}`;

  return (
    <div className="relative flex items-center justify-center shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="overflow-visible">
        <defs>
          <radialGradient id={primaryGradId} cx="50%" cy="50%" r="55%">
            <stop offset="0%" stopColor="rgb(var(--accent-rgb))" stopOpacity={dark ? 0.22 : 0.18} />
            <stop offset="100%" stopColor="rgb(var(--accent-rgb))" stopOpacity={dark ? 0.52 : 0.44} />
          </radialGradient>
          <radialGradient id={compareGradId} cx="50%" cy="50%" r="55%">
            <stop offset="0%" stopColor={dark ? "#38bdf8" : "#0ea5e9"} stopOpacity={dark ? 0.18 : 0.16} />
            <stop offset="100%" stopColor={dark ? "#38bdf8" : "#0ea5e9"} stopOpacity={dark ? 0.46 : 0.38} />
          </radialGradient>
        </defs>

        {/* Borderless Stepped Tonal Backdrop Tiers */}
        {rings.map((r) => {
          const pts = axes
            .map((_, i) => {
              const p = pointAt(i, r);
              return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
            })
            .join(" ");
          return (
            <polygon
              key={r}
              points={pts}
              fill={dark ? "rgba(255,255,255,0.026)" : "rgba(15,23,42,0.03)"}
              stroke="none"
            />
          );
        })}

        {/* Whisper-Light Axis Guides */}
        {axes.map((_, i) => {
          const outer = pointAt(i, 1);
          return (
            <line
              key={i}
              x1={cx}
              y1={cy}
              x2={outer.x}
              y2={outer.y}
              stroke={dark ? "rgba(255,255,255,0.045)" : "rgba(15,23,42,0.05)"}
              strokeWidth={0.75}
            />
          );
        })}

        {/* Optional Comparison Overlay Polygon (Pure Borderless & Dotless Fill) */}
        {comparePolyStr && (
          <polygon
            points={comparePolyStr}
            fill={`url(#${compareGradId})`}
            stroke="none"
            style={{ transition: "all 0.3s cubic-bezier(0.22, 1, 0.36, 1)" }}
          />
        )}

        {/* Primary Accent Polygon (Pure Borderless & Dotless Fill) */}
        <polygon
          points={polygonStr}
          fill={`url(#${primaryGradId})`}
          stroke="none"
          style={{ transition: "all 0.3s cubic-bezier(0.22, 1, 0.36, 1)" }}
        />

        {/* Clean Axis Labels + Values */}
        {axes.map((a, i) => {
          const lp = pointAt(i, 1.38);
          return (
            <g key={a.short} transform={`translate(${lp.x}, ${lp.y})`}>
              <text
                textAnchor="middle"
                dy="-2.5"
                fontSize="8.5"
                fontWeight="700"
                letterSpacing="0.06em"
                fill={dark ? "#8c95ab" : "#646d82"}
              >
                {a.short}
              </text>
              <text
                textAnchor="middle"
                dy="9"
                fontSize="10"
                fontWeight="700"
                fill={dark ? "#f2f4f8" : "#141720"}
                style={{ fontVariantNumeric: "tabular-nums" }}
              >
                {a.value.toFixed(1)}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
};
