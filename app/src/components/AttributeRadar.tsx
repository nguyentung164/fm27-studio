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

function getTierPalette(ratio: number, dark: boolean): { fill: string; text: string } {
  if (ratio >= 0.8) {
    return {
      fill: dark ? "#22d36b" : "#16a34a",
      text: dark ? "#3ce682" : "#15803d",
    };
  }
  if (ratio >= 0.65) {
    return {
      fill: dark ? "#38bdf8" : "#0284c7",
      text: dark ? "#5cd0ff" : "#0369a1",
    };
  }
  if (ratio >= 0.45) {
    return {
      fill: dark ? "#f4b731" : "#d97706",
      text: dark ? "#f8c64e" : "#b45309",
    };
  }
  return {
    fill: dark ? "#8692a6" : "#64748b",
    text: dark ? "#9ca7bb" : "#475569",
  };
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

  const isCompare = Boolean(comparePolyStr);
  const axisTiers = axes.map((a) => getTierPalette(Math.max(0, Math.min(1, a.value / 20)), dark));
  const avgRatio =
    axes.reduce((sum, a) => sum + Math.max(0, Math.min(1, a.value / 20)), 0) / count;
  const baseTier = getTierPalette(avgRatio, dark);

  const clipId = `radar-clip-${uid}`;
  const primaryGradId = `radar-pri-${uid}`;
  const compareGradId = `radar-cmp-${uid}`;

  return (
    <div className="relative flex items-center justify-center shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="overflow-visible">
        <defs>
          {isCompare ? (
            <>
              <radialGradient id={primaryGradId} cx="50%" cy="50%" r="55%">
                <stop offset="0%" stopColor="rgb(var(--accent-rgb))" stopOpacity={dark ? 0.22 : 0.18} />
                <stop offset="100%" stopColor="rgb(var(--accent-rgb))" stopOpacity={dark ? 0.52 : 0.44} />
              </radialGradient>
              <radialGradient id={compareGradId} cx="50%" cy="50%" r="55%">
                <stop offset="0%" stopColor={dark ? "#38bdf8" : "#0ea5e9"} stopOpacity={dark ? 0.18 : 0.16} />
                <stop offset="100%" stopColor={dark ? "#38bdf8" : "#0ea5e9"} stopOpacity={dark ? 0.46 : 0.38} />
              </radialGradient>
            </>
          ) : (
            <>
              <clipPath id={clipId}>
                <polygon points={polygonStr} />
              </clipPath>
              {dataPoints.map((p, i) => (
                <radialGradient
                  key={i}
                  id={`radar-ax-${uid}-${i}`}
                  gradientUnits="userSpaceOnUse"
                  cx={p.x}
                  cy={p.y}
                  r={maxR * 1.18}
                >
                  <stop offset="0%" stopColor={axisTiers[i].fill} stopOpacity={dark ? 0.78 : 0.68} />
                  <stop offset="48%" stopColor={axisTiers[i].fill} stopOpacity={dark ? 0.34 : 0.28} />
                  <stop offset="100%" stopColor={axisTiers[i].fill} stopOpacity={0} />
                </radialGradient>
              ))}
            </>
          )}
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

        {isCompare ? (
          <>
            {/* Comparison Overlay Polygon (Pure Borderless & Dotless Fill) */}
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
          </>
        ) : (
          /* Directional Multi-Color Stat-Tier Mesh Gradient Clipped to Polygon */
          <g clipPath={`url(#${clipId})`}>
            <polygon
              points={polygonStr}
              fill={baseTier.fill}
              fillOpacity={dark ? 0.14 : 0.1}
              stroke="none"
            />
            {dataPoints.map((_, i) => (
              <rect
                key={i}
                x={0}
                y={0}
                width={size}
                height={size}
                fill={`url(#radar-ax-${uid}-${i})`}
              />
            ))}
          </g>
        )}

        {/* Clean Axis Labels + Tier-Tinted Values */}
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
                fill={isCompare ? (dark ? "#f2f4f8" : "#141720") : axisTiers[i].text}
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
