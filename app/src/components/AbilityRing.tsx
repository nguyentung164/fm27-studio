import React from "react";

interface AbilityRingProps {
  value: number;
  max?: number;
  label: string;
  sublabel?: string;
  color: "accent" | "sky" | "amber" | "violet";
  size?: number;
  dark: boolean;
}

const STROKE_MAP = {
  accent: "var(--accent)",
  sky: "#38bdf8",
  amber: "#f4b731",
  violet: "#a78bfa",
};

export const AbilityRing: React.FC<AbilityRingProps> = ({
  value,
  max = 200,
  label,
  sublabel,
  color,
  size = 78,
  dark,
}) => {
  const strokeWidth = 5.5;
  const center = size / 2;
  const r = (size - strokeWidth * 2) / 2;
  const circ = 2 * Math.PI * r;

  // Handle FM negative dynamic PA (-1..-10) cleanly
  const isDynamicPa = value < 0 && value >= -10;
  const effectiveVal = isDynamicPa ? 100 + Math.abs(value) * 10 : Math.max(0, value);
  const pct = Math.max(0, Math.min(1, max > 0 ? effectiveVal / max : 0));
  const dash = circ * pct;

  const displayText = isDynamicPa
    ? `${value}`
    : value > 999
    ? `${(value / 1000).toFixed(1)}k`
    : `${value}`;

  return (
    <div className="flex flex-col items-center gap-1.5">
      <div className="relative flex items-center justify-center" style={{ width: size, height: size }}>
        <svg width={size} height={size}>
          <circle
            cx={center}
            cy={center}
            r={r}
            fill="none"
            stroke={dark ? "rgba(255,255,255,0.065)" : "rgba(15,23,42,0.07)"}
            strokeWidth={strokeWidth}
          />
          <circle
            cx={center}
            cy={center}
            r={r}
            fill="none"
            stroke={STROKE_MAP[color]}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={`${dash} ${circ}`}
            transform={`rotate(-90 ${center} ${center})`}
            style={{ transition: "stroke-dasharray 0.55s cubic-bezier(0.22, 1, 0.36, 1)" }}
          />
        </svg>

        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-[18px] leading-none font-bold tracking-tight tabular-nums ink-primary">
            {displayText}
          </span>
          {sublabel && (
            <span className="text-[9.5px] font-medium mt-0.5 tabular-nums ink-muted">
              {sublabel}
            </span>
          )}
        </div>
      </div>

      <span className="text-[11px] font-medium ink-secondary">{label}</span>
    </div>
  );
};
