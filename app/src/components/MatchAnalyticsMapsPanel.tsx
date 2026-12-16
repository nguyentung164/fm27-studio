import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Award,
  BarChart3,
  Crosshair,
  Flame,
  Layers,
  Loader2,
  MapPin,
  Radar,
  RefreshCw,
  Share2,
  Sparkles,
  Target,
  TrendingUp,
  Triangle,
  Users,
  WifiOff,
  X,
} from "lucide-react";
import { ClubCrest, GameAvatar } from "./GameAvatar";
import { AppSelect, type AppSelectOption } from "./ui/AppSelect";
import {
  buildFallbackMomentumSeries,
  computeActionZoneDominance,
  computePassNetworkLayout,
  computePlayerActivitySummary,
  computeShotEfficiencySummary,
  shortPlayerName,
  type LayoutPassNode,
  type MatchAnalyticsMapsResponse,
  type MatchClinicalRating,
  type MatchHeatMapPlayer,
  type MatchMapsSide,
  type MatchMapsSideRequest,
  type MatchMomentumPoint,
  type PassNetworkLayoutResult,
  type ShotEfficiencySummary,
} from "../utils/matchMaps";

export interface MatchAnalyticsMapsPanelProps {
  dark: boolean;
  connected: boolean;
  onLoadMaps: (
    side?: MatchMapsSideRequest
  ) => Promise<MatchAnalyticsMapsResponse>;
  onOpenEntity?: (refKey: string, name: string, uid?: number) => void;
  onToast?: (
    title: string,
    detail?: string,
    tone?: "success" | "error" | "info" | "warning"
  ) => void;
}

type ViewSideMode = "home" | "away" | "compare";
type SectionTab = "all" | "pass" | "shot" | "zones" | "heat_momentum";

const SECTION_TABS: ReadonlyArray<{
  id: SectionTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: "all", label: "Toàn cảnh", icon: Layers },
  { id: "pass", label: "Pass Map", icon: Share2 },
  { id: "shot", label: "Shot Map & xG", icon: Target },
  { id: "zones", label: "Action Zones", icon: BarChart3 },
  { id: "heat_momentum", label: "Heat & Momentum", icon: Flame },
];

function passPctColor(pct: number): string {
  if (pct >= 88) return "#22d36b";
  if (pct >= 80) return "#38bdf8";
  if (pct >= 72) return "#f59e0b";
  return "#fb7185";
}

function clinicalBadgeClass(rating: MatchClinicalRating, dark: boolean): string {
  switch (rating) {
    case "clinical":
      return dark
        ? "bg-emerald-500/20 text-emerald-300"
        : "bg-emerald-500/15 text-emerald-700";
    case "sharp":
      return dark
        ? "bg-sky-500/20 text-sky-300"
        : "bg-sky-500/15 text-sky-700";
    case "wasteful":
      return dark
        ? "bg-rose-500/20 text-rose-300"
        : "bg-rose-500/15 text-rose-700";
    case "average":
      return dark
        ? "bg-amber-500/20 text-amber-300"
        : "bg-amber-500/15 text-amber-700";
    default:
      return "surface-elevated ink-muted";
  }
}

function heatCellColor(intensity: number, dark: boolean): string {
  const t = Math.max(0, Math.min(100, intensity)) / 100;
  if (t < 0.28) {
    const alpha = (dark ? 0.12 : 0.14) + t * 0.45;
    return `rgba(56, 189, 248, ${alpha.toFixed(2)})`;
  }
  if (t < 0.56) {
    const alpha = (dark ? 0.24 : 0.26) + (t - 0.28) * 0.85;
    return `rgba(34, 211, 107, ${alpha.toFixed(2)})`;
  }
  if (t < 0.78) {
    const alpha = (dark ? 0.36 : 0.38) + (t - 0.56) * 1.1;
    return `rgba(245, 158, 11, ${alpha.toFixed(2)})`;
  }
  const alpha = (dark ? 0.48 : 0.5) + (t - 0.78) * 1.3;
  return `rgba(244, 63, 94, ${Math.min(0.84, alpha).toFixed(2)})`;
}

function fmtSigned(val: number, decimals = 2): string {
  const abs = Math.abs(val).toFixed(decimals);
  if (val > 0.004) return `+${abs}`;
  if (val < -0.004) return `-${abs}`;
  return (0).toFixed(decimals);
}

// ==================== Sub-visual: Interactive 2D Pass Network SVG ====================

interface PassNetworkPitchProps {
  dark: boolean;
  title: string;
  teamColor: string;
  layout: PassNetworkLayoutResult;
  selectedNodeId: string | null;
  hoveredNodeId: string | null;
  onSelectNode: (id: string | null) => void;
  onHoverNode: (id: string | null) => void;
  compact?: boolean;
}

const PassNetworkPitch: React.FC<PassNetworkPitchProps> = ({
  dark,
  title,
  teamColor,
  layout,
  selectedNodeId,
  hoveredNodeId,
  onSelectNode,
  onHoverNode,
  compact = false,
}) => {
  const pitchBg = dark ? "#10241b" : "#ddf0e4";
  const pitchStripe = dark ? "rgba(255,255,255,0.025)" : "rgba(16,185,129,0.08)";
  const pitchLine = dark ? "rgba(255,255,255,0.22)" : "rgba(15,23,42,0.24)";
  const focusId = hoveredNodeId || selectedNodeId;
  const glowFilterId = useMemo(
    () => `passGlow_${title.replace(/[^a-zA-Z0-9]/g, "")}_${compact ? "c" : "f"}`,
    [title, compact]
  );

  const focusedPartners = useMemo(() => {
    if (!focusId) return new Set<string>();
    const set = new Set<string>([focusId]);
    for (const l of layout.links) {
      if (l.from === focusId) set.add(l.to);
      else if (l.to === focusId) set.add(l.from);
    }
    return set;
  }, [focusId, layout.links]);

  const mapX = (px: number) => 26 + (px / 100) * 548;
  const mapY = (py: number) => 22 + (py / 100) * 326;

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span
            className="w-2.5 h-2.5 rounded-full shrink-0"
            style={{ backgroundColor: teamColor }}
          />
          <span className="text-[12.5px] font-bold ink-primary">{title}</span>
          <span className="px-2 py-0.5 rounded-lg text-[10.5px] font-bold surface-elevated ink-secondary tabular-nums">
            {layout.teamCompletionPct.toFixed(1)}% chính xác
          </span>
          {layout.usedFallbackCoords && (
            <span className="px-2 py-0.5 rounded-lg text-[10px] font-semibold surface-elevated ink-muted">
              Bố trí theo đội hình
            </span>
          )}
        </div>
        <span className="text-[10.5px] ink-muted tabular-nums">
          Tuyến TB: {layout.averageLineHeight}% sân · {layout.links.length} kết nối
        </span>
      </div>

      {layout.nodes.length === 0 ? (
        <div className="rounded-2xl surface-well py-12 px-4 text-center text-[12px] ink-muted">
          Chưa có dữ liệu Pass Map cho đội này ở trận đấu gần nhất.
        </div>
      ) : (
        <div className="rounded-2xl overflow-hidden surface-well p-2">
          <svg
            viewBox="0 0 600 370"
            className={`w-full ${compact ? "h-[250px]" : "h-[310px] sm:h-[360px]"} select-none rounded-xl`}
            role="img"
            aria-label={`Pass Map ${title}`}
          >
            <defs>
              <filter id={glowFilterId} x="-30%" y="-30%" width="160%" height="160%">
                <feGaussianBlur stdDeviation="2.6" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>

            {/* Pitch grass + mowing stripes */}
            <rect x="0" y="0" width="600" height="370" rx="14" fill={pitchBg} />
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <rect
                key={`stripe_${i}`}
                x={26 + i * (548 / 6)}
                y={22}
                width={548 / 12}
                height={326}
                fill={pitchStripe}
              />
            ))}

            {/* Pitch markings */}
            <rect x="26" y="22" width="548" height="326" fill="none" stroke={pitchLine} strokeWidth="1.6" />
            <line x1="300" y1="22" x2="300" y2="348" stroke={pitchLine} strokeWidth="1.4" />
            <circle cx="300" cy="185" r="46" fill="none" stroke={pitchLine} strokeWidth="1.4" />
            <circle cx="300" cy="185" r="2.6" fill={pitchLine} />
            {/* Left penalty & 6-yard */}
            <rect x="26" y="88" width="84" height="194" fill="none" stroke={pitchLine} strokeWidth="1.4" />
            <rect x="26" y="136" width="30" height="98" fill="none" stroke={pitchLine} strokeWidth="1.3" />
            <path d="M 110 144 A 46 46 0 0 1 110 226" fill="none" stroke={pitchLine} strokeWidth="1.3" />
            {/* Right penalty & 6-yard */}
            <rect x="490" y="88" width="84" height="194" fill="none" stroke={pitchLine} strokeWidth="1.4" />
            <rect x="544" y="136" width="30" height="98" fill="none" stroke={pitchLine} strokeWidth="1.3" />
            <path d="M 490 144 A 46 46 0 0 0 490 226" fill="none" stroke={pitchLine} strokeWidth="1.3" />

            {/* Average team line height marker */}
            <line
              x1={mapX(layout.averageLineHeight)}
              y1="22"
              x2={mapX(layout.averageLineHeight)}
              y2="348"
              stroke={teamColor}
              strokeOpacity="0.28"
              strokeDasharray="5 5"
              strokeWidth="1.4"
            />

            {/* Attacking direction label */}
            <text
              x="566"
              y="362"
              textAnchor="end"
              fill={dark ? "rgba(255,255,255,0.45)" : "rgba(15,23,42,0.45)"}
              fontSize="10"
              fontWeight="600"
            >
              Hướng tấn công →
            </text>

            {/* Passing links */}
            {layout.links.map((lnk) => {
              const isConnected =
                !focusId || lnk.from === focusId || lnk.to === focusId;
              const isHighWeight = lnk.strengthRatio >= 0.62;
              const x1 = mapX(lnk.x1);
              const y1 = mapY(lnk.y1);
              const x2 = mapX(lnk.x2);
              const y2 = mapY(lnk.y2);
              const mx = (x1 + x2) / 2;
              const my = (y1 + y2) / 2;

              return (
                <g key={`${lnk.from}_${lnk.to}`}>
                  <line
                    x1={x1}
                    y1={y1}
                    x2={x2}
                    y2={y2}
                    stroke={teamColor}
                    strokeWidth={lnk.thickness}
                    strokeLinecap="round"
                    strokeOpacity={
                      isConnected
                        ? 0.28 + lnk.strengthRatio * 0.62
                        : 0.08
                    }
                    filter={
                      isConnected && isHighWeight
                        ? `url(#${glowFilterId})`
                        : undefined
                    }
                  />
                  {focusId && isConnected && (
                    <g>
                      <rect
                        x={mx - 12}
                        y={my - 8}
                        width="24"
                        height="16"
                        rx="6"
                        fill={dark ? "#0f172a" : "#ffffff"}
                        fillOpacity="0.9"
                      />
                      <text
                        x={mx}
                        y={my + 3.5}
                        textAnchor="middle"
                        fill={dark ? "#f8fafc" : "#0f172a"}
                        fontSize="9.5"
                        fontWeight="800"
                      >
                        {lnk.count}
                      </text>
                    </g>
                  )}
                </g>
              );
            })}

            {/* Player nodes */}
            {layout.nodes.map((node) => {
              const cx = mapX(node.layoutX);
              const cy = mapY(node.layoutY);
              const isFocused = focusId === node.id;
              const isRelated = !focusId || focusedPartners.has(node.id);
              const ringColor =
                node.completionPct > 0
                  ? passPctColor(node.completionPct)
                  : teamColor;

              return (
                <g
                  key={node.id}
                  className="cursor-pointer"
                  opacity={isRelated ? 1 : 0.3}
                  onMouseEnter={() => onHoverNode(node.id)}
                  onMouseLeave={() => onHoverNode(null)}
                  onClick={() =>
                    onSelectNode(selectedNodeId === node.id ? null : node.id)
                  }
                >
                  {/* Hub or Isolated outer halo */}
                  {(node.isHub || node.isIsolated || isFocused) && (
                    <circle
                      cx={cx}
                      cy={cy}
                      r={node.radius + (isFocused ? 6 : 4.5)}
                      fill={node.isIsolated ? "#fb7185" : ringColor}
                      fillOpacity={isFocused ? 0.34 : 0.2}
                    />
                  )}
                  <circle
                    cx={cx}
                    cy={cy}
                    r={node.radius}
                    fill={dark ? "#171c26" : "#ffffff"}
                    stroke={node.isIsolated ? "#fb7185" : ringColor}
                    strokeWidth={isFocused || node.isHub ? 3 : 2.2}
                  />
                  <text
                    x={cx}
                    y={cy + 3.5}
                    textAnchor="middle"
                    fill={dark ? "#f8fafc" : "#0f172a"}
                    fontSize={node.radius >= 15 ? "11" : "9.5"}
                    fontWeight="800"
                  >
                    {node.squadNumber > 0
                      ? node.squadNumber
                      : (node.position || "?").slice(0, 3)}
                  </text>
                  {/* Surname label pill */}
                  <rect
                    x={cx - 34}
                    y={cy + node.radius + 3}
                    width="68"
                    height="15"
                    rx="5"
                    fill={dark ? "rgba(15,18,24,0.84)" : "rgba(255,255,255,0.88)"}
                  />
                  <text
                    x={cx}
                    y={cy + node.radius + 13.5}
                    textAnchor="middle"
                    fill={dark ? "#e2e8f0" : "#1e293b"}
                    fontSize="9.5"
                    fontWeight="700"
                  >
                    {shortPlayerName(node.name)}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      )}
    </div>
  );
};

// ==================== Sub-visual: Shot Map Pitch & Breakdown ====================

interface ShotMapSectionCardProps {
  dark: boolean;
  title: string;
  accentColor: string;
  summary: ShotEfficiencySummary;
  liveText?: string;
}

const ShotMapSectionCard: React.FC<ShotMapSectionCardProps> = ({
  dark,
  title,
  accentColor,
  summary,
  liveText,
}) => {
  const [hoveredZone, setHoveredZone] = useState<string | null>(null);
  const pitchBg = dark ? "#10241b" : "#ddf0e4";
  const pitchStripe = dark ? "rgba(255,255,255,0.025)" : "rgba(16,185,129,0.08)";
  const pitchLine = dark ? "rgba(255,255,255,0.24)" : "rgba(15,23,42,0.24)";

  const totalOutcomes = Math.max(
    1,
    summary.goals + summary.shotsSaved + summary.shotsBlocked + summary.shotsMissed
  );

  return (
    <div className="surface-card rounded-2xl p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-[13px] font-bold ink-primary flex items-center gap-2">
            <Target className="w-4 h-4 text-accent" />
            {title}
          </h3>
          <p className="text-[11.5px] ink-muted mt-0.5">{summary.verdictVi}</p>
        </div>
        <span
          className={`px-2.5 py-1 rounded-xl text-[11px] font-bold ${clinicalBadgeClass(
            summary.clinicalRating,
            dark
          )}`}
        >
          {summary.clinicalLabelVi}
        </span>
      </div>

      {/* Half-pitch SVG Shot Zones */}
      <div className="rounded-2xl overflow-hidden surface-well p-2">
        <svg
          viewBox="0 0 420 270"
          className="w-full h-[225px] sm:h-[250px] select-none rounded-xl"
          role="img"
          aria-label={`Shot Map ${title}`}
        >
          <rect x="0" y="0" width="420" height="270" rx="12" fill={pitchBg} />
          {[0, 1, 2, 3, 4].map((i) => (
            <rect
              key={`s_stripe_${i}`}
              x={i * 84}
              y={0}
              width={42}
              height={270}
              fill={pitchStripe}
            />
          ))}
          {/* Half pitch boundary: top y=18 is goal line, bottom y=256 is halfway */}
          <rect x="20" y="18" width="380" height="238" fill="none" stroke={pitchLine} strokeWidth="1.6" />
          <rect x="180" y="10" width="60" height="8" fill="none" stroke={pitchLine} strokeWidth="2" />
          <rect x="148" y="18" width="124" height="36" fill="none" stroke={pitchLine} strokeWidth="1.4" />
          <rect x="94" y="18" width="232" height="104" fill="none" stroke={pitchLine} strokeWidth="1.6" />
          <circle cx="210" cy="88" r="2.6" fill={pitchLine} />
          <path d="M 164 122 A 54 54 0 0 0 256 122" fill="none" stroke={pitchLine} strokeWidth="1.4" />
          <path d="M 156 256 A 54 54 0 0 1 264 256" fill="none" stroke={pitchLine} strokeWidth="1.4" />

          {/* Pass 1: Shot zone circles */}
          {summary.zones.map((z, idx) => {
            const cx = 20 + (z.x / 100) * 380;
            const cy = 18 + ((100 - Math.max(52, Math.min(98, z.y))) / 48) * 238;
            const r = 16 + Math.sqrt(Math.max(1, z.sharePct)) * 3.1;
            const isHover = hoveredZone === `${z.zone}_${idx}`;
            return (
              <g
                key={`${z.zone}_${idx}`}
                className="cursor-pointer"
                onMouseEnter={() => setHoveredZone(`${z.zone}_${idx}`)}
                onMouseLeave={() => setHoveredZone(null)}
              >
                <circle
                  cx={cx}
                  cy={cy}
                  r={r + (isHover ? 6 : 3)}
                  fill={accentColor}
                  fillOpacity={isHover ? 0.34 : 0.18}
                />
                <circle
                  cx={cx}
                  cy={cy}
                  r={r}
                  fill={accentColor}
                  fillOpacity={isHover ? 0.85 : 0.68}
                  stroke="#ffffff"
                  strokeOpacity="0.65"
                  strokeWidth={isHover ? 2 : 1.2}
                />
                <text
                  x={cx}
                  y={cy - 1}
                  textAnchor="middle"
                  fill="#04150a"
                  fontSize="12"
                  fontWeight="900"
                >
                  {z.count}
                </text>
                <text
                  x={cx}
                  y={cy + 10}
                  textAnchor="middle"
                  fill="#04150a"
                  fontSize="8.5"
                  fontWeight="700"
                >
                  {z.xg > 0 ? `${z.xg.toFixed(2)} xG` : `${z.sharePct}%`}
                </text>
              </g>
            );
          })}

          {/* Pass 2: Non-colliding zone labels rendered above circles with pointer-events-none */}
          <g className="pointer-events-none">
            {summary.zones.map((z, idx) => {
              const cx = 20 + (z.x / 100) * 380;
              const cy = 18 + ((100 - Math.max(52, Math.min(98, z.y))) / 48) * 238;
              const r = 16 + Math.sqrt(Math.max(1, z.sharePct)) * 3.1;
              const zLow = `${z.zone} ${z.label}`.toLowerCase();
              const isSixYard = zLow.includes("six") || zLow.includes("5m50");
              const isPenaltyBox =
                !isSixYard && (zLow.includes("penalty") || zLow.includes("16m50"));
              const hasLowerCenterNeighbor = summary.zones.some(
                (other, oIdx) =>
                  oIdx !== idx &&
                  Math.abs(other.x - z.x) < 16 &&
                  other.y < z.y
              );

              if (isSixYard) {
                const lx = 278;
                const ly = 34;
                return (
                  <g key={`lbl_${z.zone}_${idx}`}>
                    <rect
                      x={lx - 5}
                      y={ly - 10}
                      width="58"
                      height="15"
                      rx="5"
                      fill={dark ? "rgba(15,18,24,0.78)" : "rgba(255,255,255,0.84)"}
                    />
                    <text
                      x={lx}
                      y={ly + 0.5}
                      textAnchor="start"
                      fill={dark ? "#e2e8f0" : "#1e293b"}
                      fontSize="9.5"
                      fontWeight="700"
                    >
                      {z.label}
                    </text>
                  </g>
                );
              }

              if (isPenaltyBox && hasLowerCenterNeighbor) {
                const lx = Math.min(310, Math.max(252, cx + r + 8));
                const ly = cy + 3;
                return (
                  <g key={`lbl_${z.zone}_${idx}`}>
                    <rect
                      x={lx - 5}
                      y={ly - 10}
                      width="88"
                      height="15"
                      rx="5"
                      fill={dark ? "rgba(15,18,24,0.78)" : "rgba(255,255,255,0.84)"}
                    />
                    <text
                      x={lx}
                      y={ly + 0.5}
                      textAnchor="start"
                      fill={dark ? "#e2e8f0" : "#1e293b"}
                      fontSize="9.5"
                      fontWeight="700"
                    >
                      {z.label}
                    </text>
                  </g>
                );
              }

              return (
                <text
                  key={`lbl_${z.zone}_${idx}`}
                  x={cx}
                  y={Math.min(250, cy + r + 13)}
                  textAnchor="middle"
                  fill={dark ? "#e2e8f0" : "#1e293b"}
                  fontSize="9.5"
                  fontWeight="700"
                >
                  {z.label}
                </text>
              );
            })}
          </g>

          {summary.zones.length === 0 && (
            <text
              x="210"
              y="142"
              textAnchor="middle"
              fill={dark ? "#959eb3" : "#64748b"}
              fontSize="12"
              fontWeight="600"
            >
              Chưa ghi nhận cú sút
            </text>
          )}
        </svg>
      </div>

      {/* Key KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 tabular-nums">
        <div className="surface-elevated rounded-xl p-2.5 text-center">
          <div className="text-[10px] ink-muted uppercase font-semibold">
            Bàn / xG
          </div>
          <div className="text-[14px] font-extrabold ink-primary mt-0.5">
            {summary.goals}{" "}
            <span className="text-[11px] font-semibold text-accent">
              / {summary.expectedGoals.toFixed(2)}
            </span>
          </div>
          <div
            className={`text-[10.5px] font-bold ${
              summary.xgDelta >= 0
                ? dark
                  ? "text-emerald-300"
                  : "text-emerald-700"
                : dark
                ? "text-rose-300"
                : "text-rose-700"
            }`}
          >
            {fmtSigned(summary.xgDelta)} xG
          </div>
        </div>

        <div className="surface-elevated rounded-xl p-2.5 text-center">
          <div className="text-[10px] ink-muted uppercase font-semibold">
            Tổng Cú sút
          </div>
          <div className="text-[14px] font-extrabold ink-primary mt-0.5">
            {summary.shots}
          </div>
          <div className="text-[10.5px] ink-secondary">
            {summary.shotsOnTarget} trúng đích ({summary.onTargetPct}%)
          </div>
        </div>

        <div className="surface-elevated rounded-xl p-2.5 text-center">
          <div className="text-[10px] ink-muted uppercase font-semibold">
            Chuyển hóa
          </div>
          <div className="text-[14px] font-extrabold ink-primary mt-0.5">
            {summary.conversionPct}%
          </div>
          <div className="text-[10.5px] ink-secondary">
            {summary.xgPerShot.toFixed(2)} xG / sút
          </div>
        </div>

        <div className="surface-elevated rounded-xl p-2.5 text-center">
          <div className="text-[10px] ink-muted uppercase font-semibold">
            Cố định / Sống
          </div>
          <div className="text-[14px] font-extrabold ink-primary mt-0.5">
            {summary.setPieceShots}{" "}
            <span className="text-[11px] ink-muted">/ {summary.openPlayShots}</span>
          </div>
          <div className="text-[10.5px] ink-secondary">
            {summary.setPiecePct}% Set Piece
          </div>
        </div>
      </div>

      {/* Outcome Stacked Bar */}
      <div className="space-y-2">
        <div className="flex items-center justify-between text-[11px] ink-secondary font-semibold">
          <span>Phân bổ kết quả cú sút</span>
          <span className="tabular-nums ink-muted">{summary.shots} cú sút</span>
        </div>
        <div className="h-2.5 rounded-full overflow-hidden surface-well flex">
          {summary.goals > 0 && (
            <div
              className="h-full bg-emerald-400"
              style={{ width: `${(summary.goals / totalOutcomes) * 100}%` }}
            />
          )}
          {summary.shotsSaved > 0 && (
            <div
              className="h-full bg-sky-400"
              style={{ width: `${(summary.shotsSaved / totalOutcomes) * 100}%` }}
            />
          )}
          {summary.shotsBlocked > 0 && (
            <div
              className="h-full bg-amber-400"
              style={{ width: `${(summary.shotsBlocked / totalOutcomes) * 100}%` }}
            />
          )}
          {summary.shotsMissed > 0 && (
            <div
              className="h-full bg-rose-400"
              style={{ width: `${(summary.shotsMissed / totalOutcomes) * 100}%` }}
            />
          )}
        </div>
        <div className="grid grid-cols-4 gap-1.5 text-[11px] tabular-nums">
          {[
            { label: "Bàn thắng", val: summary.goals, dot: "bg-emerald-400" },
            { label: "Cản phá", val: summary.shotsSaved, dot: "bg-sky-400" },
            { label: "Bị chặn", val: summary.shotsBlocked, dot: "bg-amber-400" },
            { label: "Ra ngoài", val: summary.shotsMissed, dot: "bg-rose-400" },
          ].map((o) => (
            <div
              key={o.label}
              className="surface-elevated rounded-lg px-2 py-1.5 flex items-center justify-between"
            >
              <span className="inline-flex items-center gap-1.5 ink-secondary truncate">
                <span className={`w-2 h-2 rounded-full shrink-0 ${o.dot}`} />
                {o.label}
              </span>
              <span className="font-bold ink-primary">{o.val}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Feet vs Head vs Set Piece Breakdown */}
      <div className="grid grid-cols-3 gap-2 tabular-nums">
        {[
          {
            label: "Bằng chân",
            count: summary.withFeet,
            pct: summary.feetPct,
            bar: "bg-emerald-500",
          },
          {
            label: "Đánh đầu",
            count: summary.withHead,
            pct: summary.headPct,
            bar: "bg-sky-500",
          },
          {
            label: "Tình huống cố định",
            count: summary.setPieceShots,
            pct: summary.setPiecePct,
            bar: "bg-amber-500",
          },
        ].map((item) => (
          <div key={item.label} className="surface-elevated rounded-xl p-2.5 space-y-1.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="ink-secondary font-medium truncate">{item.label}</span>
              <span className="font-extrabold ink-primary">{item.count}</span>
            </div>
            <div className="h-1.5 rounded-full surface-well overflow-hidden">
              <div
                className={`h-full rounded-full ${item.bar}`}
                style={{ width: `${Math.min(100, item.pct)}%` }}
              />
            </div>
          </div>
        ))}
      </div>

      {/* Assist Zones (if available from FM27) */}
      {summary.assistTotal > 0 && (
        <div className="surface-elevated rounded-xl p-3 space-y-2">
          <div className="text-[11px] font-bold ink-primary flex items-center justify-between">
            <span>Vùng xuất phát kiến tạo (Assist Locations)</span>
            <span className="ink-muted tabular-nums">{summary.assistTotal} pha</span>
          </div>
          <div className="grid grid-cols-5 gap-1.5 text-center text-[10.5px] tabular-nums">
            {[
              { label: "Trong vòng cấm", v: summary.assistZones.insideBox },
              { label: "Ngoài · Trái", v: summary.assistZones.outsideBoxLeft },
              { label: "Ngoài · Giữa", v: summary.assistZones.outsideBoxCentral },
              { label: "Ngoài · Phải", v: summary.assistZones.outsideBoxRight },
              { label: "Sân nhà", v: summary.assistZones.ownHalf },
            ].map((az) => (
              <div key={az.label} className="surface-well rounded-lg py-1.5 px-1">
                <div className="font-extrabold ink-primary">{az.v}</div>
                <div className="text-[9.5px] ink-muted truncate">{az.label}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {liveText && (
        <div className="surface-elevated rounded-xl p-3 text-[11.5px] ink-secondary leading-relaxed flex items-start gap-2">
          <Sparkles className="w-3.5 h-3.5 text-accent shrink-0 mt-0.5" />
          <span>{liveText}</span>
        </div>
      )}
    </div>
  );
};

// ==================== Sub-visual: Player 6x4 Heat Radar Card ====================

interface PlayerHeatRadarCardProps {
  dark: boolean;
  title: string;
  subtitle?: string;
  teamDotColor?: string;
  players: MatchHeatMapPlayer[];
  selectedKey: string;
  onSelectKey: (key: string) => void;
  onOpenEntity?: (refKey: string, name: string, uid?: number) => void;
  headerRight?: React.ReactNode;
}

const PlayerHeatRadarCard: React.FC<PlayerHeatRadarCardProps> = ({
  dark,
  title,
  subtitle = "Chọn cầu thủ để quan sát mật độ hoạt động 6×4 toàn sân (Hướng tấn công sang phải →).",
  teamDotColor,
  players,
  selectedKey,
  onSelectKey,
  onOpenEntity,
  headerRight,
}) => {
  const [hoveredHeatCell, setHoveredHeatCell] = useState<{
    col: number;
    row: number;
    val: number;
  } | null>(null);

  const pitchBg = dark ? "#10241b" : "#ddf0e4";
  const pitchLine = dark ? "rgba(255,255,255,0.22)" : "rgba(15,23,42,0.24)";

  const options = useMemo<AppSelectOption[]>(
    () =>
      players.map((p, idx) => ({
        value: `${p.side}_${p.uid || idx}_${p.playerIndex}`,
        label: `${p.squadNumber > 0 ? `#${p.squadNumber} ` : ""}${p.name}`,
        hint: `${p.position || "—"}${p.rating > 0 ? ` · ${p.rating.toFixed(1)}` : ""}`,
        searchText: `${p.name} ${p.position} ${p.squadNumber}`,
      })),
    [players]
  );

  const selectedPlayer = useMemo(() => {
    if (players.length === 0) return null;
    const found = players.find(
      (p, idx) => `${p.side}_${p.uid || idx}_${p.playerIndex}` === selectedKey
    );
    return found ?? players[0];
  }, [players, selectedKey]);

  const selectedValue = useMemo(() => {
    if (!selectedPlayer) return "";
    const idx = players.indexOf(selectedPlayer);
    return `${selectedPlayer.side}_${selectedPlayer.uid || idx}_${selectedPlayer.playerIndex}`;
  }, [players, selectedPlayer]);

  const radarSummary = useMemo(
    () => computePlayerActivitySummary(selectedPlayer),
    [selectedPlayer]
  );

  return (
    <div className="surface-card rounded-2xl p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-[13.5px] font-bold ink-primary flex items-center gap-2">
            {teamDotColor ? (
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{ backgroundColor: teamDotColor }}
              />
            ) : (
              <Flame className="w-4 h-4 text-accent shrink-0" />
            )}
            <span className="truncate">{title}</span>
          </h2>
          <p className="text-[11.5px] ink-muted mt-0.5">{subtitle}</p>
        </div>
        {headerRight}
      </div>

      {/* Player AppSelect + Open Profile */}
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="flex-1 min-w-[200px]">
          <AppSelect
            value={selectedValue}
            onChange={onSelectKey}
            options={options}
            placeholder="Chọn cầu thủ trong trận..."
            searchable={options.length > 8}
            searchPlaceholder="Tìm cầu thủ..."
          />
        </div>
        {selectedPlayer &&
          onOpenEntity &&
          (selectedPlayer.refKey || selectedPlayer.uid > 0) && (
            <button
              type="button"
              onClick={() =>
                onOpenEntity(
                  selectedPlayer.refKey || `p_${selectedPlayer.uid}`,
                  selectedPlayer.name,
                  selectedPlayer.uid || undefined
                )
              }
              className="btn-tonal px-3 py-2 rounded-xl text-[11.5px] font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              Hồ sơ
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          )}
      </div>

      {selectedPlayer ? (
        <>
          {/* Selected Player Identity Strip */}
          <div className="surface-elevated rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <GameAvatar
                uid={selectedPlayer.uid}
                refKey={selectedPlayer.refKey}
                name={selectedPlayer.name}
                kind="person"
                size="sm"
                dark={dark}
              />
              <div>
                <div className="text-[12.5px] font-bold ink-primary flex items-center gap-1.5">
                  <span>{selectedPlayer.name}</span>
                  {selectedPlayer.isSub && (
                    <span className="px-1.5 py-0.5 rounded-md text-[9.5px] font-bold surface-well ink-muted">
                      Dự bị
                    </span>
                  )}
                </div>
                <div className="text-[11px] ink-muted tabular-nums">
                  {selectedPlayer.position || "—"} ·{" "}
                  {radarSummary.primaryThirdVi} · {radarSummary.primaryChannelVi}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-3 text-[11.5px] tabular-nums">
              {selectedPlayer.passes > 0 && (
                <div className="text-right">
                  <div className="text-[10px] ink-muted">Chuyền</div>
                  <div className="font-bold ink-primary">
                    {selectedPlayer.passes} ({selectedPlayer.completionPct}%)
                  </div>
                </div>
              )}
              {selectedPlayer.rating > 0 && (
                <div className="px-2.5 py-1 rounded-lg bg-accent-soft text-accent font-extrabold">
                  {selectedPlayer.rating.toFixed(1)}
                </div>
              )}
            </div>
          </div>

          {/* 6x4 Player Heat Pitch SVG */}
          <div className="rounded-2xl overflow-hidden surface-well p-2">
            <svg
              viewBox="0 0 460 286"
              className="w-full h-[235px] sm:h-[260px] select-none rounded-xl"
              role="img"
              aria-label={`Heat Map ${selectedPlayer.name}`}
            >
              <rect x="0" y="0" width="460" height="286" rx="12" fill={pitchBg} />

              {radarSummary.grid.map((col, cIdx) => {
                const cellW = 420 / 6;
                const cellH = 232 / 4;
                return col.map((val, rIdx) => {
                  const x = 20 + cIdx * cellW;
                  const y = 20 + rIdx * cellH;
                  const isHover =
                    hoveredHeatCell?.col === cIdx &&
                    hoveredHeatCell?.row === rIdx;
                  return (
                    <g
                      key={`ph_${cIdx}_${rIdx}`}
                      className="cursor-pointer"
                      onMouseEnter={() =>
                        setHoveredHeatCell({ col: cIdx, row: rIdx, val })
                      }
                      onMouseLeave={() => setHoveredHeatCell(null)}
                    >
                      <rect
                        x={x + 1.5}
                        y={y + 1.5}
                        width={cellW - 3}
                        height={cellH - 3}
                        rx="6"
                        fill={heatCellColor(val, dark)}
                        opacity={isHover ? 1 : 0.92}
                      />
                      {val >= 12 && (
                        <text
                          x={x + cellW / 2}
                          y={y + cellH / 2 + 4}
                          textAnchor="middle"
                          fill={dark ? "#f8fafc" : "#0f172a"}
                          fontSize="11"
                          fontWeight="800"
                          opacity={isHover ? 1 : 0.85}
                        >
                          {Math.round(val)}
                        </text>
                      )}
                    </g>
                  );
                });
              })}

              {/* Pitch lines */}
              <rect x="20" y="20" width="420" height="232" fill="none" stroke={pitchLine} strokeWidth="1.5" />
              <line x1="230" y1="20" x2="230" y2="252" stroke={pitchLine} strokeWidth="1.3" />
              <circle cx="230" cy="136" r="32" fill="none" stroke={pitchLine} strokeWidth="1.3" />
              <rect x="20" y="72" width="54" height="128" fill="none" stroke={pitchLine} strokeWidth="1.3" />
              <rect x="386" y="72" width="54" height="128" fill="none" stroke={pitchLine} strokeWidth="1.3" />

              {/* Average position crosshair */}
              <circle
                cx={20 + (selectedPlayer.avgX / 100) * 420}
                cy={20 + (selectedPlayer.avgY / 100) * 232}
                r="7"
                fill="#ffffff"
                fillOpacity="0.9"
                stroke="#04150a"
                strokeWidth="2"
              />

              {/* Bottom labels */}
              <text x="90" y="272" textAnchor="middle" fill={dark ? "#959eb3" : "#475569"} fontSize="10" fontWeight="600">
                Phòng ngự ({radarSummary.defThirdPct}%)
              </text>
              <text x="230" y="272" textAnchor="middle" fill={dark ? "#959eb3" : "#475569"} fontSize="10" fontWeight="600">
                Giữa sân ({radarSummary.midThirdPct}%)
              </text>
              <text x="370" y="272" textAnchor="middle" fill={dark ? "#6ee7b7" : "#059669"} fontSize="10" fontWeight="700">
                Tấn công ({radarSummary.attThirdPct}%) →
              </text>
            </svg>
          </div>

          {/* Channel Activity Breakdown */}
          <div className="grid grid-cols-3 gap-2 tabular-nums">
            {[
              { label: "Cánh trái", pct: radarSummary.leftPct, bar: "bg-sky-500" },
              { label: "Trung lộ", pct: radarSummary.centerPct, bar: "bg-emerald-500" },
              { label: "Cánh phải", pct: radarSummary.rightPct, bar: "bg-amber-500" },
            ].map((ch) => (
              <div key={ch.label} className="surface-elevated rounded-xl p-2.5">
                <div className="flex items-center justify-between text-[11px] mb-1">
                  <span className="ink-secondary font-medium">{ch.label}</span>
                  <span className="font-extrabold ink-primary">{ch.pct}%</span>
                </div>
                <div className="h-1.5 rounded-full surface-well overflow-hidden">
                  <div className={`h-full rounded-full ${ch.bar}`} style={{ width: `${ch.pct}%` }} />
                </div>
              </div>
            ))}
          </div>
        </>
      ) : (
        <div className="surface-well rounded-2xl py-14 text-center text-[12px] ink-muted">
          Chưa có danh sách cầu thủ Heat Map cho đội này.
        </div>
      )}
    </div>
  );
};

// ==================== Main Component: MatchAnalyticsMapsPanel ====================

export const MatchAnalyticsMapsPanel: React.FC<MatchAnalyticsMapsPanelProps> = ({
  dark,
  connected,
  onLoadMaps,
  onOpenEntity,
  onToast,
}) => {
  const [data, setData] = useState<MatchAnalyticsMapsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [sideMode, setSideMode] = useState<ViewSideMode>("home");
  const [sectionTab, setSectionTab] = useState<SectionTab>("all");

  // Pass Map interactive state
  const [selectedPassNodeId, setSelectedPassNodeId] = useState<string | null>(null);
  const [hoveredPassNodeId, setHoveredPassNodeId] = useState<string | null>(null);
  const [compareInsightsSide, setCompareInsightsSide] =
    useState<MatchMapsSide>("home");

  // Heat Map interactive state (independent selection per side for Compare mode)
  const [heatSideFilter, setHeatSideFilter] = useState<MatchMapsSide>("home");
  const [selectedHomeHeatKey, setSelectedHomeHeatKey] = useState<string>("");
  const [selectedAwayHeatKey, setSelectedAwayHeatKey] = useState<string>("");

  // Momentum interactive hover
  const [hoveredMomentum, setHoveredMomentum] = useState<MatchMomentumPoint | null>(
    null
  );

  const mountedRef = useRef(true);
  const reqSeqRef = useRef(0);
  const onLoadMapsRef = useRef(onLoadMaps);
  onLoadMapsRef.current = onLoadMaps;
  const onToastRef = useRef(onToast);
  onToastRef.current = onToast;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadMaps = useCallback(
    async (reqSide: MatchMapsSideRequest = "auto", notify = false) => {
      if (!connected) {
        setData(null);
        setErrorMsg(null);
        return;
      }
      const seq = ++reqSeqRef.current;
      setLoading(true);
      setErrorMsg(null);
      try {
        const res = await onLoadMapsRef.current(reqSide);
        if (!mountedRef.current || seq !== reqSeqRef.current) return;
        if (res && res.ok) {
          setData(res);
          const resolvedSide: MatchMapsSide =
            res.activeSide === "away" ? "away" : "home";
          if (reqSide === "auto") {
            setSideMode(resolvedSide);
            setHeatSideFilter(resolvedSide);
            setCompareInsightsSide(resolvedSide);
          } else {
            setHeatSideFilter(reqSide);
            setCompareInsightsSide(reqSide);
          }
          setSelectedPassNodeId(null);
          if (notify) {
            onToastRef.current?.(
              "Đã cập nhật Bản đồ Chiến thuật",
              res.fixture?.name || "Hoàn tất đồng bộ trận đấu gần nhất",
              "success"
            );
          }
        } else {
          const msg = res?.error || "Không thể đọc dữ liệu bản đồ trận đấu từ FM27.";
          setErrorMsg(msg);
          if (notify) onToastRef.current?.("Lỗi tải Match Maps", msg, "error");
        }
      } catch (err) {
        if (!mountedRef.current || seq !== reqSeqRef.current) return;
        const msg =
          err instanceof Error
            ? err.message
            : "Lỗi kết nối khi tải bản đồ trận đấu.";
        setErrorMsg(msg);
        if (notify) onToastRef.current?.("Lỗi tải Match Maps", msg, "error");
      } finally {
        if (mountedRef.current && seq === reqSeqRef.current) setLoading(false);
      }
    },
    [connected]
  );

  useEffect(() => {
    void loadMaps("auto", false);
  }, [connected, loadMaps]);

  const homePassLayout = useMemo(
    () => computePassNetworkLayout(data?.homePassMap),
    [data?.homePassMap]
  );
  const awayPassLayout = useMemo(
    () => computePassNetworkLayout(data?.awayPassMap),
    [data?.awayPassMap]
  );
  const homeShotSummary = useMemo(
    () => computeShotEfficiencySummary(data?.homeShotMap),
    [data?.homeShotMap]
  );
  const awayShotSummary = useMemo(
    () => computeShotEfficiencySummary(data?.awayShotMap),
    [data?.awayShotMap]
  );
  const actionZoneDom = useMemo(
    () =>
      computeActionZoneDominance(
        data?.actionZones,
        data?.fixture?.homeTeam || "Đội nhà",
        data?.fixture?.awayTeam || "Đội khách"
      ),
    [data?.actionZones, data?.fixture?.homeTeam, data?.fixture?.awayTeam]
  );
  const momentumSeries = useMemo(() => {
    if (!data) return null;
    return buildFallbackMomentumSeries(data);
  }, [data]);

  const resolvedInsightsSide: MatchMapsSide =
    sideMode === "compare" ? compareInsightsSide : sideMode;
  const activePassLayout =
    resolvedInsightsSide === "away" ? awayPassLayout : homePassLayout;
  const activePassTeamName =
    resolvedInsightsSide === "away"
      ? data?.fixture?.awayTeam || "Đội khách"
      : data?.fixture?.homeTeam || "Đội nhà";
  const activePassNodesMap = useMemo(() => {
    const map = new Map<string, LayoutPassNode>();
    for (const n of homePassLayout.nodes) map.set(n.id, n);
    for (const n of awayPassLayout.nodes) map.set(n.id, n);
    return map;
  }, [homePassLayout.nodes, awayPassLayout.nodes]);

  const inspectedPassNode = useMemo(() => {
    const id = hoveredPassNodeId || selectedPassNodeId;
    if (!id) return null;
    return activePassNodesMap.get(id) ?? null;
  }, [hoveredPassNodeId, selectedPassNodeId, activePassNodesMap]);

  const inspectedNodeLinks = useMemo(() => {
    if (!inspectedPassNode) return [];
    const sourceLinks =
      homePassLayout.nodes.some((n) => n.id === inspectedPassNode.id)
        ? homePassLayout.links
        : awayPassLayout.links;
    return sourceLinks
      .filter(
        (l) => l.from === inspectedPassNode.id || l.to === inspectedPassNode.id
      )
      .map((l) => ({
        peerName: l.from === inspectedPassNode.id ? l.toName : l.fromName,
        count: l.count,
      }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 6);
  }, [inspectedPassNode, homePassLayout, awayPassLayout]);

  // Heat Map players partitioned by side
  const homeHeatPlayers = useMemo(
    () => (data?.heatMapPlayers ?? []).filter((p) => p.side === "home"),
    [data?.heatMapPlayers]
  );
  const awayHeatPlayers = useMemo(
    () => (data?.heatMapPlayers ?? []).filter((p) => p.side === "away"),
    [data?.heatMapPlayers]
  );
  const activeHeatPlayers = useMemo(() => {
    const bySide = heatSideFilter === "away" ? awayHeatPlayers : homeHeatPlayers;
    return bySide.length > 0 ? bySide : (data?.heatMapPlayers ?? []);
  }, [heatSideFilter, homeHeatPlayers, awayHeatPlayers, data?.heatMapPlayers]);

  const pitchBg = dark ? "#10241b" : "#ddf0e4";
  const pitchLine = dark ? "rgba(255,255,255,0.22)" : "rgba(15,23,42,0.24)";
  const homeColor = "#22d36b";
  const awayColor = "#38bdf8";

  // ==================== Offline / Empty / Loading States ====================

  if (!connected) {
    return (
      <div className="surface-card rounded-2xl p-10 text-center space-y-3 animate-enter">
        <div className="w-12 h-12 rounded-2xl surface-elevated mx-auto flex items-center justify-center ink-muted">
          <WifiOff className="w-6 h-6" />
        </div>
        <h2 className="text-[15px] font-bold ink-primary">
          Chưa kết nối FM27 Bridge
        </h2>
        <p className="text-[12.5px] ink-secondary max-w-md mx-auto">
          Hãy mở game Football Manager 27 và nạp save để xem trực tiếp Pass Map,
          Shot Map, Action Zones, Heat Map và Momentum trận đấu gần nhất.
        </p>
      </div>
    );
  }

  if (loading && !data) {
    return (
      <div className="surface-card rounded-2xl p-12 text-center space-y-3 animate-enter">
        <Loader2 className="w-7 h-7 animate-spin text-accent mx-auto" />
        <div className="text-[13px] font-semibold ink-primary">
          Đang trích xuất bản đồ chiến thuật trận đấu gần nhất từ FM27…
        </div>
        <p className="text-[11.5px] ink-muted">
          Đọc Pass Map, Shot Map, Action Zones và Heat Map trực tiếp từ engine.
        </p>
      </div>
    );
  }

  if (errorMsg && !data) {
    return (
      <div className="surface-card rounded-2xl p-8 text-center space-y-3 animate-enter">
        <AlertTriangle className="w-7 h-7 text-amber-400 mx-auto" />
        <div className="text-[13.5px] font-bold ink-primary">
          Không thể tải Bản đồ Chiến thuật
        </div>
        <p className="text-[12px] ink-secondary max-w-lg mx-auto">{errorMsg}</p>
        <button
          type="button"
          onClick={() => void loadMaps("auto", true)}
          className="btn-primary px-4 py-2 rounded-xl text-[12px] font-bold inline-flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Thử tải lại
        </button>
      </div>
    );
  }

  if (!data || !data.available) {
    return (
      <div className="surface-card rounded-2xl p-10 text-center space-y-3 animate-enter">
        <div className="w-12 h-12 rounded-2xl surface-elevated mx-auto flex items-center justify-center text-accent">
          <Radar className="w-6 h-6" />
        </div>
        <h2 className="text-[15px] font-bold ink-primary">
          Chưa có dữ liệu trận đấu gần nhất
        </h2>
        <p className="text-[12.5px] ink-secondary max-w-md mx-auto">
          {data?.reason ||
            "Đội bóng hiện chưa hoàn thành trận đấu nào có dữ liệu bản đồ chiến thuật (Chalkboard / Data Hub). Hãy thi đấu 1 trận rồi nhấn Tải lại."}
        </p>
        <button
          type="button"
          onClick={() => void loadMaps("auto", true)}
          disabled={loading}
          className="btn-tonal px-4 py-2 rounded-xl text-[12px] font-bold inline-flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          Kiểm tra lại
        </button>
      </div>
    );
  }

  const fx = data.fixture;
  const showPass = sectionTab === "all" || sectionTab === "pass";
  const showShot = sectionTab === "all" || sectionTab === "shot";
  const showZones = sectionTab === "all" || sectionTab === "zones";
  const showHeatMomentum =
    sectionTab === "all" || sectionTab === "heat_momentum";

  return (
    <div className="space-y-4 animate-enter">
      {/* ==================== TOP MATCH HEADER HERO ==================== */}
      <div className="surface-hero rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          {/* Scoreboard + Clubs */}
          <div className="space-y-2 min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold ink-muted">
              <span className="px-2.5 py-0.5 rounded-lg bg-accent-soft text-accent font-bold">
                Tactical Match Visuals Pro
              </span>
              {fx.competition && (
                <span className="px-2 py-0.5 rounded-lg surface-elevated ink-secondary">
                  {fx.competition}
                </span>
              )}
              {fx.date && (
                <span className="tabular-nums font-mono-code">{fx.date}</span>
              )}
              {fx.venue && (
                <span className="inline-flex items-center gap-1">
                  <MapPin className="w-3 h-3" />
                  {fx.venue}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2">
                <ClubCrest
                  uid={fx.homeTeamUid}
                  name={fx.homeTeam || "Đội nhà"}
                  size="sm"
                  dark={dark}
                />
                <span className="text-[15px] sm:text-[17px] font-extrabold ink-primary">
                  {fx.homeTeam || "Đội nhà"}
                </span>
                {fx.managedSide === "home" && (
                  <span className="px-1.5 py-0.5 rounded-md text-[9.5px] font-bold bg-accent-soft text-accent">
                    Đội bạn
                  </span>
                )}
              </div>

              <div className="px-3.5 py-1 rounded-xl surface-elevated text-[16px] sm:text-[18px] font-black tabular-nums ink-primary tracking-tight">
                {fx.homeScore != null && fx.awayScore != null
                  ? `${fx.homeScore} — ${fx.awayScore}`
                  : "VS"}
              </div>

              <div className="flex items-center gap-2">
                <span className="text-[15px] sm:text-[17px] font-extrabold ink-primary">
                  {fx.awayTeam || "Đội khách"}
                </span>
                <ClubCrest
                  uid={fx.awayTeamUid}
                  name={fx.awayTeam || "Đội khách"}
                  size="sm"
                  dark={dark}
                />
                {fx.managedSide === "away" && (
                  <span className="px-1.5 py-0.5 rounded-md text-[9.5px] font-bold bg-accent-soft text-accent">
                    Đội bạn
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Right Controls: POTM Badge + Side Switcher + Refresh */}
          <div className="flex flex-wrap items-center gap-2.5">
            {fx.potm && (
              <button
                type="button"
                disabled={!onOpenEntity || (!fx.potmRefKey && !fx.potmUid)}
                onClick={() => {
                  if (onOpenEntity && (fx.potmRefKey || fx.potmUid)) {
                    onOpenEntity(
                      fx.potmRefKey || `p_${fx.potmUid}`,
                      fx.potm,
                      fx.potmUid || undefined
                    );
                  }
                }}
                className="surface-elevated rounded-xl px-3 py-1.5 flex items-center gap-2 text-left transition hover:opacity-90 cursor-pointer disabled:cursor-default"
                title="Cầu thủ xuất sắc nhất trận (POTM)"
              >
                <GameAvatar
                  uid={fx.potmUid}
                  refKey={fx.potmRefKey}
                  name={fx.potm}
                  kind="person"
                  size="xs"
                  dark={dark}
                />
                <div className="leading-tight">
                  <div className="text-[9.5px] font-bold uppercase text-amber-400 flex items-center gap-1">
                    <Award className="w-3 h-3" />
                    POTM
                  </div>
                  <div className="text-[11.5px] font-bold ink-primary flex items-center gap-1.5">
                    <span>{fx.potm}</span>
                    {fx.potmRating > 0 && (
                      <span className="px-1.5 py-0.2 rounded-md text-[10px] font-extrabold bg-amber-500/20 text-amber-300 tabular-nums">
                        {fx.potmRating.toFixed(1)}
                      </span>
                    )}
                  </div>
                </div>
              </button>
            )}

            {/* Side Switcher */}
            <div className="surface-well rounded-xl p-1 inline-flex items-center gap-1">
              {(
                [
                  { id: "home", label: "Đội nhà" },
                  { id: "away", label: "Đội khách" },
                  { id: "compare", label: "So sánh" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setSideMode(opt.id);
                    if (opt.id === "home" || opt.id === "away") {
                      setHeatSideFilter(opt.id);
                    }
                    setSelectedPassNodeId(null);
                  }}
                  className={`px-3 py-1.5 rounded-lg text-[11.5px] font-bold transition cursor-pointer ${
                    sideMode === opt.id
                      ? "bg-accent"
                      : "ink-secondary hover:ink-primary"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() =>
                void loadMaps(
                  sideMode === "compare" ? "auto" : sideMode,
                  true
                )
              }
              disabled={loading}
              className="btn-tonal px-3 py-2 rounded-xl text-[11.5px] font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`}
              />
              Tải lại
            </button>
          </div>
        </div>

        {/* Head-to-Head Match Telemetry Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 tabular-nums">
          {[
            {
              label: "Chỉ số xG",
              home: homeShotSummary.expectedGoals.toFixed(2),
              away: awayShotSummary.expectedGoals.toFixed(2),
              hNum: homeShotSummary.expectedGoals,
              aNum: awayShotSummary.expectedGoals,
            },
            {
              label: "Cú sút (Trúng đích)",
              home: `${homeShotSummary.shots} (${homeShotSummary.shotsOnTarget})`,
              away: `${awayShotSummary.shots} (${awayShotSummary.shotsOnTarget})`,
              hNum: homeShotSummary.shots,
              aNum: awayShotSummary.shots,
            },
            {
              label: "Chuyền chính xác",
              home: `${homePassLayout.teamCompletionPct.toFixed(1)}%`,
              away: `${awayPassLayout.teamCompletionPct.toFixed(1)}%`,
              hNum: homePassLayout.teamCompletionPct,
              aNum: awayPassLayout.teamCompletionPct,
            },
            {
              label:
                fx.homePossession != null && fx.awayPossession != null
                  ? "Kiểm soát bóng"
                  : "Field Tilt (1/3 cuối)",
              home:
                fx.homePossession != null
                  ? `${fx.homePossession.toFixed(0)}%`
                  : `${actionZoneDom.homeFieldTiltPct.toFixed(0)}%`,
              away:
                fx.awayPossession != null
                  ? `${fx.awayPossession.toFixed(0)}%`
                  : `${actionZoneDom.awayFieldTiltPct.toFixed(0)}%`,
              hNum: fx.homePossession ?? actionZoneDom.homeFieldTiltPct,
              aNum: fx.awayPossession ?? actionZoneDom.awayFieldTiltPct,
            },
          ].map((stat) => {
            const sum = Math.max(0.01, stat.hNum + stat.aNum);
            const hPct = Math.round((stat.hNum / sum) * 100);
            return (
              <div
                key={stat.label}
                className="surface-elevated rounded-xl px-3 py-2.5 space-y-1.5"
              >
                <div className="text-[10.5px] font-semibold ink-muted text-center">
                  {stat.label}
                </div>
                <div className="flex items-center justify-between text-[12.5px] font-extrabold">
                  <span className={dark ? "text-emerald-300" : "text-emerald-700"}>
                    {stat.home}
                  </span>
                  <span className={dark ? "text-sky-300" : "text-sky-700"}>
                    {stat.away}
                  </span>
                </div>
                <div className="h-1.5 rounded-full overflow-hidden surface-well flex">
                  <div
                    className="h-full bg-emerald-400"
                    style={{ width: `${hPct}%` }}
                  />
                  <div
                    className="h-full bg-sky-400"
                    style={{ width: `${100 - hPct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>

        {/* Sub-view Filter Pills */}
        <div className="flex flex-wrap items-center gap-1.5 pt-1">
          {SECTION_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = sectionTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSectionTab(tab.id)}
                className={`px-3 py-1.5 rounded-xl text-[11.5px] font-bold inline-flex items-center gap-1.5 transition cursor-pointer ${
                  active
                    ? "bg-accent-soft text-accent"
                    : "surface-well ink-secondary hover:ink-primary"
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Inline error banner when refresh fails with existing cached data */}
      {errorMsg && (
        <div
          className={`rounded-2xl px-4 py-3 flex items-center justify-between gap-3 text-xs ${
            dark
              ? "bg-rose-500/16 text-rose-200"
              : "bg-rose-500/12 text-rose-800"
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span className="truncate">{errorMsg}</span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() =>
                void loadMaps(
                  sideMode === "compare" ? "auto" : sideMode,
                  true
                )
              }
              disabled={loading}
              className="btn-tonal px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer"
            >
              Thử lại
            </button>
            <button
              type="button"
              onClick={() => setErrorMsg(null)}
              className="btn-ghost p-1 rounded-lg cursor-pointer"
              aria-label="Đóng thông báo lỗi"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* ==================== SECTION 1: INTERACTIVE 2D PASS NETWORK ==================== */}
      {showPass && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
          <div className="xl:col-span-8 surface-card rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-[13.5px] font-bold ink-primary flex items-center gap-2">
                  <Share2 className="w-4 h-4 text-accent" />
                  Mạng lưới Chuyền bóng 2D (Pass Network)
                </h2>
                <p className="text-[11.5px] ink-muted mt-0.5">
                  Kích thước nút = khối lượng chuyền · Viền màu = % chính xác · Độ dày tia sáng = số lần phối hợp. Nhấn hoặc rê chuột lên cầu thủ để soi kết nối.
                </p>
              </div>
              {selectedPassNodeId && (
                <button
                  type="button"
                  onClick={() => setSelectedPassNodeId(null)}
                  className="btn-tonal px-2.5 py-1 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                  Bỏ chọn
                </button>
              )}
            </div>

            {sideMode === "compare" ? (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <PassNetworkPitch
                  dark={dark}
                  title={fx.homeTeam || "Đội nhà"}
                  teamColor={homeColor}
                  layout={homePassLayout}
                  selectedNodeId={selectedPassNodeId}
                  hoveredNodeId={hoveredPassNodeId}
                  onSelectNode={setSelectedPassNodeId}
                  onHoverNode={setHoveredPassNodeId}
                  compact
                />
                <PassNetworkPitch
                  dark={dark}
                  title={fx.awayTeam || "Đội khách"}
                  teamColor={awayColor}
                  layout={awayPassLayout}
                  selectedNodeId={selectedPassNodeId}
                  hoveredNodeId={hoveredPassNodeId}
                  onSelectNode={setSelectedPassNodeId}
                  onHoverNode={setHoveredPassNodeId}
                  compact
                />
              </div>
            ) : (
              <PassNetworkPitch
                dark={dark}
                title={
                  sideMode === "away"
                    ? fx.awayTeam || "Đội khách"
                    : fx.homeTeam || "Đội nhà"
                }
                teamColor={sideMode === "away" ? awayColor : homeColor}
                layout={activePassLayout}
                selectedNodeId={selectedPassNodeId}
                hoveredNodeId={hoveredPassNodeId}
                onSelectNode={setSelectedPassNodeId}
                onHoverNode={setHoveredPassNodeId}
              />
            )}

            {/* Legend */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] ink-muted">
              <div className="flex flex-wrap items-center gap-3">
                {[
                  { label: "≥88% Chuyền", color: "#22d36b" },
                  { label: "80-87%", color: "#38bdf8" },
                  { label: "72-79%", color: "#f59e0b" },
                  { label: "<72% / Cô lập", color: "#fb7185" },
                ].map((lg) => (
                  <span key={lg.label} className="inline-flex items-center gap-1.5">
                    <span
                      className="w-2.5 h-2.5 rounded-full inline-block"
                      style={{ backgroundColor: lg.color }}
                    />
                    {lg.label}
                  </span>
                ))}
              </div>
              {activePassLayout.hubPlayer && (
                <span className="text-[11px] font-semibold ink-secondary">
                  Nhạc trưởng:{" "}
                  <strong className="ink-primary">
                    {activePassLayout.hubPlayer.name}
                  </strong>
                </span>
              )}
            </div>
          </div>

          {/* Right Insights Rail: Hovered Player Tooltip + Partnerships + Triangles + Isolated */}
          <div className="xl:col-span-4 space-y-4">
            {/* Compare Mode Team Insights Switcher */}
            {sideMode === "compare" && (
              <div className="surface-card rounded-2xl px-4 py-3 flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold ink-muted truncate">
                  Phân tích mạng lưới của:
                </span>
                <div className="surface-well rounded-xl p-0.5 inline-flex items-center gap-0.5 shrink-0">
                  {(
                    [
                      { id: "home" as const, label: shortPlayerName(fx.homeTeam || "Đội nhà") },
                      { id: "away" as const, label: shortPlayerName(fx.awayTeam || "Đội khách") },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setCompareInsightsSide(opt.id)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                        compareInsightsSide === opt.id
                          ? "bg-accent"
                          : "ink-secondary hover:ink-primary"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Active / Hovered Player Detail Card */}
            <div className="surface-card rounded-2xl p-4 space-y-3">
              <div className="text-[12px] font-bold ink-primary flex items-center justify-between">
                <span className="flex items-center gap-1.5">
                  <Crosshair className="w-3.5 h-3.5 text-accent" />
                  Chi tiết Kết nối Cầu thủ
                </span>
                {inspectedPassNode &&
                  onOpenEntity &&
                  (inspectedPassNode.refKey || inspectedPassNode.uid > 0) && (
                    <button
                      type="button"
                      onClick={() =>
                        onOpenEntity(
                          inspectedPassNode.refKey ||
                            `p_${inspectedPassNode.uid}`,
                          inspectedPassNode.name,
                          inspectedPassNode.uid || undefined
                        )
                      }
                      className="btn-ghost px-2 py-0.5 rounded-lg text-[11px] font-bold text-accent inline-flex items-center gap-1 cursor-pointer"
                    >
                      Mở hồ sơ
                      <ArrowUpRight className="w-3 h-3" />
                    </button>
                  )}
              </div>

              {inspectedPassNode ? (
                <div className="space-y-2.5">
                  <div className="flex items-center gap-2.5">
                    <GameAvatar
                      uid={inspectedPassNode.uid}
                      refKey={inspectedPassNode.refKey}
                      name={inspectedPassNode.name}
                      kind="person"
                      size="sm"
                      dark={dark}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-[12.5px] font-bold ink-primary truncate">
                        {inspectedPassNode.squadNumber > 0
                          ? `#${inspectedPassNode.squadNumber} `
                          : ""}
                        {inspectedPassNode.name}
                      </div>
                      <div className="text-[11px] ink-muted flex items-center gap-2 tabular-nums">
                        <span>{inspectedPassNode.position || "—"}</span>
                        <span>· {inspectedPassNode.passes} chuyền</span>
                        <span>· {inspectedPassNode.completionPct}%</span>
                        {inspectedPassNode.rating > 0 && (
                          <span className="text-accent font-bold">
                            ★ {inspectedPassNode.rating.toFixed(1)}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {inspectedNodeLinks.length > 0 ? (
                    <div className="space-y-1.5">
                      {inspectedNodeLinks.map((pl) => (
                        <div
                          key={pl.peerName}
                          className="surface-elevated rounded-lg px-2.5 py-1.5 flex items-center justify-between text-[11.5px]"
                        >
                          <span className="ink-secondary truncate">
                            ⇄ {pl.peerName}
                          </span>
                          <span className="font-extrabold ink-primary tabular-nums">
                            {pl.count} đường
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="text-[11.5px] ink-muted surface-well rounded-xl p-2.5">
                      Chưa ghi nhận đường chuyền phối hợp nổi bật cho cầu thủ này.
                    </div>
                  )}
                </div>
              ) : (
                <div className="text-[11.5px] ink-muted surface-well rounded-xl p-3">
                  Rê chuột hoặc nhấn vào bất kỳ nút cầu thủ nào trên sân để xem
                  chi tiết các đối tác chuyền bóng & hiệu suất.
                </div>
              )}
            </div>

            {/* Top 3 Passing Partnerships */}
            <div className="surface-card rounded-2xl p-4 space-y-3">
              <div className="text-[12px] font-bold ink-primary flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 min-w-0 truncate">
                  <Users className="w-3.5 h-3.5 text-accent shrink-0" />
                  <span className="truncate">Top 3 Cặp đôi Phối hợp</span>
                </span>
                <span className="px-2 py-0.5 rounded-lg text-[10px] font-semibold surface-elevated ink-secondary shrink-0 max-w-[130px] truncate">
                  {activePassTeamName}
                </span>
              </div>
              {activePassLayout.topPartnerships.length === 0 ? (
                <div className="text-[11.5px] ink-muted">
                  Chưa có cặp chuyền bóng nổi bật.
                </div>
              ) : (
                <div className="space-y-2 tabular-nums">
                  {activePassLayout.topPartnerships.slice(0, 3).map((pair, idx) => (
                    <div
                      key={`${pair.fromId}_${pair.toId}`}
                      className="surface-elevated rounded-xl p-2.5 space-y-1.5"
                    >
                      <div className="flex items-center justify-between text-[11.5px] gap-2">
                        <span className="font-bold ink-primary truncate">
                          {idx + 1}. {shortPlayerName(pair.fromName)} ⇄{" "}
                          {shortPlayerName(pair.toName)}
                        </span>
                        <span className="font-extrabold text-accent shrink-0">
                          {pair.count} ({pair.sharePct}%)
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full surface-well overflow-hidden">
                        <div
                          className="h-full rounded-full bg-accent"
                          style={{
                            width: `${Math.min(100, Math.max(12, pair.sharePct * 3))}%`,
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Top Passing Triangles */}
              {activePassLayout.topTriangles.length > 0 && (
                <div className="pt-2 space-y-1.5">
                  <div className="text-[11.5px] font-bold ink-secondary flex items-center gap-1.5">
                    <Triangle className="w-3.5 h-3.5 text-sky-400" />
                    Tam giác Chuyền bóng mạnh nhất
                  </div>
                  {activePassLayout.topTriangles.slice(0, 2).map((tri, idx) => (
                    <div
                      key={`tri_${idx}`}
                      className="surface-well rounded-xl px-3 py-2 flex items-center justify-between text-[11px] gap-2"
                    >
                      <span className="ink-primary font-semibold truncate">
                        {tri.names.map(shortPlayerName).join(" · ")}
                      </span>
                      <span className="font-extrabold text-sky-400 tabular-nums shrink-0">
                        {tri.totalPasses} chuyền
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Isolated Player Alerts */}
            <div className="surface-card rounded-2xl p-4 space-y-2.5">
              <div className="text-[12px] font-bold ink-primary flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 min-w-0 truncate">
                  <AlertTriangle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                  <span className="truncate">Cảnh báo Cầu thủ bị Cô lập</span>
                </span>
                <span className="px-2 py-0.5 rounded-lg text-[10px] font-semibold surface-elevated ink-secondary shrink-0 max-w-[130px] truncate">
                  {activePassTeamName}
                </span>
              </div>
              {activePassLayout.isolatedPlayers.length === 0 ? (
                <div className="surface-elevated rounded-xl px-3 py-2.5 text-[11.5px] ink-secondary">
                  Mạng lưới luân chuyển bóng gắn kết tốt — không có cầu thủ tuyến
                  trên nào bị tách rời khỏi lối chơi.
                </div>
              ) : (
                <div className="space-y-1.5">
                  {activePassLayout.isolatedPlayers.slice(0, 3).map((p) => (
                    <div
                      key={p.id}
                      className={`rounded-xl px-3 py-2 flex items-center justify-between text-[11.5px] ${
                        dark
                          ? "bg-rose-500/12 text-rose-200"
                          : "bg-rose-500/10 text-rose-800"
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="font-bold truncate">
                          {p.name}{" "}
                          <span className="opacity-75 font-medium">
                            ({p.position || "—"})
                          </span>
                        </div>
                        <div className="text-[10.5px] opacity-80">
                          Chỉ {p.linkVolume} kết nối ({p.degree} đồng đội) — cân
                          nhắc kéo vai trò hỗ trợ gần hơn.
                        </div>
                      </div>
                      <span className="font-extrabold tabular-nums shrink-0 ml-2">
                        {p.passes}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ==================== SECTION 2: SHOT MAP & CLINICAL BREAKDOWN ==================== */}
      {showShot && (
        <div
          className={`grid grid-cols-1 ${
            sideMode === "compare" ? "xl:grid-cols-2" : "xl:grid-cols-1"
          } gap-4`}
        >
          {(sideMode === "home" || sideMode === "compare") && (
            <ShotMapSectionCard
              dark={dark}
              title={`Shot Map & Hiệu suất Dứt điểm — ${fx.homeTeam || "Đội nhà"}`}
              accentColor={homeColor}
              summary={homeShotSummary}
              liveText={data.homeShotMap.performanceSummary}
            />
          )}
          {(sideMode === "away" || sideMode === "compare") && (
            <ShotMapSectionCard
              dark={dark}
              title={`Shot Map & Hiệu suất Dứt điểm — ${fx.awayTeam || "Đội khách"}`}
              accentColor={awayColor}
              summary={awayShotSummary}
              liveText={data.awayShotMap.performanceSummary}
            />
          )}
        </div>
      )}

      {/* ==================== SECTION 3: ACTION ZONES 3-THIRD PITCH & KEY FINDINGS ==================== */}
      {showZones && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
          <div className="xl:col-span-7 surface-card rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="text-[13.5px] font-bold ink-primary flex items-center gap-2">
                  <BarChart3 className="w-4 h-4 text-accent" />
                  Kiểm soát 3 Khu vực Sân (Action Zones)
                </h2>
                <p className="text-[11.5px] ink-muted mt-0.5">
                  {actionZoneDom.verdictVi}
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {actionZoneDom.tagsVi.slice(0, 2).map((tag) => (
                  <span
                    key={tag}
                    className="px-2.5 py-1 rounded-xl text-[10.5px] font-bold bg-accent-soft text-accent"
                  >
                    {tag}
                  </span>
                ))}
              </div>
            </div>

            {/* 3-Third Dominance Visual Pitch */}
            <div className="rounded-2xl overflow-hidden surface-well p-2">
              <svg
                viewBox="0 0 600 220"
                className="w-full h-[185px] sm:h-[210px] select-none rounded-xl"
                role="img"
                aria-label="Action Zones 3 khu vực sân"
              >
                <rect x="0" y="0" width="600" height="220" rx="12" fill={pitchBg} />

                {actionZoneDom.thirds.map((th, idx) => {
                  const zoneW = 556 / 3;
                  const x = 22 + idx * zoneW;
                  const fill =
                    th.winner === "home"
                      ? dark
                        ? "rgba(34,211,107,0.22)"
                        : "rgba(34,211,107,0.24)"
                      : th.winner === "away"
                      ? dark
                        ? "rgba(56,189,248,0.22)"
                        : "rgba(56,189,248,0.24)"
                      : dark
                      ? "rgba(255,255,255,0.06)"
                      : "rgba(15,23,42,0.06)";

                  return (
                    <g key={th.key}>
                      <rect
                        x={x + 2}
                        y={20}
                        width={zoneW - 4}
                        height={162}
                        rx="8"
                        fill={fill}
                      />
                      <text
                        x={x + zoneW / 2}
                        y={48}
                        textAnchor="middle"
                        fill={dark ? "#cbd5e1" : "#334155"}
                        fontSize="11"
                        fontWeight="700"
                      >
                        {th.labelVi}
                      </text>
                      {/* Home % */}
                      <text
                        x={x + zoneW / 2}
                        y={98}
                        textAnchor="middle"
                        fill={dark ? "#6ee7b7" : "#047857"}
                        fontSize="24"
                        fontWeight="900"
                      >
                        {actionZoneDom.hasData ? `${th.homePct}%` : "—"}
                      </text>
                      <text
                        x={x + zoneW / 2}
                        y={114}
                        textAnchor="middle"
                        fill={dark ? "#94a3b8" : "#475569"}
                        fontSize="9.5"
                        fontWeight="600"
                      >
                        {shortPlayerName(fx.homeTeam || "Đội nhà")}
                      </text>
                      {/* Away % */}
                      <text
                        x={x + zoneW / 2}
                        y={148}
                        textAnchor="middle"
                        fill={dark ? "#7dd3fc" : "#0369a1"}
                        fontSize="17"
                        fontWeight="800"
                      >
                        {actionZoneDom.hasData ? `${th.awayPct}%` : "—"}
                      </text>
                      <text
                        x={x + zoneW / 2}
                        y={164}
                        textAnchor="middle"
                        fill={dark ? "#94a3b8" : "#475569"}
                        fontSize="9.5"
                        fontWeight="600"
                      >
                        {shortPlayerName(fx.awayTeam || "Đội khách")}
                      </text>
                    </g>
                  );
                })}

                {/* Pitch boundary overlay */}
                <rect x="22" y="20" width="556" height="162" fill="none" stroke={pitchLine} strokeWidth="1.5" />
                <line x1="300" y1="20" x2="300" y2="182" stroke={pitchLine} strokeWidth="1.3" />
                <circle cx="300" cy="101" r="28" fill="none" stroke={pitchLine} strokeWidth="1.3" />

                {/* Field Tilt Footer */}
                <text
                  x="300"
                  y="206"
                  textAnchor="middle"
                  fill={dark ? "#cbd5e1" : "#334155"}
                  fontSize="10.5"
                  fontWeight="700"
                >
                  Field Tilt (Ưu thế 1/3 tấn công): {fx.homeTeam || "Đội nhà"}{" "}
                  {actionZoneDom.homeFieldTiltPct}% —{" "}
                  {actionZoneDom.awayFieldTiltPct}% {fx.awayTeam || "Đội khách"}
                </text>
              </svg>
            </div>

            {/* 3-Third Dominance Bars */}
            <div className="space-y-2 tabular-nums">
              {actionZoneDom.thirds.map((th) => (
                <div
                  key={th.key}
                  className="surface-elevated rounded-xl px-3 py-2 space-y-1.5"
                >
                  <div className="flex items-center justify-between text-[11.5px]">
                    <span className="font-bold text-emerald-400">
                      {th.homePct}%
                    </span>
                    <span className="font-semibold ink-secondary">
                      {th.labelVi}
                    </span>
                    <span className="font-bold text-sky-400">{th.awayPct}%</span>
                  </div>
                  <div className="h-2 rounded-full overflow-hidden surface-well flex">
                    <div
                      className="h-full bg-emerald-400"
                      style={{ width: `${th.homeSharePct}%` }}
                    />
                    <div
                      className="h-full bg-sky-400"
                      style={{ width: `${th.awaySharePct}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Right: FM27 Live PerformanceSummary & PostMatchAnalysisKeyFindings */}
          <div className="xl:col-span-5 surface-card rounded-2xl p-5 flex flex-col justify-between space-y-4">
            <div className="space-y-3">
              <h2 className="text-[13.5px] font-bold ink-primary flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-accent" />
                Nhận định Trực tiếp từ Phân tích Sau trận FM27
              </h2>

              {actionZoneDom.liveSummary || fx.summary ? (
                <div className="surface-elevated rounded-2xl p-4 space-y-1.5">
                  <div className="text-[10.5px] font-bold uppercase text-accent">
                    Tóm tắt Vùng hoạt động
                  </div>
                  <p className="text-[12.5px] ink-primary leading-relaxed">
                    {actionZoneDom.liveSummary || fx.summary}
                  </p>
                </div>
              ) : (
                <div className="surface-well rounded-2xl p-4 text-[12px] ink-muted">
                  Trận đấu này không có đoạn tóm tắt tự động từ FM27 Data Hub.
                </div>
              )}

              <div className="space-y-2">
                <div className="text-[11.5px] font-bold ink-secondary">
                  Nhận định chiến thuật sau trận
                </div>
                {fx.keyFindings.length > 0 ? (
                  <div className="space-y-2">
                    {fx.keyFindings.map((finding, idx) => (
                      <div
                        key={`kf_${idx}`}
                        className="surface-elevated rounded-xl px-3.5 py-2.5 text-[12px] ink-primary flex items-start gap-2.5 leading-relaxed"
                      >
                        <span className="w-5 h-5 rounded-lg bg-accent-soft text-accent text-[10.5px] font-extrabold flex items-center justify-center shrink-0 mt-0.5 tabular-nums">
                          {idx + 1}
                        </span>
                        <span>{finding}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="surface-well rounded-xl p-3 text-[11.5px] ink-muted">
                    Không có mục Key Findings bổ sung — sử dụng các chỉ số Pass
                    Map, Shot Map và Field Tilt để đánh giá trực tiếp.
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==================== SECTION 4: PLAYER HEAT RADAR & MOMENTUM / xG STORY ==================== */}
      {showHeatMomentum && (() => {
        const momentumCard = (
          <div
            className={`${
              sideMode === "compare" ? "" : "xl:col-span-6"
            } surface-card rounded-2xl p-5 flex flex-col justify-between space-y-4`}
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="text-[13.5px] font-bold ink-primary flex items-center gap-2">
                  <TrendingUp className="w-4 h-4 text-accent" />
                  Động lượng Trận đấu & Biểu đồ xG Story
                </h2>
                <p className="text-[11.5px] ink-muted mt-0.5">
                  Biến thiên thế trận & tích lũy xG từ phút 5&apos; đến 90&apos; (Đội nhà màu xanh lá · Đội khách màu xanh dương).
                </p>
              </div>
              {momentumSeries && (
                <span className="px-2.5 py-1 rounded-xl text-[10.5px] font-bold surface-elevated ink-secondary">
                  {momentumSeries.isLive
                    ? "Dữ liệu Live FM27"
                    : "Tổng hợp từ xG & Action Zones"}
                </span>
              )}
            </div>

            {momentumSeries && momentumSeries.points.length > 0 && (
              <>
                <div className="rounded-2xl surface-well p-3 space-y-2">
                  {/* Hover readout */}
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px] min-h-[20px] tabular-nums">
                    {hoveredMomentum ? (
                      <>
                        <span className="font-bold ink-primary flex items-center gap-1.5">
                          <Activity className="w-3.5 h-3.5 text-accent" />
                          Phút {hoveredMomentum.minute}&apos;
                          {hoveredMomentum.event && (
                            <span className="text-amber-400 font-semibold">
                              · {hoveredMomentum.event}
                            </span>
                          )}
                        </span>
                        <span className="ink-secondary">
                          xG:{" "}
                          <strong className="text-emerald-400">
                            {hoveredMomentum.homeXg.toFixed(2)}
                          </strong>{" "}
                          —{" "}
                          <strong className="text-sky-400">
                            {hoveredMomentum.awayXg.toFixed(2)}
                          </strong>{" "}
                          · Delta {fmtSigned(hoveredMomentum.delta, 0)}
                        </span>
                      </>
                    ) : (
                      <>
                        <span className="ink-muted">
                          Rê chuột lên biểu đồ để xem diễn biến từng mốc 5 phút.
                        </span>
                        <span className="ink-secondary font-semibold">
                          Cuối trận: {momentumSeries.finalHomeXg.toFixed(2)} vs{" "}
                          {momentumSeries.finalAwayXg.toFixed(2)} xG
                        </span>
                      </>
                    )}
                  </div>

                  {/* Combined Momentum Bars + Cumulative xG Story SVG */}
                  <svg
                    viewBox="0 0 540 280"
                    className="w-full h-[240px] sm:h-[260px] select-none"
                    role="img"
                    aria-label="Biểu đồ Match Momentum và xG Story"
                  >
                    {/* Top section (y: 16..136): Cumulative xG Story */}
                    {(() => {
                      const pts = momentumSeries.points;
                      const maxXg = Math.max(
                        0.6,
                        momentumSeries.finalHomeXg,
                        momentumSeries.finalAwayXg
                      );
                      const xOf = (idx: number) =>
                        36 +
                        (pts.length <= 1
                          ? 0
                          : (idx / (pts.length - 1)) * 484);
                      const yXg = (xgVal: number) =>
                        126 - (xgVal / (maxXg * 1.12)) * 102;

                      const homePath = pts
                        .map(
                          (p, i) =>
                            `${i === 0 ? "M" : "L"} ${xOf(i).toFixed(1)} ${yXg(
                              p.homeXg
                            ).toFixed(1)}`
                        )
                        .join(" ");
                      const awayPath = pts
                        .map(
                          (p, i) =>
                            `${i === 0 ? "M" : "L"} ${xOf(i).toFixed(1)} ${yXg(
                              p.awayXg
                            ).toFixed(1)}`
                        )
                        .join(" ");

                      const midMomY = 204;
                      const barW = Math.max(10, 440 / pts.length - 4);

                      return (
                        <>
                          {/* xG Grid lines */}
                          {[0, 0.5, 1].map((frac) => {
                            const gv = maxXg * frac;
                            const gy = yXg(gv);
                            return (
                              <g key={`xggrid_${frac}`}>
                                <line
                                  x1="36"
                                  y1={gy}
                                  x2="520"
                                  y2={gy}
                                  stroke={
                                    dark
                                      ? "rgba(255,255,255,0.08)"
                                      : "rgba(15,23,42,0.09)"
                                  }
                                  strokeDasharray="3 3"
                                />
                                <text
                                  x="30"
                                  y={gy + 3.5}
                                  textAnchor="end"
                                  fill={dark ? "#656e85" : "#64748b"}
                                  fontSize="9"
                                  fontWeight="600"
                                >
                                  {gv.toFixed(1)}
                                </text>
                              </g>
                            );
                          })}

                          {/* xG Curves */}
                          <path
                            d={homePath}
                            fill="none"
                            stroke={homeColor}
                            strokeWidth="2.6"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                          <path
                            d={awayPath}
                            fill="none"
                            stroke={awayColor}
                            strokeWidth="2.6"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />

                          {/* Momentum zero-axis */}
                          <line
                            x1="36"
                            y1={midMomY}
                            x2="520"
                            y2={midMomY}
                            stroke={
                              dark
                                ? "rgba(255,255,255,0.16)"
                                : "rgba(15,23,42,0.18)"
                            }
                            strokeWidth="1.2"
                          />

                          {/* Momentum Bars & Interactive Hit Columns */}
                          {pts.map((pt, i) => {
                            const cx = xOf(i);
                            const barH = Math.min(
                              52,
                              (Math.abs(pt.delta) / 70) * 52
                            );
                            const isHomeDom = pt.delta >= 0;
                            const isHover = hoveredMomentum?.minute === pt.minute;

                            return (
                              <g
                                key={`mom_${pt.minute}`}
                                className="cursor-pointer"
                                onMouseEnter={() => setHoveredMomentum(pt)}
                                onMouseLeave={() => setHoveredMomentum(null)}
                              >
                                {isHover && (
                                  <rect
                                    x={cx - barW * 0.65}
                                    y="16"
                                    width={barW * 1.3}
                                    height="244"
                                    rx="4"
                                    fill={
                                      dark
                                        ? "rgba(255,255,255,0.05)"
                                        : "rgba(15,23,42,0.05)"
                                    }
                                  />
                                )}
                                <rect
                                  x={cx - barW / 2}
                                  y={isHomeDom ? midMomY - barH : midMomY}
                                  width={barW}
                                  height={Math.max(3, barH)}
                                  rx="3"
                                  fill={isHomeDom ? homeColor : awayColor}
                                  fillOpacity={isHover ? 0.95 : 0.72}
                                />
                                {/* Goal indicator dot on xG curve */}
                                {pt.event && (
                                  <circle
                                    cx={cx}
                                    cy={
                                      pt.event.includes(fx.homeTeam || "Đội nhà")
                                        ? yXg(pt.homeXg)
                                        : yXg(pt.awayXg)
                                    }
                                    r="4.5"
                                    fill="#f59e0b"
                                    stroke={dark ? "#0f1218" : "#ffffff"}
                                    strokeWidth="1.5"
                                  />
                                )}
                                {/* Minute ticks every 15 mins */}
                                {pt.minute % 15 === 0 && (
                                  <text
                                    x={cx}
                                    y="272"
                                    textAnchor="middle"
                                    fill={dark ? "#959eb3" : "#475569"}
                                    fontSize="9.5"
                                    fontWeight="700"
                                  >
                                    {pt.minute}&apos;
                                  </text>
                                )}
                              </g>
                            );
                          })}

                          {/* Axis Labels */}
                          <text x="40" y="24" fill={dark ? "#959eb3" : "#475569"} fontSize="9.5" fontWeight="700">
                            xG Tích lũy
                          </text>
                          <text x="40" y="156" fill={dark ? "#959eb3" : "#475569"} fontSize="9.5" fontWeight="700">
                            Momentum (+ {shortPlayerName(fx.homeTeam || "Nhà")} / - {shortPlayerName(fx.awayTeam || "Khách")})
                          </text>
                        </>
                      );
                    })()}
                  </svg>
                </div>

                {/* Momentum Summary KPIs */}
                <div className="grid grid-cols-3 gap-2.5 tabular-nums">
                  <div className="surface-elevated rounded-xl p-2.5 text-center">
                    <div className="text-[10px] ink-muted font-semibold uppercase">
                      Áp đảo Thế trận
                    </div>
                    <div className="text-[12.5px] font-extrabold mt-0.5">
                      <span className={dark ? "text-emerald-300" : "text-emerald-700"}>
                        {momentumSeries.homeDominancePct}%
                      </span>{" "}
                      <span className="ink-muted">—</span>{" "}
                      <span className={dark ? "text-sky-300" : "text-sky-700"}>
                        {momentumSeries.awayDominancePct}%
                      </span>
                    </div>
                  </div>
                  <div className="surface-elevated rounded-xl p-2.5 text-center">
                    <div className="text-[10px] ink-muted font-semibold uppercase">
                      Đỉnh {shortPlayerName(fx.homeTeam || "Nhà")}
                    </div>
                    <div className="text-[12.5px] font-extrabold text-emerald-400 mt-0.5">
                      Phút {momentumSeries.peakHomeMinute}&apos;
                    </div>
                  </div>
                  <div className="surface-elevated rounded-xl p-2.5 text-center">
                    <div className="text-[10px] ink-muted font-semibold uppercase">
                      Đỉnh {shortPlayerName(fx.awayTeam || "Khách")}
                    </div>
                    <div className="text-[12.5px] font-extrabold text-sky-400 mt-0.5">
                      Phút {momentumSeries.peakAwayMinute}&apos;
                    </div>
                  </div>
                </div>
              </>
            )}
          </div>
        );

        if (sideMode === "compare") {
          return (
            <div className="space-y-4">
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                <PlayerHeatRadarCard
                  dark={dark}
                  title={`Heat Radar — ${fx.homeTeam || "Đội nhà"}`}
                  teamDotColor={homeColor}
                  players={homeHeatPlayers}
                  selectedKey={selectedHomeHeatKey}
                  onSelectKey={setSelectedHomeHeatKey}
                  onOpenEntity={onOpenEntity}
                />
                <PlayerHeatRadarCard
                  dark={dark}
                  title={`Heat Radar — ${fx.awayTeam || "Đội khách"}`}
                  teamDotColor={awayColor}
                  players={awayHeatPlayers}
                  selectedKey={selectedAwayHeatKey}
                  onSelectKey={setSelectedAwayHeatKey}
                  onOpenEntity={onOpenEntity}
                />
              </div>
              {momentumCard}
            </div>
          );
        }

        return (
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
            <div className="xl:col-span-6">
              <PlayerHeatRadarCard
                dark={dark}
                title="Bản đồ Nhiệt & Hoạt động Cầu thủ (Heat Radar)"
                players={activeHeatPlayers}
                selectedKey={
                  heatSideFilter === "away"
                    ? selectedAwayHeatKey
                    : selectedHomeHeatKey
                }
                onSelectKey={
                  heatSideFilter === "away"
                    ? setSelectedAwayHeatKey
                    : setSelectedHomeHeatKey
                }
                onOpenEntity={onOpenEntity}
                headerRight={
                  <div className="surface-well rounded-xl p-0.5 inline-flex items-center gap-0.5">
                    {(
                      [
                        { id: "home", label: "Đội nhà" },
                        { id: "away", label: "Đội khách" },
                      ] as const
                    ).map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => setHeatSideFilter(s.id)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                          heatSideFilter === s.id
                            ? "bg-accent"
                            : "ink-secondary hover:ink-primary"
                        }`}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>
                }
              />
            </div>
            {momentumCard}
          </div>
        );
      })()}
    </div>
  );
};
