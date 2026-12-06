import React from "react";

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
  const count = axes.length;
  if (count < 3) return null;

  const cx = size / 2;
  const cy = size / 2;
  const maxR = size * 0.305;
  const rings = [0.25, 0.5, 0.75, 1];

  const pointAt = (idx: number, ratio: number) => {
    const angle = (Math.PI * 2 * idx) / count - Math.PI / 2;
    return {
      x: cx + Math.cos(angle) * maxR * ratio,
      y: cy + Math.sin(angle) * maxR * ratio,
    };
  };

  const toPoly = (list: RadarAxis[]) =>
    list.map((a, i) => pointAt(i, Math.max(0.05, Math.min(1, a.value / 20))));

  const dataPoints = toPoly(axes);
  const polygonStr = dataPoints.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");

  const comparePoints = compareAxes && compareAxes.length === count ? toPoly(compareAxes) : null;
  const comparePolyStr = comparePoints
    ? comparePoints.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ")
    : null;

  const vertexFill = dark ? "#1a1e28" : "#ffffff";

  return (
    <div className="relative flex items-center justify-center shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="overflow-visible">
        {/* Soft Tonal Concentric Rings */}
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
              fill={r === 1 ? (dark ? "rgba(255,255,255,0.02)" : "rgba(15,23,42,0.02)") : "none"}
              stroke={dark ? "rgba(255,255,255,0.075)" : "rgba(15,23,42,0.08)"}
              strokeWidth={r === 1 ? 1 : 0.75}
            />
          );
        })}

        {/* Subtle Radial Spokes */}
        {axes.map((_, i) => {
          const outer = pointAt(i, 1);
          return (
            <line
              key={i}
              x1={cx}
              y1={cy}
              x2={outer.x}
              y2={outer.y}
              stroke={dark ? "rgba(255,255,255,0.06)" : "rgba(15,23,42,0.065)"}
              strokeWidth={0.75}
            />
          );
        })}

        {/* Optional Comparison Overlay Polygon */}
        {comparePolyStr && comparePoints && (
          <>
            <polygon
              points={comparePolyStr}
              fill="rgba(56, 189, 248, 0.16)"
              stroke="#38bdf8"
              strokeWidth={1.75}
              strokeLinejoin="round"
              style={{ transition: "all 0.3s cubic-bezier(0.22, 1, 0.36, 1)" }}
            />
            {comparePoints.map((p, i) => (
              <circle
                key={`cmp-${i}`}
                cx={p.x}
                cy={p.y}
                r={2.5}
                fill={vertexFill}
                stroke="#38bdf8"
                strokeWidth={1.75}
              />
            ))}
          </>
        )}

        {/* Primary Accent Polygon */}
        <polygon
          points={polygonStr}
          fill="rgba(var(--accent-rgb), 0.2)"
          stroke="var(--accent)"
          strokeWidth={1.9}
          strokeLinejoin="round"
          style={{ transition: "all 0.3s cubic-bezier(0.22, 1, 0.36, 1)" }}
        />

        {/* Vertex Dots */}
        {dataPoints.map((p, i) => (
          <circle
            key={i}
            cx={p.x}
            cy={p.y}
            r={2.7}
            fill={vertexFill}
            stroke="var(--accent)"
            strokeWidth={1.8}
          />
        ))}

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
