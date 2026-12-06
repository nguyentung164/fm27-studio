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
  highlightAxisIndex?: number;
  onHoverAxis?: (idx: number) => void;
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
  highlightAxisIndex = -1,
  onHoverAxis,
}) => {
  const uid = useId().replace(/:/g, "");
  const count = axes.length;
  if (count < 3) return null;

  const isCompare = Boolean(compareAxes && compareAxes.length === count);
  const cx = size / 2;
  const cy = size / 2;
  const maxR = isCompare ? size * 0.285 : size * 0.305;
  const labelR = isCompare ? size * 0.415 : maxR * 1.38;
  const tiers = [1, 0.75, 0.5, 0.25];
  const scaleMarks: Array<{ ratio: number; label: string }> = [
    { ratio: 0.25, label: "5" },
    { ratio: 0.5, label: "10" },
    { ratio: 0.75, label: "15" },
    { ratio: 1, label: "20" },
  ];

  const pointAt = (idx: number, ratio: number) => {
    const angle = (Math.PI * 2 * idx) / count - Math.PI / 2;
    return {
      x: cx + Math.cos(angle) * maxR * ratio,
      y: cy + Math.sin(angle) * maxR * ratio,
    };
  };

  const labelPointAt = (idx: number) => {
    const angle = (Math.PI * 2 * idx) / count - Math.PI / 2;
    return {
      x: cx + Math.cos(angle) * labelR,
      y: cy + Math.sin(angle) * labelR,
    };
  };

  const toPoly = (list: RadarAxis[]) =>
    list.map((a, i) => pointAt(i, Math.max(0.06, Math.min(1, a.value / 20))));

  const dataPoints = toPoly(axes);
  const polygonStr = dataPoints.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");

  const comparePoints = isCompare && compareAxes ? toPoly(compareAxes) : null;
  const comparePolyStr = comparePoints
    ? comparePoints.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ")
    : null;

  const axisTiers = axes.map((a) => getTierPalette(Math.max(0, Math.min(1, a.value / 20)), dark));
  const avgRatio =
    axes.reduce((sum, a) => sum + Math.max(0, Math.min(1, a.value / 20)), 0) / count;
  const baseTier = getTierPalette(avgRatio, dark);

  const clipId = `radar-clip-${uid}`;
  const primaryGradId = `radar-pri-${uid}`;
  const compareGradId = `radar-cmp-${uid}`;

  const colAStroke = "rgb(var(--accent-rgb))";
  const colAText = "var(--accent-ink)";
  const colBStroke = dark ? "#38bdf8" : "#0284c7";
  const colBText = dark ? "#38bdf8" : "#0369a1";
  const dotCutout = dark ? "#0f1218" : "#e5e9f1";
  const mutedInk = dark ? "#8c95ab" : "#646d82";

  const shortFontSize = isCompare ? (size >= 220 ? 9.2 : size >= 180 ? 8.5 : 8) : 8.5;
  const scoreFontSize = size >= 220 ? 9.2 : size >= 180 ? 8.4 : 7.6;
  const scaleFontSize = size >= 210 ? 7.5 : 6.8;

  return (
    <div
      className="relative flex items-center justify-center shrink-0 select-none"
      style={{ width: size, height: size }}
    >
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        className="overflow-visible"
        onMouseLeave={onHoverAxis ? () => onHoverAxis(-1) : undefined}
      >
        <defs>
          {isCompare ? (
            <>
              <radialGradient id={primaryGradId} cx="50%" cy="50%" r="58%">
                <stop offset="0%" stopColor={colAStroke} stopOpacity={dark ? 0.14 : 0.12} />
                <stop offset="100%" stopColor={colAStroke} stopOpacity={dark ? 0.38 : 0.3} />
              </radialGradient>
              <radialGradient id={compareGradId} cx="50%" cy="50%" r="58%">
                <stop
                  offset="0%"
                  stopColor={dark ? "#38bdf8" : "#0ea5e9"}
                  stopOpacity={dark ? 0.12 : 0.1}
                />
                <stop
                  offset="100%"
                  stopColor={dark ? "#38bdf8" : "#0ea5e9"}
                  stopOpacity={dark ? 0.34 : 0.26}
                />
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

        {/* Concentric Tonal Backdrop Tiers */}
        {tiers.map((r, tierIdx) => {
          const pts = axes
            .map((_, i) => {
              const p = pointAt(i, r);
              return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
            })
            .join(" ");
          if (isCompare) {
            const altFill =
              tierIdx % 2 === 0
                ? dark
                  ? "rgba(255,255,255,0.03)"
                  : "rgba(15,23,42,0.036)"
                : dark
                ? "rgba(255,255,255,0.012)"
                : "rgba(15,23,42,0.015)";
            const gridStroke =
              r === 1
                ? dark
                  ? "rgba(255,255,255,0.12)"
                  : "rgba(15,23,42,0.13)"
                : dark
                ? "rgba(255,255,255,0.075)"
                : "rgba(15,23,42,0.085)";
            return (
              <polygon
                key={r}
                points={pts}
                fill={altFill}
                stroke={gridStroke}
                strokeWidth={0.9}
              />
            );
          }
          return (
            <polygon
              key={r}
              points={pts}
              fill={dark ? "rgba(255,255,255,0.026)" : "rgba(15,23,42,0.03)"}
              stroke="none"
            />
          );
        })}

        {/* Axis Spokes */}
        {axes.map((_, i) => {
          const outer = pointAt(i, 1);
          const isHighlighted = isCompare && i === highlightAxisIndex;
          return (
            <line
              key={i}
              x1={cx}
              y1={cy}
              x2={outer.x}
              y2={outer.y}
              stroke={
                isHighlighted
                  ? colAStroke
                  : isCompare
                  ? dark
                    ? "rgba(255,255,255,0.085)"
                    : "rgba(15,23,42,0.095)"
                  : dark
                  ? "rgba(255,255,255,0.045)"
                  : "rgba(15,23,42,0.05)"
              }
              strokeOpacity={isHighlighted ? (dark ? 0.85 : 0.78) : 1}
              strokeWidth={isHighlighted ? 1.5 : isCompare ? 0.9 : 0.75}
              style={{ transition: "stroke 0.16s ease, stroke-width 0.16s ease" }}
            />
          );
        })}

        {/* Numeric Scale Marks along Top Vertical Axis (Compare Mode) */}
        {isCompare &&
          scaleMarks.map(({ ratio, label }) => (
            <text
              key={label}
              x={cx + 3.5}
              y={cy - maxR * ratio + 3}
              textAnchor="start"
              fontSize={scaleFontSize}
              fontWeight={600}
              fill={dark ? "rgba(148,163,184,0.58)" : "rgba(71,85,105,0.62)"}
              style={{
                fontFamily: "var(--font-mono)",
                fontVariantNumeric: "tabular-nums",
                pointerEvents: "none",
              }}
            >
              {label}
            </text>
          ))}

        {isCompare ? (
          <>
            {/* Player B Overlay Polygon */}
            {comparePolyStr && (
              <polygon
                points={comparePolyStr}
                fill={`url(#${compareGradId})`}
                stroke={colBStroke}
                strokeWidth={1.8}
                strokeLinejoin="round"
                style={{ transition: "all 0.28s cubic-bezier(0.22, 1, 0.36, 1)" }}
              />
            )}

            {/* Player A Primary Polygon */}
            <polygon
              points={polygonStr}
              fill={`url(#${primaryGradId})`}
              stroke={colAStroke}
              strokeWidth={2}
              strokeLinejoin="round"
              style={{ transition: "all 0.28s cubic-bezier(0.22, 1, 0.36, 1)" }}
            />

            {/* Player B Vertex Dots */}
            {comparePoints &&
              comparePoints.map((p, i) => {
                const isHighlighted = i === highlightAxisIndex;
                return (
                  <g key={`dot-b-${i}`}>
                    {isHighlighted && (
                      <circle
                        cx={p.x}
                        cy={p.y}
                        r={7.4}
                        fill={colBStroke}
                        fillOpacity={0.22}
                        style={{ pointerEvents: "none" }}
                      />
                    )}
                    <circle
                      cx={p.x}
                      cy={p.y}
                      r={isHighlighted ? 4.4 : 2.9}
                      fill={colBStroke}
                      stroke={dotCutout}
                      strokeWidth={isHighlighted ? 1.4 : 1}
                      className={onHoverAxis ? "cursor-pointer" : undefined}
                      onMouseEnter={onHoverAxis ? () => onHoverAxis(i) : undefined}
                      style={{ transition: "r 0.16s ease" }}
                    />
                  </g>
                );
              })}

            {/* Player A Vertex Dots */}
            {dataPoints.map((p, i) => {
              const isHighlighted = i === highlightAxisIndex;
              return (
                <g key={`dot-a-${i}`}>
                  {isHighlighted && (
                    <circle
                      cx={p.x}
                      cy={p.y}
                      r={8.2}
                      fill={colAStroke}
                      fillOpacity={0.24}
                      style={{ pointerEvents: "none" }}
                    />
                  )}
                  <circle
                    cx={p.x}
                    cy={p.y}
                    r={isHighlighted ? 4.8 : 3.2}
                    fill={colAStroke}
                    stroke={dotCutout}
                    strokeWidth={isHighlighted ? 1.5 : 1.1}
                    className={onHoverAxis ? "cursor-pointer" : undefined}
                    onMouseEnter={onHoverAxis ? () => onHoverAxis(i) : undefined}
                    style={{ transition: "r 0.16s ease" }}
                  />
                </g>
              );
            })}

            {/* Wide Invisible Spoke Hit-Targets for Smooth Hovering */}
            {onHoverAxis &&
              axes.map((_, i) => {
                const inner = pointAt(i, 0.18);
                const outer = pointAt(i, 1.12);
                return (
                  <line
                    key={`hit-${i}`}
                    x1={inner.x}
                    y1={inner.y}
                    x2={outer.x}
                    y2={outer.y}
                    stroke="transparent"
                    strokeWidth={16}
                    className="cursor-pointer"
                    onMouseEnter={() => onHoverAxis(i)}
                  />
                );
              })}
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

        {/* Axis Labels + Values */}
        {axes.map((a, i) => {
          const lp = labelPointAt(i);
          const isHighlighted = isCompare && i === highlightAxisIndex;

          if (isCompare && compareAxes) {
            const b = compareAxes[i];
            const diff = a.value - b.value;
            const aWins = diff > 0.05;
            const bWins = diff < -0.05;
            return (
              <g
                key={a.short}
                transform={`translate(${lp.x.toFixed(1)}, ${lp.y.toFixed(1)})`}
                className={onHoverAxis ? "cursor-pointer" : undefined}
                onMouseEnter={onHoverAxis ? () => onHoverAxis(i) : undefined}
                onMouseLeave={onHoverAxis ? () => onHoverAxis(-1) : undefined}
              >
                {isHighlighted && (
                  <rect
                    x={-33}
                    y={-13.5}
                    width={66}
                    height={27}
                    rx={7}
                    fill={dark ? "rgba(255,255,255,0.075)" : "rgba(15,23,42,0.065)"}
                  />
                )}
                {onHoverAxis && (
                  <rect x={-34} y={-15} width={68} height={30} fill="transparent" />
                )}
                <text
                  textAnchor="middle"
                  dy="-3"
                  fontSize={shortFontSize}
                  fontWeight={isHighlighted ? 800 : 700}
                  letterSpacing="0.07em"
                  fill={isHighlighted ? colAText : dark ? "#94a3b8" : "#475569"}
                >
                  {a.short}
                </text>
                <text
                  textAnchor="middle"
                  dy="9.5"
                  fontSize={scoreFontSize}
                  fontWeight={700}
                  letterSpacing="-0.02em"
                  style={{
                    fontFamily: "var(--font-mono)",
                    fontVariantNumeric: "tabular-nums",
                  }}
                >
                  <tspan fill={colAText} fillOpacity={bWins ? 0.72 : 1}>
                    {a.value.toFixed(1)}
                  </tspan>
                  <tspan fill={mutedInk} fillOpacity={0.6}>
                    {" / "}
                  </tspan>
                  <tspan fill={colBText} fillOpacity={aWins ? 0.72 : 1}>
                    {b.value.toFixed(1)}
                  </tspan>
                </text>
              </g>
            );
          }

          return (
            <g key={a.short} transform={`translate(${lp.x}, ${lp.y})`}>
              <text
                textAnchor="middle"
                dy="-2.5"
                fontSize="8.5"
                fontWeight="700"
                letterSpacing="0.06em"
                fill={mutedInk}
              >
                {a.short}
              </text>
              <text
                textAnchor="middle"
                dy="9"
                fontSize="10"
                fontWeight="700"
                fill={axisTiers[i].text}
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
