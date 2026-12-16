import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Calendar,
  Crosshair,
  Eye,
  EyeOff,
  Flame,
  HeartPulse,
  Loader2,
  MapPin,
  Pause,
  Play,
  Radio,
  RefreshCw,
  Shield,
  ShieldAlert,
  Sparkles,
  TrendingDown,
  Users,
  Zap,
} from "lucide-react";
import type { RamDirectBatchEdit, SquadPlayer } from "../types";
import { bridgeApi } from "../api";
import { formatIsoDateDisplay } from "../utils/fieldMeta";
import {
  analyzeLiveMatchAlerts,
  buildStandbyLiveMatchFromSquad,
  createDemoLiveMatch,
  formatMatchPeriodLabel,
  type LiveMatchAlert,
  type LiveMatchEvent,
  type LiveMatchPlayer,
  type LiveMatchResponse,
  type MomentumPoint,
} from "../utils/liveMatch";
import { ClubCrest, GameAvatar } from "./GameAvatar";
import { XgRaceChart } from "./charts/XgRaceChart";
import { TouchlineConsolePanel } from "./TouchlineConsolePanel";
import {
  createStandbyDugoutResponse,
  type TouchlineActionOp,
} from "../utils/touchlineConsole";

type LiveMatchWithMeta = LiveMatchResponse & {
  competition?: string;
  competitionName?: string;
  competitionUid?: number;
  homeTeamUid?: number;
  awayTeamUid?: number;
};

export interface LiveMatchPanelProps {
  dark: boolean;
  connected: boolean;
  clubName?: string;
  gameDate?: string;
  squad: SquadPlayer[];
  compact?: boolean;
  readOnlyMode?: boolean;
  bridgeVersion?: string;
  onFetchLiveMatch: () => Promise<LiveMatchResponse | null>;
  onHealPlayer?: (playerRefKey: string, name: string) => Promise<void>;
  onMaxFitnessPlayer?: (playerRefKey: string, name: string) => Promise<void>;
  onOpenPlayer?: (refKey: string, name: string) => void;
  onToast?: (
    title: string,
    detail?: string,
    tone?: "success" | "error" | "info" | "warning"
  ) => void;
  renderAvatar?: (
    uid: number,
    name: string,
    kind: "person" | "club"
  ) => React.ReactNode;
}

const POLL_INTERVAL_MS = 4000;

function extractUidFromRefKey(
  refKey?: string,
  explicitUid?: number
): number | undefined {
  if (
    typeof explicitUid === "number" &&
    Number.isFinite(explicitUid) &&
    explicitUid > 0
  ) {
    return Math.trunc(explicitUid);
  }
  const m = refKey?.match(/_(\d+)$/);
  if (!m) return undefined;
  const parsed = Number(m[1]);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

function getRatingPillClass(rating: number, dark: boolean): string {
  if (!rating || rating <= 0) return "surface-elevated ink-muted";
  if (rating >= 7.5) {
    return dark
      ? "bg-emerald-500/22 text-emerald-300"
      : "bg-emerald-500/16 text-emerald-700";
  }
  if (rating >= 6.9) {
    return dark ? "bg-sky-500/20 text-sky-300" : "bg-sky-500/15 text-sky-700";
  }
  if (rating >= 6.4) {
    return dark
      ? "bg-amber-500/20 text-amber-300"
      : "bg-amber-500/16 text-amber-700";
  }
  return dark ? "bg-rose-500/22 text-rose-300" : "bg-rose-500/16 text-rose-700";
}

function getStaminaBarColor(condition: number): string {
  if (condition >= 78) return "bg-emerald-500";
  if (condition >= 68) return "bg-amber-500";
  return "bg-rose-500";
}

function getStaminaTextClass(condition: number, dark: boolean): string {
  if (condition >= 78) return dark ? "text-emerald-300" : "text-emerald-700";
  if (condition >= 68) return dark ? "text-amber-300" : "text-amber-700";
  return dark ? "text-rose-300" : "text-rose-700";
}

function getAlertTone(
  severity: LiveMatchAlert["severity"],
  dark: boolean
): {
  cardBg: string;
  badgeBg: string;
  label: string;
} {
  if (severity === "critical") {
    return {
      cardBg: dark ? "bg-rose-500/10" : "bg-rose-500/8",
      badgeBg: dark
        ? "bg-rose-500/22 text-rose-300"
        : "bg-rose-500/16 text-rose-700",
      label: "Khẩn cấp",
    };
  }
  if (severity === "warning") {
    return {
      cardBg: dark ? "bg-amber-500/10" : "bg-amber-500/8",
      badgeBg: dark
        ? "bg-amber-500/22 text-amber-300"
        : "bg-amber-500/16 text-amber-700",
      label: "Cảnh báo",
    };
  }
  return {
    cardBg: dark ? "bg-sky-500/10" : "bg-sky-500/8",
    badgeBg: dark ? "bg-sky-500/22 text-sky-300" : "bg-sky-500/16 text-sky-700",
    label: "Khai thác",
  };
}

function getEventBadgeLabel(type: LiveMatchEvent["type"]): string {
  switch (type) {
    case "goal":
      return "Bàn thắng";
    case "yellow":
      return "Thẻ vàng";
    case "red":
      return "Thẻ đỏ";
    case "sub":
      return "Thay người";
    case "injury":
      return "Chấn thương";
    default:
      return "Cơ hội";
  }
}

// ---------------------------------------------------------------------------
// SVG Momentum Wave Chart Sub-component
// ---------------------------------------------------------------------------

interface MomentumWaveChartProps {
  momentum: MomentumPoint[];
  events: LiveMatchEvent[];
  currentMinute: number;
  isHomeManaged: boolean;
  managedName: string;
  opponentName: string;
  dark: boolean;
  compact: boolean;
}

function MomentumWaveChart({
  momentum,
  events,
  currentMinute,
  isHomeManaged,
  managedName,
  opponentName,
  dark,
  compact,
}: MomentumWaveChartProps) {
  const [hoveredPoint, setHoveredPoint] = useState<MomentumPoint | null>(null);
  const [hoveredEvent, setHoveredEvent] = useState<LiveMatchEvent | null>(null);

  const maxMinute = useMemo(() => {
    let maxM = Math.max(90, currentMinute || 0);
    for (const pt of momentum) {
      if (pt.minute > maxM) maxM = pt.minute;
    }
    for (const ev of events) {
      if (ev.minute > maxM) maxM = ev.minute;
    }
    return maxM > 95 ? 120 : 90;
  }, [momentum, events, currentMinute]);

  const managedSide: "home" | "away" = isHomeManaged ? "home" : "away";

  const width = 360;
  const height = compact ? 104 : 118;
  const padX = 12;
  const padTop = 16;
  const padBottom = 20;
  const plotW = width - padX * 2;
  const plotH = height - padTop - padBottom;
  const midY = padTop + plotH / 2;
  const maxBarH = plotH / 2 - 4;

  const toX = (minute: number) =>
    padX + (Math.max(0, Math.min(maxMinute, minute)) / maxMinute) * plotW;

  const barW = useMemo(() => {
    if (momentum.length <= 1) return 8;
    const avgGap = plotW / Math.max(momentum.length, 16);
    return Math.max(4, Math.min(11, avgGap * 0.68));
  }, [momentum.length, plotW]);

  const ticks = maxMinute > 95 ? [0, 30, 45, 75, 90, 120] : [0, 15, 30, 45, 60, 75, 90];

  const baselineStroke = dark
    ? "rgba(255,255,255,0.12)"
    : "rgba(15,23,42,0.12)";
  const gridStroke = dark
    ? "rgba(255,255,255,0.06)"
    : "rgba(15,23,42,0.06)";
  const tickColor = dark ? "#8892a8" : "#64748b";

  return (
    <div className="surface-card rounded-2xl p-3 space-y-2">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-1.5 min-w-0">
          <Activity className="w-3.5 h-3.5 text-accent shrink-0" />
          <span className="text-[11px] font-bold ink-primary tracking-tight">
            Biểu đồ Thế trận (Momentum)
          </span>
        </div>

        <div className="flex items-center gap-2.5 text-[10px] font-semibold">
          <span className="inline-flex items-center gap-1 ink-secondary">
            <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
            <span className="truncate max-w-[96px]">{managedName}</span>
          </span>
          <span className="inline-flex items-center gap-1 ink-secondary">
            <span className="w-2 h-2 rounded-full bg-rose-500 shrink-0" />
            <span className="truncate max-w-[96px]">{opponentName}</span>
          </span>
        </div>
      </div>

      {/* Hover readout bar */}
      <div className="surface-well rounded-xl px-2.5 py-1.5 min-h-[26px] flex items-center justify-between gap-2 text-[10.5px]">
        {hoveredEvent ? (
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="font-bold text-accent tabular-nums shrink-0">
              {hoveredEvent.minute}&apos;
            </span>
            <span className="font-semibold ink-primary truncate">
              {hoveredEvent.text}
            </span>
          </div>
        ) : hoveredPoint ? (
          <div className="flex items-center justify-between w-full gap-2">
            <span className="ink-secondary tabular-nums">
              Phút <strong className="ink-primary">{hoveredPoint.minute}&apos;</strong>
            </span>
            <span
              className={`font-bold tabular-nums ${
                hoveredPoint.value >= 0
                  ? dark
                    ? "text-emerald-300"
                    : "text-emerald-700"
                  : dark
                  ? "text-rose-300"
                  : "text-rose-700"
              }`}
            >
              {hoveredPoint.value >= 0 ? "+" : ""}
              {hoveredPoint.value} (
              {hoveredPoint.value >= 0 ? managedName : opponentName})
            </span>
          </div>
        ) : (
          <span className="ink-muted">
            Di chuột vào cột thế trận hoặc biểu tượng sự kiện để xem chi tiết
          </span>
        )}
      </div>

      {/* Responsive SVG Chart */}
      <div className="w-full overflow-hidden rounded-xl surface-well px-1 py-1">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-auto block select-none"
          role="img"
          aria-label="Biểu đồ thế trận trận đấu"
        >
          {/* Half-time vertical guide */}
          <line
            x1={toX(45)}
            y1={padTop}
            x2={toX(45)}
            y2={padTop + plotH}
            stroke={gridStroke}
            strokeDasharray="3 3"
            strokeWidth={1}
          />

          {/* Current minute vertical marker */}
          {currentMinute > 0 && currentMinute <= maxMinute && (
            <line
              x1={toX(currentMinute)}
              y1={padTop - 2}
              x2={toX(currentMinute)}
              y2={padTop + plotH}
              stroke="rgba(34, 211, 107, 0.35)"
              strokeWidth={1.25}
            />
          )}

          {/* Center neutral axis */}
          <line
            x1={padX}
            y1={midY}
            x2={width - padX}
            y2={midY}
            stroke={baselineStroke}
            strokeWidth={1}
          />

          {/* Momentum Bars */}
          {momentum.length === 0 ? (
            <text
              x={width / 2}
              y={midY + 3}
              textAnchor="middle"
              fill={tickColor}
              fontSize="10"
            >
              Đang thu thập dữ liệu thế trận...
            </text>
          ) : (
            momentum.map((pt, idx) => {
              const cx = toX(pt.minute);
              const clamped = Math.max(-100, Math.min(100, pt.value));
              const h = Math.max(2.5, (Math.abs(clamped) / 100) * maxBarH);
              const isPos = clamped >= 0;
              const y = isPos ? midY - h : midY;
              const isLatest = idx === momentum.length - 1;
              const fill = isPos
                ? isLatest
                  ? "#22d36b"
                  : dark
                  ? "rgba(34, 211, 107, 0.78)"
                  : "rgba(16, 185, 129, 0.82)"
                : isLatest
                ? "#f43f5e"
                : Math.abs(clamped) >= 35
                ? dark
                  ? "rgba(244, 63, 94, 0.82)"
                  : "rgba(225, 29, 72, 0.78)"
                : dark
                ? "rgba(245, 158, 11, 0.72)"
                : "rgba(217, 119, 6, 0.74)";

              return (
                <rect
                  key={`${pt.minute}-${idx}`}
                  x={cx - barW / 2}
                  y={y}
                  width={barW}
                  height={h}
                  rx={2}
                  fill={fill}
                  className="cursor-pointer transition-opacity hover:opacity-100"
                  opacity={
                    hoveredPoint && hoveredPoint !== pt ? 0.55 : 0.95
                  }
                  onMouseEnter={() => {
                    setHoveredEvent(null);
                    setHoveredPoint(pt);
                  }}
                  onMouseLeave={() => setHoveredPoint(null)}
                >
                  <title>{`${pt.minute}': ${clamped >= 0 ? "+" : ""}${clamped}`}</title>
                </rect>
              );
            })
          )}

          {/* Event Markers along top (managed side) & bottom (opponent side) */}
          {events.map((ev, idx) => {
            const cx = toX(ev.minute);
            const isManagedEvent = ev.side === managedSide;
            const cy = isManagedEvent ? padTop - 6 : padTop + plotH + 1;

            if (ev.type === "goal") {
              return (
                <g
                  key={`ev-${idx}`}
                  className="cursor-pointer"
                  onMouseEnter={() => {
                    setHoveredPoint(null);
                    setHoveredEvent(ev);
                  }}
                  onMouseLeave={() => setHoveredEvent(null)}
                >
                  <circle
                    cx={cx}
                    cy={cy}
                    r={4.5}
                    fill={isManagedEvent ? "#22d36b" : "#f43f5e"}
                  />
                  <circle cx={cx} cy={cy} r={1.8} fill="#ffffff" />
                  <title>{`${ev.minute}' [Bàn thắng] ${ev.text}`}</title>
                </g>
              );
            }

            if (ev.type === "yellow" || ev.type === "red") {
              return (
                <g
                  key={`ev-${idx}`}
                  className="cursor-pointer"
                  onMouseEnter={() => {
                    setHoveredPoint(null);
                    setHoveredEvent(ev);
                  }}
                  onMouseLeave={() => setHoveredEvent(null)}
                >
                  <rect
                    x={cx - 3}
                    y={cy - 4}
                    width={6}
                    height={8}
                    rx={1.2}
                    fill={ev.type === "red" ? "#ef4444" : "#f59e0b"}
                  />
                  <title>{`${ev.minute}' [${getEventBadgeLabel(ev.type)}] ${ev.text}`}</title>
                </g>
              );
            }

            return (
              <g
                key={`ev-${idx}`}
                className="cursor-pointer"
                onMouseEnter={() => {
                  setHoveredPoint(null);
                  setHoveredEvent(ev);
                }}
                onMouseLeave={() => setHoveredEvent(null)}
              >
                <circle
                  cx={cx}
                  cy={cy}
                  r={3}
                  fill={ev.type === "injury" ? "#fb7185" : "#38bdf8"}
                />
                <title>{`${ev.minute}' [${getEventBadgeLabel(ev.type)}] ${ev.text}`}</title>
              </g>
            );
          })}

          {/* Timeline Minute Ticks */}
          {ticks.map((m) => (
            <text
              key={`tick-${m}`}
              x={toX(m)}
              y={height - 4}
              textAnchor={m === 0 ? "start" : m === maxMinute ? "end" : "middle"}
              fill={tickColor}
              fontSize="8.5"
              fontWeight="600"
            >
              {m === 45 ? "HT" : `${m}'`}
            </text>
          ))}
        </svg>
      </div>

      {/* Recent Match Events Strip */}
      {events.length > 0 && (
        <div className="flex flex-wrap gap-1.5 pt-0.5">
          {events
            .slice(-4)
            .reverse()
            .map((ev, idx) => {
              const badgeCls =
                ev.type === "goal"
                  ? dark
                    ? "bg-emerald-500/18 text-emerald-300"
                    : "bg-emerald-500/14 text-emerald-700"
                  : ev.type === "red" || ev.type === "injury"
                  ? dark
                    ? "bg-rose-500/18 text-rose-300"
                    : "bg-rose-500/14 text-rose-700"
                  : ev.type === "yellow"
                  ? dark
                    ? "bg-amber-500/18 text-amber-300"
                    : "bg-amber-500/14 text-amber-700"
                  : dark
                  ? "bg-sky-500/18 text-sky-300"
                  : "bg-sky-500/14 text-sky-700";

              return (
                <div
                  key={`recent-ev-${idx}`}
                  className="surface-well rounded-lg px-2 py-1 flex items-center gap-1.5 max-w-full"
                >
                  <span
                    className={`text-[9.5px] font-bold px-1.5 py-0.5 rounded-md tabular-nums shrink-0 ${badgeCls}`}
                  >
                    {ev.minute}&apos;
                  </span>
                  <span className="text-[10.5px] ink-secondary truncate">
                    {ev.text}
                  </span>
                </div>
              );
            })}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main Component: LiveMatchPanel
// ---------------------------------------------------------------------------

export function LiveMatchPanel({
  dark,
  connected,
  clubName,
  gameDate,
  squad,
  compact = false,
  readOnlyMode = false,
  bridgeVersion,
  onFetchLiveMatch,
  onHealPlayer,
  onMaxFitnessPlayer,
  onOpenPlayer,
  onToast,
  renderAvatar,
}: LiveMatchPanelProps) {
  const [liveData, setLiveData] = useState<LiveMatchResponse | null>(null);
  const [fetching, setFetching] = useState(false);
  const [autoPoll, setAutoPoll] = useState(true);
  const [demoMode, setDemoMode] = useState(false);
  const [demoData, setDemoData] = useState<LiveMatchResponse | null>(null);
  const [tableSide, setTableSide] = useState<"managed" | "opponent">("managed");
  const [busyAction, setBusyAction] = useState<Record<string, "heal" | "fit">>(
    {}
  );
  const [feedbackNote, setFeedbackNote] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const inFlightRef = useRef(false);
  const feedbackTimerRef = useRef<number | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (feedbackTimerRef.current !== null) {
        window.clearTimeout(feedbackTimerRef.current);
      }
    };
  }, []);

  const showFeedback = useCallback((msg: string) => {
    setFeedbackNote(msg);
    if (feedbackTimerRef.current !== null) {
      window.clearTimeout(feedbackTimerRef.current);
    }
    feedbackTimerRef.current = window.setTimeout(() => {
      if (mountedRef.current) setFeedbackNote(null);
      feedbackTimerRef.current = null;
    }, 3000);
  }, []);

  const fetchNow = useCallback(async () => {
    if (!connected || inFlightRef.current) return;
    inFlightRef.current = true;
    setFetching(true);
    try {
      const res = await onFetchLiveMatch();
      if (mountedRef.current && res) {
        setLiveData(res);
        // Automatically exit demo preview if a real live match begins!
        if (res.inMatch) {
          setDemoMode(false);
        }
      }
    } catch {
      // Keep previous state cleanly on transient bridge error
    } finally {
      inFlightRef.current = false;
      if (mountedRef.current) setFetching(false);
    }
  }, [connected, onFetchLiveMatch]);

  // Initial fetch when connected
  useEffect(() => {
    if (!connected) return;
    void fetchNow();
  }, [connected, fetchNow]);

  // Auto-poll every 4s ONLY while in a real live match (paused in standby & demo)
  const isRealInMatch = Boolean(liveData?.inMatch);
  useEffect(() => {
    if (!connected || !autoPoll || demoMode || !isRealInMatch) return;
    const id = window.setInterval(() => {
      void fetchNow();
    }, POLL_INTERVAL_MS);
    return () => window.clearInterval(id);
  }, [connected, autoPoll, demoMode, isRealInMatch, fetchNow]);

  // Build standby baseline from squad + merge any bridge standby metadata (nextMatch, gameDate)
  const standbyMatch = useMemo(() => {
    const base = buildStandbyLiveMatchFromSquad(
      squad,
      clubName || "CLB của bạn",
      liveData?.gameDate || gameDate || ""
    );
    if (liveData && !liveData.inMatch) {
      return {
        ...base,
        nextMatch: liveData.nextMatch ?? base.nextMatch,
        gameDate: liveData.gameDate || base.gameDate,
      };
    }
    return base;
  }, [squad, clubName, gameDate, liveData]);

  // Refresh demo snapshot when toggling demo mode on
  const handleToggleDemo = () => {
    if (demoMode) {
      setDemoMode(false);
      setDemoData(null);
      return;
    }
    setDemoData(createDemoLiveMatch(squad, clubName || "CLB của bạn"));
    setTableSide("managed");
    setDemoMode(true);
  };

  const effectiveMatch: LiveMatchResponse = demoMode
    ? demoData || createDemoLiveMatch(squad, clubName || "CLB của bạn")
    : liveData?.inMatch
    ? liveData
    : standbyMatch;

  const isLiveView = Boolean(effectiveMatch.inMatch);
  const isHomeManaged = effectiveMatch.isHomeManaged !== false;
  const managedSide: "home" | "away" = isHomeManaged ? "home" : "away";
  const opponentSide: "home" | "away" = isHomeManaged ? "away" : "home";

  const alerts = useMemo(
    () => (isLiveView ? analyzeLiveMatchAlerts(effectiveMatch) : []),
    [effectiveMatch, isLiveView]
  );

  const managedPlayers = useMemo(() => {
    const list = Array.isArray(effectiveMatch.players)
      ? effectiveMatch.players
      : [];
    return list
      .filter((p) => p.side === managedSide)
      .sort((a, b) => Number(a.isSubbedOff) - Number(b.isSubbedOff));
  }, [effectiveMatch.players, managedSide]);

  const opponentPlayers = useMemo(() => {
    const list = Array.isArray(effectiveMatch.players)
      ? effectiveMatch.players
      : [];
    return list
      .filter((p) => p.side === opponentSide)
      .sort((a, b) => Number(a.isSubbedOff) - Number(b.isSubbedOff));
  }, [effectiveMatch.players, opponentSide]);

  const displayedPlayers =
    tableSide === "managed" ? managedPlayers : opponentPlayers;

  const handleQuickRecovery = async (
    refKey: string,
    name: string,
    kind: "heal" | "fit"
  ) => {
    if (!refKey || busyAction[refKey]) return;

    // Safe local simulation when in Demo mode
    if (demoMode || effectiveMatch.isDemo) {
      setDemoData((prev) => {
        if (!prev || !prev.players) return prev;
        return {
          ...prev,
          players: prev.players.map((p) =>
            p.refKey === refKey
              ? {
                  ...p,
                  condition: kind === "fit" ? 100 : Math.max(p.condition, 90),
                  fatigue: kind === "fit" ? 0 : p.fatigue,
                  isInjured: kind === "heal" ? false : p.isInjured,
                }
              : p
          ),
        };
      });
      showFeedback(
        kind === "heal"
          ? `Mô phỏng: Đã chữa chấn thương cho ${name}`
          : `Mô phỏng: Đã hồi 100% thể lực cho ${name}`
      );
      return;
    }

    if (!connected) return;
    const handler = kind === "heal" ? onHealPlayer : onMaxFitnessPlayer;
    if (!handler) return;

    setBusyAction((prev) => ({ ...prev, [refKey]: kind }));
    try {
      await handler(refKey, name);
      showFeedback(
        kind === "heal"
          ? `Đã chữa chấn thương cho ${name}`
          : `Đã hồi 100% thể lực cho ${name}`
      );
      void fetchNow();
    } finally {
      if (mountedRef.current) {
        setBusyAction((prev) => {
          const next = { ...prev };
          delete next[refKey];
          return next;
        });
      }
    }
  };

  const [bulkBusy, setBulkBusy] = useState<string | null>(null);

  const handleBulkSideRam = async (
    targetSide: "managed" | "opponent",
    mode: "boost" | "drain"
  ) => {
    if (!connected || demoMode || bulkBusy) return;
    const list =
      targetSide === "managed"
        ? managedPlayers.filter((p) => !p.isSubbedOff)
        : opponentPlayers.filter((p) => !p.isSubbedOff);
    const edits: RamDirectBatchEdit[] = [];
    for (const p of list) {
      const uid = extractUidFromRefKey(p.refKey, p.uid);
      if (!uid || uid <= 0) continue;
      if (mode === "boost") {
        edits.push(
          { key: `lm_${uid}_cond`, uid, refKey: p.refKey, sectionGroup: "PlayerAttributeSections", path: "fitness", name: "condition", mode: "set", value: "10000" },
          { key: `lm_${uid}_sharp`, uid, refKey: p.refKey, sectionGroup: "PlayerAttributeSections", path: "fitness", name: "sharpness", mode: "set", value: "10000" },
          { key: `lm_${uid}_fat`, uid, refKey: p.refKey, sectionGroup: "PlayerAttributeSections", path: "fitness", name: "fatigue", mode: "set", value: "-300" },
          { key: `lm_${uid}_mor`, uid, refKey: p.refKey, sectionGroup: "PlayerAttributeSections", path: "fitness", name: "morale", mode: "set", value: "20" }
        );
      } else {
        edits.push(
          { key: `lm_${uid}_cond`, uid, refKey: p.refKey, sectionGroup: "PlayerAttributeSections", path: "fitness", name: "condition", mode: "set", value: "4500" },
          { key: `lm_${uid}_fat`, uid, refKey: p.refKey, sectionGroup: "PlayerAttributeSections", path: "fitness", name: "fatigue", mode: "set", value: "850" },
          { key: `lm_${uid}_mor`, uid, refKey: p.refKey, sectionGroup: "PlayerAttributeSections", path: "fitness", name: "morale", mode: "set", value: "2" }
        );
      }
    }
    if (edits.length === 0) {
      showFeedback("Chưa tìm thấy cầu thủ hợp lệ trên sân để ghi dữ liệu.");
      return;
    }
    setBulkBusy(`${targetSide}_${mode}`);
    try {
      const res = await bridgeApi.ramDirectBatch(edits);
      if (res.ok && res.applied > 0) {
        const writtenCount = new Set(
          (res.results ?? [])
            .filter((r) => r.written)
            .map((r) => r.key.split("_")[1] || r.key)
        ).size;
        showFeedback(
          mode === "boost"
            ? `Đã hồi 100% thể lực & tinh thần Max cho ${writtenCount || list.length} cầu thủ đội nhà!`
            : `Đã rút thể lực & hạ tinh thần ${writtenCount || list.length} cầu thủ đối thủ!`
        );
        void fetchNow();
      } else {
        showFeedback(
          res.error || "Chế độ ghi nhanh chưa sẵn sàng hoặc đang bật Chế độ Chỉ Đọc."
        );
      }
    } catch (e) {
      showFeedback(e instanceof Error ? e.message : String(e));
    } finally {
      if (mountedRef.current) setBulkBusy(null);
    }
  };

  const handleBulkTeamHealAndBans = async () => {
    if (!connected || demoMode || bulkBusy) return;
    setBulkBusy("team_heal_bans");
    try {
      await bridgeApi.runAction("TeamRemoveAllInjuries", "team");
      await bridgeApi.runAction("TeamRemoveAllBans", "team");
      showFeedback("Đã chữa sạch chấn thương & gỡ án phạt toàn đội!");
      void fetchNow();
    } catch (e) {
      showFeedback(e instanceof Error ? e.message : String(e));
    } finally {
      if (mountedRef.current) setBulkBusy(null);
    }
  };

  const handleDrainSingleOpponent = async (p: LiveMatchPlayer) => {
    const uid = extractUidFromRefKey(p.refKey, p.uid);
    if (!connected || demoMode || !uid) return;
    setBusyAction((prev) => ({ ...prev, [p.refKey]: "fit" }));
    try {
      const res = await bridgeApi.ramDirectBatch([
        { key: `lm_${uid}_c`, uid, refKey: p.refKey, sectionGroup: "PlayerAttributeSections", path: "fitness", name: "condition", mode: "set", value: "4500" },
        { key: `lm_${uid}_f`, uid, refKey: p.refKey, sectionGroup: "PlayerAttributeSections", path: "fitness", name: "fatigue", mode: "set", value: "850" },
        { key: `lm_${uid}_m`, uid, refKey: p.refKey, sectionGroup: "PlayerAttributeSections", path: "fitness", name: "morale", mode: "set", value: "2" },
      ]);
      showFeedback(
        res.ok && res.applied > 0
          ? `Đã rút thể lực & hạ tinh thần ${p.name}`
          : res.error || `Không thể ghi dữ liệu cho ${p.name}`
      );
      void fetchNow();
    } finally {
      if (mountedRef.current) {
        setBusyAction((prev) => {
          const next = { ...prev };
          delete next[p.refKey];
          return next;
        });
      }
    }
  };

  // Telemetry values for Live View
  const matchMeta = effectiveMatch as LiveMatchWithMeta;
  const matchCompetition = (
    matchMeta.competition ||
    matchMeta.competitionName ||
    effectiveMatch.nextMatch?.competition ||
    (!demoMode ? liveData?.nextMatch?.competition : undefined) ||
    ""
  ).trim();
  const matchCompetitionUid = extractUidFromRefKey(
    undefined,
    matchMeta.competitionUid
  );
  const homeTeamUid = extractUidFromRefKey(undefined, matchMeta.homeTeamUid);
  const awayTeamUid = extractUidFromRefKey(undefined, matchMeta.awayTeamUid);
  const homeName = effectiveMatch.homeTeamName || clubName || "Đội nhà";
  const awayName = effectiveMatch.awayTeamName || "Đối thủ";
  const managedName = isHomeManaged ? homeName : awayName;
  const opponentName = isHomeManaged ? awayName : homeName;
  const homeXg = effectiveMatch.homeXg ?? 0;
  const awayXg = effectiveMatch.awayXg ?? 0;
  const totalXg = homeXg + awayXg;
  const homeXgPct = totalXg > 0 ? Math.round((homeXg / totalXg) * 100) : 50;
  const homePoss = effectiveMatch.homePossession ?? 50;
  const awayPoss = effectiveMatch.awayPossession ?? 50;

  // Readiness values for Standby View
  const readiness = effectiveMatch.readiness ?? standbyMatch.readiness!;
  const readyRingRadius = 26;
  const readyRingCirc = 2 * Math.PI * readyRingRadius;
  const readyRingOffset =
    readyRingCirc - (readyRingCirc * Math.min(100, readiness.readyPct)) / 100;

  const touchlineOnPitchPlayers = useMemo(
    () =>
      managedPlayers
        .filter((p) => !p.isSubbedOff)
        .map((p) => ({
          name: p.name,
          position: p.position || "",
          condition: p.condition ?? 100,
          rating: p.rating ?? 0,
          yellowCard: Boolean(p.yellowCards && p.yellowCards > 0),
          injured: Boolean(p.isInjured),
          uid: p.uid,
          refKey: p.refKey,
        })),
    [managedPlayers]
  );

  const handleLoadDugout = useCallback(async () => {
    if (demoMode) {
      return {
        ...createStandbyDugoutResponse(),
        inMatch: true,
      };
    }
    return bridgeApi.getMatchDugout();
  }, [demoMode]);

  const handleRunTouchlineAction = useCallback(
    async (
      op: TouchlineActionOp,
      value?: string | number,
      _label?: string,
      refKey?: string
    ) => {
      if (demoMode) {
        return { ok: true };
      }
      const resolvedRefKey =
        refKey ||
        (op === "select_shout_player" && typeof value === "string"
          ? value
          : undefined);
      return bridgeApi.runTouchlineAction({
        op,
        value,
        ...(resolvedRefKey ? { refKey: resolvedRefKey } : {}),
      });
    },
    [demoMode]
  );

  return (
    <div className={compact ? "space-y-2.5" : "space-y-3.5"}>
      {/* 1. Compact Control Header */}
      <div className="surface-card rounded-2xl px-3 py-2 flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2 min-w-0">
          <span className="relative flex h-2.5 w-2.5 shrink-0">
            {isLiveView && (
              <span
                className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${
                  demoMode ? "bg-amber-400" : "bg-emerald-400"
                }`}
              />
            )}
            <span
              className={`relative inline-flex rounded-full h-2.5 w-2.5 ${
                isLiveView
                  ? demoMode
                    ? "bg-amber-500"
                    : "bg-emerald-500"
                  : connected
                  ? "bg-sky-500"
                  : "bg-rose-500"
              }`}
            />
          </span>

          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[12px] font-bold ink-primary leading-tight">
                Live Match 2.0
              </span>
              {demoMode ? (
                <span
                  className={`text-[9.5px] font-extrabold uppercase tracking-wide px-1.5 py-0.5 rounded-md leading-none ${
                    dark
                      ? "bg-amber-500/20 text-amber-300"
                      : "bg-amber-500/16 text-amber-700"
                  }`}
                >
                  Mô phỏng
                </span>
              ) : isLiveView ? (
                <span
                  className={`text-[9.5px] font-extrabold uppercase tracking-wide px-1.5 py-0.5 rounded-md leading-none ${
                    dark
                      ? "bg-emerald-500/20 text-emerald-300"
                      : "bg-emerald-500/16 text-emerald-700"
                  }`}
                >
                  Trực tiếp
                </span>
              ) : (
                <span className="text-[9.5px] font-bold px-1.5 py-0.5 rounded-md leading-none surface-elevated ink-secondary">
                  Chờ trận
                </span>
              )}
              {bridgeVersion && !compact && (
                <span className="text-[9.5px] ink-muted tabular-nums">
                  Bridge v{bridgeVersion}
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {/* Auto-poll toggle (active during live match, paused in standby) */}
          <button
            type="button"
            onClick={() => setAutoPoll((v) => !v)}
            title={
              isRealInMatch
                ? autoPoll
                  ? "Đang tự động cập nhật mỗi 4 giây — bấm để tạm dừng"
                  : "Đang tạm dừng tự động cập nhật — bấm để bật lại"
                : "Tự động cập nhật 4s sẽ kích hoạt khi vào trận đấu trực tiếp"
            }
            className={`rounded-xl h-8 px-2.5 text-[10.5px] font-semibold inline-flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer whitespace-nowrap ${
              autoPoll && isRealInMatch && !demoMode
                ? "bg-accent-soft text-accent"
                : "btn-tonal ink-secondary"
            }`}
          >
            {autoPoll ? (
              <Pause className="w-3 h-3 shrink-0" />
            ) : (
              <Play className="w-3 h-3 shrink-0" />
            )}
            <span>
              {autoPoll
                ? isRealInMatch && !demoMode
                  ? "Tự động 4s"
                  : "Chờ trận (4s)"
                : "Tạm dừng"}
            </span>
          </button>

          {/* Manual Refresh */}
          <button
            type="button"
            onClick={() => void fetchNow()}
            disabled={!connected || fetching}
            title="Kiểm tra & làm mới dữ liệu trận đấu ngay"
            className="btn-tonal rounded-xl h-8 px-2.5 text-[10.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed"
          >
            <RefreshCw
              className={`w-3 h-3 shrink-0 ${fetching ? "animate-spin" : ""}`}
            />
            {!compact && <span>Làm mới</span>}
          </button>

          {/* Exit Demo button if currently previewing */}
          {demoMode && (
            <button
              type="button"
              onClick={handleToggleDemo}
              title="Thoát chế độ mô phỏng"
              className={`rounded-xl h-8 px-2.5 text-[10.5px] font-bold inline-flex items-center gap-1 transition-all active:scale-95 cursor-pointer whitespace-nowrap ${
                dark
                  ? "bg-amber-500/20 hover:bg-amber-500/30 text-amber-300"
                  : "bg-amber-500/16 hover:bg-amber-500/24 text-amber-700"
              }`}
            >
              <EyeOff className="w-3 h-3 shrink-0" />
              <span>Thoát Demo</span>
            </button>
          )}
        </div>
      </div>

      {/* Inline Action Feedback Toast */}
      {feedbackNote && (
        <div
          className={`rounded-xl px-3 py-1.5 text-[11px] font-semibold flex items-center gap-1.5 ${
            dark
              ? "bg-emerald-500/16 text-emerald-300"
              : "bg-emerald-500/14 text-emerald-700"
          }`}
        >
          <Sparkles className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">{feedbackNote}</span>
        </div>
      )}

      {/* ================================================================= */}
      {/* LIVE MATCH TELEMETRY MODE                                         */}
      {/* ================================================================= */}
      {isLiveView ? (
        <>
          {/* 2. Broadcast Scoreboard + Live xG */}
          <section className="surface-hero rounded-2xl p-3.5 space-y-3">
            {/* Competition Logo Header Badge */}
            {matchCompetition && (
              <div className="flex items-center justify-center">
                <span className="surface-well inline-flex items-center gap-2 pl-1.5 pr-3 py-1 rounded-full max-w-full">
                  <GameAvatar
                    uid={matchCompetitionUid}
                    kind="competition"
                    name={matchCompetition}
                    size="sm"
                    dark={dark}
                  />
                  <span className="text-[11px] font-bold ink-primary truncate">
                    {matchCompetition}
                  </span>
                </span>
              </div>
            )}

            {/* Period & Pulsing Minute Header */}
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10.5px] font-bold uppercase tracking-wider ink-secondary">
                {formatMatchPeriodLabel(effectiveMatch.period)}
              </span>

              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-extrabold tabular-nums ${
                  dark
                    ? "bg-emerald-500/20 text-emerald-300"
                    : "bg-emerald-500/16 text-emerald-700"
                }`}
              >
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                {effectiveMatch.minute ?? 0}&apos;
              </span>

              <span className="text-[10px] font-semibold ink-muted">
                {isHomeManaged ? "Sân nhà" : "Sân khách"}
              </span>
            </div>

            {/* Teams & Score Row */}
            <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
              {/* Home Team */}
              <div className="flex flex-col items-center text-center gap-1 min-w-0">
                <div className="w-9 h-9 rounded-xl surface-elevated flex items-center justify-center shrink-0 overflow-hidden">
                  {renderAvatar ? (
                    renderAvatar(homeTeamUid ?? 0, homeName, "club")
                  ) : (
                    <ClubCrest
                      uid={homeTeamUid}
                      name={homeName}
                      size="sm"
                      dark={dark}
                    />
                  )}
                </div>
                <span className="text-[11.5px] font-bold ink-primary leading-tight line-clamp-2 w-full">
                  {homeName}
                </span>
                {isHomeManaged && (
                  <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-md bg-accent-soft text-accent leading-none">
                    CLB của bạn
                  </span>
                )}
              </div>

              {/* Score Digits */}
              <div className="surface-well rounded-2xl px-4 py-2 flex items-center gap-2.5 shrink-0">
                <span className="text-[26px] font-black ink-primary tabular-nums leading-none">
                  {effectiveMatch.homeScore ?? 0}
                </span>
                <span className="text-[16px] font-bold ink-muted leading-none">
                  -
                </span>
                <span className="text-[26px] font-black ink-primary tabular-nums leading-none">
                  {effectiveMatch.awayScore ?? 0}
                </span>
              </div>

              {/* Away Team */}
              <div className="flex flex-col items-center text-center gap-1 min-w-0">
                <div className="w-9 h-9 rounded-xl surface-elevated flex items-center justify-center shrink-0 overflow-hidden">
                  {renderAvatar ? (
                    renderAvatar(awayTeamUid ?? 0, awayName, "club")
                  ) : (
                    <ClubCrest
                      uid={awayTeamUid}
                      name={awayName}
                      size="sm"
                      dark={dark}
                    />
                  )}
                </div>
                <span className="text-[11.5px] font-bold ink-primary leading-tight line-clamp-2 w-full">
                  {awayName}
                </span>
                {!isHomeManaged && (
                  <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-md bg-accent-soft text-accent leading-none">
                    CLB của bạn
                  </span>
                )}
              </div>
            </div>

            {/* Live xG Comparison Bar */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px] font-bold tabular-nums">
                <span className={isHomeManaged ? "text-accent" : "ink-primary"}>
                  {homeXg.toFixed(2)}
                </span>
                <span className="text-[10px] font-bold uppercase tracking-wider ink-muted">
                  Bàn thắng kỳ vọng (xG)
                </span>
                <span className={!isHomeManaged ? "text-accent" : "ink-primary"}>
                  {awayXg.toFixed(2)}
                </span>
              </div>
              <div className="h-2 rounded-full surface-well overflow-hidden flex gap-0.5 p-0.5">
                <div
                  className={`h-full rounded-l-full transition-all duration-500 ${
                    isHomeManaged ? "bg-emerald-500" : "bg-rose-500"
                  }`}
                  style={{ width: `${homeXgPct}%` }}
                />
                <div
                  className={`h-full rounded-r-full transition-all duration-500 flex-1 ${
                    !isHomeManaged ? "bg-emerald-500" : "bg-rose-500"
                  }`}
                />
              </div>
            </div>

            {/* Compact Telemetry Stats Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
              <div className="surface-well rounded-xl px-2.5 py-1.5 text-center">
                <div className="text-[9.5px] font-semibold ink-muted">
                  Kiểm soát bóng
                </div>
                <div className="text-[11.5px] font-extrabold ink-primary tabular-nums mt-0.5">
                  {homePoss}% - {awayPoss}%
                </div>
              </div>
              <div className="surface-well rounded-xl px-2.5 py-1.5 text-center">
                <div className="text-[9.5px] font-semibold ink-muted">
                  Sút (Trúng đích)
                </div>
                <div className="text-[11.5px] font-extrabold ink-primary tabular-nums mt-0.5">
                  {effectiveMatch.homeShots ?? 0} ({effectiveMatch.homeShotsOnTarget ?? 0}) -{" "}
                  {effectiveMatch.awayShots ?? 0} ({effectiveMatch.awayShotsOnTarget ?? 0})
                </div>
              </div>
              <div className="surface-well rounded-xl px-2.5 py-1.5 text-center">
                <div className="text-[9.5px] font-semibold ink-muted">
                  Phạt góc
                </div>
                <div className="text-[11.5px] font-extrabold ink-primary tabular-nums mt-0.5">
                  {effectiveMatch.homeCorners ?? 0} - {effectiveMatch.awayCorners ?? 0}
                </div>
              </div>
              <div className="surface-well rounded-xl px-2.5 py-1.5 text-center">
                <div className="text-[9.5px] font-semibold ink-muted">
                  Phạm lỗi
                </div>
                <div className="text-[11.5px] font-extrabold ink-primary tabular-nums mt-0.5">
                  {effectiveMatch.homeFouls ?? 0} - {effectiveMatch.awayFouls ?? 0}
                </div>
              </div>
            </div>
          </section>

          {/* 3. SVG Telemetry Charts: Momentum Wave & Cumulative xG Race */}
          <div
            className={
              compact
                ? "space-y-2.5"
                : "grid grid-cols-1 xl:grid-cols-2 gap-3.5 items-stretch"
            }
          >
            <MomentumWaveChart
              momentum={effectiveMatch.momentum ?? []}
              events={effectiveMatch.events ?? []}
              currentMinute={effectiveMatch.minute ?? 0}
              isHomeManaged={isHomeManaged}
              managedName={managedName}
              opponentName={opponentName}
              dark={dark}
              compact={compact}
            />

            <XgRaceChart
              homeTeamName={homeName}
              awayTeamName={awayName}
              homeXg={homeXg}
              awayXg={awayXg}
              currentMinute={effectiveMatch.minute ?? 0}
              isHomeManaged={isHomeManaged}
              homeScore={effectiveMatch.homeScore}
              awayScore={effectiveMatch.awayScore}
              homeShots={effectiveMatch.homeShots}
              awayShots={effectiveMatch.awayShots}
              period={effectiveMatch.period}
              events={effectiveMatch.events ?? []}
              momentum={effectiveMatch.momentum ?? []}
              dark={dark}
              compact={compact}
            />
          </div>

          {/* 3.5 Ghế Chỉ đạo Trực tiếp (Touchline Shouts & Smart Subs) */}
          <TouchlineConsolePanel
            dark={dark}
            connected={connected}
            demoMode={demoMode}
            readOnlyMode={readOnlyMode}
            compact={compact}
            inMatch={Boolean(effectiveMatch.inMatch)}
            minute={effectiveMatch.minute ?? 0}
            scoreDiff={
              isHomeManaged
                ? (effectiveMatch.homeScore ?? 0) - (effectiveMatch.awayScore ?? 0)
                : (effectiveMatch.awayScore ?? 0) - (effectiveMatch.homeScore ?? 0)
            }
            xgDiff={
              isHomeManaged ? homeXg - awayXg : awayXg - homeXg
            }
            onPitchPlayers={touchlineOnPitchPlayers}
            onLoadDugout={handleLoadDugout}
            onRunTouchlineAction={handleRunTouchlineAction}
            onToast={onToast}
          />

          {/* 4. Trợ lý Đường biên (Live Alerts Strip) */}
          <section className="surface-card rounded-2xl p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Flame className="w-3.5 h-3.5 text-accent shrink-0" />
                <span className="text-[11.5px] font-bold ink-primary">
                  Trợ lý Đường biên
                </span>
              </div>
              <span
                className={`text-[10px] font-bold px-2 py-0.5 rounded-full tabular-nums ${
                  alerts.length > 0
                    ? dark
                      ? "bg-rose-500/18 text-rose-300"
                      : "bg-rose-500/14 text-rose-700"
                    : dark
                    ? "bg-emerald-500/18 text-emerald-300"
                    : "bg-emerald-500/14 text-emerald-700"
                }`}
              >
                {alerts.length > 0
                  ? `${alerts.length} khuyến nghị`
                  : "Đội hình ổn định"}
              </span>
            </div>

            {alerts.length === 0 ? (
              <div className="surface-well rounded-xl px-3 py-2.5 text-[11px] ink-secondary flex items-center gap-2">
                <Shield className="w-4 h-4 text-accent shrink-0" />
                <span>
                  Thế trận và thể lực toàn đội đang kiểm soát tốt. Chưa có cảnh báo khẩn cấp nào.
                </span>
              </div>
            ) : (
              <div className="space-y-1.5">
                {alerts.map((al) => {
                  const tone = getAlertTone(al.severity, dark);
                  const rowBusy = al.playerRefKey
                    ? busyAction[al.playerRefKey]
                    : undefined;
                  const canRealOpen =
                    Boolean(onOpenPlayer) &&
                    Boolean(al.playerRefKey) &&
                    !demoMode &&
                    !al.playerRefKey?.startsWith("demo_");

                  return (
                    <div
                      key={al.id}
                      className={`rounded-xl px-3 py-2 space-y-1.5 ${tone.cardBg}`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span
                              className={`text-[9.5px] font-extrabold uppercase tracking-wide px-1.5 py-0.5 rounded-md leading-none inline-flex items-center gap-1 ${tone.badgeBg}`}
                            >
                              {al.kind === "opponent_target" ? (
                                <Crosshair className="w-2.5 h-2.5 shrink-0" />
                              ) : al.kind === "momentum_swing" ? (
                                <TrendingDown className="w-2.5 h-2.5 shrink-0" />
                              ) : al.kind === "red_card_risk" ? (
                                <ShieldAlert className="w-2.5 h-2.5 shrink-0" />
                              ) : (
                                <AlertTriangle className="w-2.5 h-2.5 shrink-0" />
                              )}
                              {tone.label}
                            </span>

                            <span className="text-[11.5px] font-bold ink-primary">
                              {al.title}
                            </span>
                          </div>

                          <div className="text-[11px] font-semibold ink-primary leading-snug">
                            {canRealOpen && al.playerRefKey && al.playerName ? (
                              <button
                                type="button"
                                onClick={() =>
                                  onOpenPlayer?.(
                                    al.playerRefKey!,
                                    al.playerName!
                                  )
                                }
                                className="hover:underline text-left cursor-pointer"
                              >
                                {al.detail}
                              </button>
                            ) : (
                              al.detail
                            )}
                          </div>

                          <p className="text-[10.5px] ink-secondary leading-snug">
                            {al.suggestion}
                          </p>
                        </div>

                        {/* 1-Click Action Buttons right from the HUD */}
                        {(al.canHeal || al.canMaxFitness) &&
                          al.playerRefKey &&
                          al.playerName && (
                            <div className="flex flex-col sm:flex-row items-end sm:items-center gap-1 shrink-0">
                              {al.canHeal && (onHealPlayer || demoMode) && (
                                <button
                                  type="button"
                                  disabled={
                                    (!connected && !demoMode) ||
                                    Boolean(rowBusy)
                                  }
                                  onClick={() =>
                                    void handleQuickRecovery(
                                      al.playerRefKey!,
                                      al.playerName!,
                                      "heal"
                                    )
                                  }
                                  title="Chữa chấn thương ngay"
                                  className={`rounded-lg px-2 py-1 text-[10px] font-bold inline-flex items-center gap-1 transition-all active:scale-95 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                                    dark
                                      ? "bg-rose-500/22 hover:bg-rose-500/32 text-rose-200"
                                      : "bg-rose-500/16 hover:bg-rose-500/26 text-rose-700"
                                  }`}
                                >
                                  {rowBusy === "heal" ? (
                                    <Loader2 className="w-3 h-3 animate-spin shrink-0" />
                                  ) : (
                                    <HeartPulse className="w-3 h-3 shrink-0" />
                                  )}
                                  <span>Chữa chấn thương</span>
                                </button>
                              )}

                              {al.canMaxFitness &&
                                (onMaxFitnessPlayer || demoMode) && (
                                  <button
                                    type="button"
                                    disabled={
                                      (!connected && !demoMode) ||
                                      Boolean(rowBusy)
                                    }
                                    onClick={() =>
                                      void handleQuickRecovery(
                                        al.playerRefKey!,
                                        al.playerName!,
                                        "fit"
                                      )
                                    }
                                    title="Hồi 100% thể lực ngay"
                                    className={`rounded-lg px-2 py-1 text-[10px] font-bold inline-flex items-center gap-1 transition-all active:scale-95 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                                      dark
                                        ? "bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200"
                                        : "bg-emerald-500/16 hover:bg-emerald-500/26 text-emerald-700"
                                    }`}
                                  >
                                    {rowBusy === "fit" ? (
                                      <Loader2 className="w-3 h-3 animate-spin shrink-0" />
                                    ) : (
                                      <Zap className="w-3 h-3 shrink-0" />
                                    )}
                                    <span>Hồi 100% thể lực</span>
                                  </button>
                                )}
                            </div>
                          )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* 5. Live On-Pitch Ratings & Stamina Table */}
          <section className="surface-card rounded-2xl p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-accent shrink-0" />
                <span className="text-[11.5px] font-bold ink-primary">
                  Điểm số & Thể lực trên sân
                </span>
              </div>

              {/* Tonal Segmented Side Switcher */}
              <div className="surface-well rounded-xl p-0.5 inline-flex items-center gap-0.5">
                <button
                  type="button"
                  onClick={() => setTableSide("managed")}
                  className={`px-2.5 py-1 rounded-lg text-[10.5px] font-bold transition-all cursor-pointer ${
                    tableSide === "managed"
                      ? "bg-accent text-[var(--accent-fg)]"
                      : "ink-secondary hover:ink-primary"
                  }`}
                >
                  Đội nhà ({managedPlayers.length})
                </button>
                <button
                  type="button"
                  onClick={() => setTableSide("opponent")}
                  className={`px-2.5 py-1 rounded-lg text-[10.5px] font-bold transition-all cursor-pointer ${
                    tableSide === "opponent"
                      ? "bg-accent text-[var(--accent-fg)]"
                      : "ink-secondary hover:ink-primary"
                  }`}
                >
                  Đối thủ ({opponentPlayers.length})
                </button>
              </div>
            </div>

            {/* Live RAM Intervention Action Bar */}
            {!demoMode && (
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  disabled={!connected || Boolean(bulkBusy) || managedPlayers.length === 0}
                  onClick={() => void handleBulkSideRam("managed", "boost")}
                  className={`h-7 px-2.5 rounded-lg text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45 ${
                    dark
                      ? "bg-emerald-500/18 hover:bg-emerald-500/28 text-emerald-300"
                      : "bg-emerald-500/14 hover:bg-emerald-500/24 text-emerald-700"
                  }`}
                >
                  {bulkBusy === "managed_boost" ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <Zap className="w-3 h-3" />
                  )}
                  <span>Hồi 100% cả đội nhà</span>
                </button>

                <button
                  type="button"
                  disabled={!connected || Boolean(bulkBusy)}
                  onClick={() => void handleBulkTeamHealAndBans()}
                  className="btn-tonal h-7 px-2.5 rounded-lg text-[10.5px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
                >
                  {bulkBusy === "team_heal_bans" ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <HeartPulse className="w-3 h-3 text-rose-400" />
                  )}
                  <span>Chữa CT &amp; Gỡ thẻ đội nhà</span>
                </button>

                <button
                  type="button"
                  disabled={!connected || Boolean(bulkBusy) || opponentPlayers.length === 0}
                  onClick={() => void handleBulkSideRam("opponent", "drain")}
                  className={`h-7 px-2.5 rounded-lg text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45 ${
                    dark
                      ? "bg-rose-500/18 hover:bg-rose-500/28 text-rose-300"
                      : "bg-rose-500/14 hover:bg-rose-500/24 text-rose-700"
                  }`}
                >
                  {bulkBusy === "opponent_drain" ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <TrendingDown className="w-3 h-3" />
                  )}
                  <span>Rút thể lực cả đội đối thủ</span>
                </button>
              </div>
            )}

            {displayedPlayers.length === 0 ? (
              <div className="surface-well rounded-xl px-3 py-4 text-center text-[11px] ink-muted">
                Chưa có danh sách cầu thủ trên sân từ trận đấu.
              </div>
            ) : (
              <div className="space-y-1">
                {displayedPlayers.map((p: LiveMatchPlayer, idx: number) => {
                  const rowBusy = busyAction[p.refKey];
                  const isManagedPlayer = p.side === managedSide;
                  const canOpen =
                    Boolean(onOpenPlayer) &&
                    Boolean(p.refKey) &&
                    !demoMode &&
                    !p.refKey.startsWith("demo_");
                  const cond = Math.max(0, Math.min(100, Math.round(p.condition)));
                  const resolvedPlayerUid = extractUidFromRefKey(p.refKey, p.uid);
                  const isRealPlayer =
                    Boolean(resolvedPlayerUid) && !p.refKey.startsWith("demo_");

                  return (
                    <div
                      key={`${p.refKey}-${idx}`}
                      className={`surface-well rounded-xl px-2.5 py-1.5 flex items-center justify-between gap-2 transition-opacity ${
                        p.isSubbedOff ? "opacity-50" : ""
                      }`}
                    >
                      {/* Left: Avatar + Pos + Name + Events */}
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        {isRealPlayer &&
                          (renderAvatar ? (
                            <div className="w-7 h-7 rounded-full overflow-hidden shrink-0 flex items-center justify-center">
                              {renderAvatar(
                                resolvedPlayerUid ?? 0,
                                p.name,
                                "person"
                              )}
                            </div>
                          ) : (
                            <GameAvatar
                              uid={resolvedPlayerUid}
                              refKey={p.refKey}
                              name={p.name}
                              kind="person"
                              size="xs"
                              dark={dark}
                            />
                          ))}

                        <span className="text-[9.5px] font-extrabold px-1.5 py-0.5 rounded-md surface-elevated ink-secondary shrink-0 min-w-[30px] text-center">
                          {p.position || "—"}
                        </span>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 min-w-0">
                            {canOpen ? (
                              <button
                                type="button"
                                onClick={() => onOpenPlayer?.(p.refKey, p.name)}
                                className="text-[11.5px] font-bold ink-primary truncate hover:text-accent cursor-pointer text-left"
                              >
                                {p.name}
                              </button>
                            ) : (
                              <span className="text-[11.5px] font-bold ink-primary truncate">
                                {p.name}
                              </span>
                            )}

                            {/* Goal & Assist pills */}
                            {p.goals > 0 && (
                              <span
                                title={`${p.goals} bàn thắng`}
                                className={`text-[9.5px] font-extrabold px-1.5 py-0.5 rounded-md leading-none tabular-nums shrink-0 ${
                                  dark
                                    ? "bg-emerald-500/20 text-emerald-300"
                                    : "bg-emerald-500/16 text-emerald-700"
                                }`}
                              >
                                G{p.goals}
                              </span>
                            )}
                            {p.assists > 0 && (
                              <span
                                title={`${p.assists} kiến tạo`}
                                className={`text-[9.5px] font-extrabold px-1.5 py-0.5 rounded-md leading-none tabular-nums shrink-0 ${
                                  dark
                                    ? "bg-sky-500/20 text-sky-300"
                                    : "bg-sky-500/16 text-sky-700"
                                }`}
                              >
                                A{p.assists}
                              </span>
                            )}

                            {/* Yellow / Red card chips */}
                            {p.yellowCards > 0 && !p.redCard && (
                              <span
                                title="Thẻ vàng"
                                className="inline-block w-2.5 h-3.5 rounded-[2px] bg-amber-400 shrink-0"
                              />
                            )}
                            {p.redCard && (
                              <span
                                title="Thẻ đỏ"
                                className="inline-block w-2.5 h-3.5 rounded-[2px] bg-rose-500 shrink-0"
                              />
                            )}
                            {p.isInjured && (
                              <span
                                title="Chấn thương"
                                className={`text-[9px] font-extrabold px-1 py-0.5 rounded leading-none shrink-0 ${
                                  dark
                                    ? "bg-rose-500/22 text-rose-300"
                                    : "bg-rose-500/16 text-rose-700"
                                }`}
                              >
                                CT
                              </span>
                            )}
                            {p.isSubbedOff && (
                              <span className="text-[9px] font-bold px-1 py-0.5 rounded surface-elevated ink-muted leading-none shrink-0">
                                Đã ra
                              </span>
                            )}
                          </div>

                          {/* Stamina Bar */}
                          <div className="flex items-center gap-1.5 mt-1">
                            <div className="h-1.5 flex-1 max-w-[96px] rounded-full surface-elevated overflow-hidden">
                              <div
                                className={`h-full rounded-full transition-all duration-300 ${getStaminaBarColor(
                                  cond
                                )}`}
                                style={{ width: `${cond}%` }}
                              />
                            </div>
                            <span
                              className={`text-[10px] font-bold tabular-nums ${getStaminaTextClass(
                                cond,
                                dark
                              )}`}
                            >
                              {cond}%
                            </span>
                            {p.xg > 0 && !compact && (
                              <span className="text-[9.5px] ink-muted tabular-nums">
                                xG {p.xg.toFixed(2)}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Right: Rating pill + Quick 100% fitness / Heal */}
                      <div className="flex items-center gap-1.5 shrink-0">
                        {isManagedPlayer && !p.isSubbedOff && (
                          <>
                            {p.isInjured && (onHealPlayer || demoMode) && (
                              <button
                                type="button"
                                disabled={
                                  (!connected && !demoMode) || Boolean(rowBusy)
                                }
                                onClick={() =>
                                  void handleQuickRecovery(
                                    p.refKey,
                                    p.name,
                                    "heal"
                                  )
                                }
                                title="Chữa chấn thương ngay"
                                className={`rounded-lg px-1.5 py-1 text-[10px] font-bold inline-flex items-center gap-0.5 cursor-pointer disabled:opacity-45 ${
                                  dark
                                    ? "bg-rose-500/20 hover:bg-rose-500/30 text-rose-300"
                                    : "bg-rose-500/14 hover:bg-rose-500/24 text-rose-700"
                                }`}
                              >
                                {rowBusy === "heal" ? (
                                  <Loader2 className="w-3 h-3 animate-spin" />
                                ) : (
                                  <HeartPulse className="w-3 h-3" />
                                )}
                              </button>
                            )}

                            {cond < 85 && (onMaxFitnessPlayer || demoMode) && (
                              <button
                                type="button"
                                disabled={
                                  (!connected && !demoMode) || Boolean(rowBusy)
                                }
                                onClick={() =>
                                  void handleQuickRecovery(
                                    p.refKey,
                                    p.name,
                                    "fit"
                                  )
                                }
                                title="Hồi 100% thể lực ngay"
                                className={`rounded-lg px-1.5 py-1 text-[10px] font-bold inline-flex items-center gap-0.5 cursor-pointer disabled:opacity-45 ${
                                  dark
                                    ? "bg-emerald-500/18 hover:bg-emerald-500/28 text-emerald-300"
                                    : "bg-emerald-500/14 hover:bg-emerald-500/24 text-emerald-700"
                                }`}
                              >
                                {rowBusy === "fit" ? (
                                  <Loader2 className="w-3 h-3 animate-spin" />
                                ) : (
                                  <Zap className="w-3 h-3" />
                                )}
                                <span>100%</span>
                              </button>
                            )}
                          </>
                        )}

                        {!isManagedPlayer && !p.isSubbedOff && !demoMode && isRealPlayer && (
                          <button
                            type="button"
                            disabled={!connected || Boolean(rowBusy)}
                            onClick={() => void handleDrainSingleOpponent(p)}
                            title="Rút thể lực & hạ tinh thần đối thủ"
                            className={`rounded-lg px-1.5 py-1 text-[10px] font-bold inline-flex items-center gap-0.5 cursor-pointer disabled:opacity-45 ${
                              dark
                                ? "bg-rose-500/18 hover:bg-rose-500/28 text-rose-300"
                                : "bg-rose-500/14 hover:bg-rose-500/24 text-rose-700"
                            }`}
                          >
                            {rowBusy ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <TrendingDown className="w-3 h-3" />
                            )}
                            <span>Rút</span>
                          </button>
                        )}

                        <span
                          className={`text-[11px] font-extrabold tabular-nums px-2 py-0.5 rounded-lg min-w-[36px] text-center ${getRatingPillClass(
                            p.rating,
                            dark
                          )}`}
                          title="Điểm trận đấu trực tiếp"
                        >
                          {p.rating > 0 ? p.rating.toFixed(1) : "—"}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </>
      ) : (
        /* ================================================================= */
        /* STANDBY MODE (Between Matches)                                    */
        /* ================================================================= */
        <>
          {/* Standby Hero Card + Next Fixture */}
          <section className="surface-hero rounded-2xl p-4 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-10 h-10 rounded-2xl bg-accent-soft flex items-center justify-center shrink-0">
                  <Radio className="w-5 h-5 text-accent" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-[13px] font-extrabold ink-primary leading-tight">
                    Đang chờ vào trận đấu
                  </h3>
                  <p className="text-[11px] ink-secondary mt-0.5">
                    {effectiveMatch.gameDate
                      ? `Ngày trong game: ${formatIsoDateDisplay(effectiveMatch.gameDate)}`
                      : connected
                      ? "Tự động bật theo dõi trực tiếp ngay khi giao bóng"
                      : "Chưa kết nối FM27 Bridge"}
                  </p>
                </div>
              </div>
            </div>

            {/* Next Fixture Summary if Bridge returned it */}
            {effectiveMatch.nextMatch?.opponent ? (
              <div className="surface-well rounded-2xl p-3 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-extrabold uppercase tracking-wider text-accent">
                    Trận đấu tiếp theo
                  </span>
                  <span
                    className={`text-[10px] font-bold px-2 py-0.5 rounded-md ${
                      effectiveMatch.nextMatch.isHome
                        ? dark
                          ? "bg-emerald-500/18 text-emerald-300"
                          : "bg-emerald-500/14 text-emerald-700"
                        : dark
                        ? "bg-sky-500/18 text-sky-300"
                        : "bg-sky-500/14 text-sky-700"
                    }`}
                  >
                    {effectiveMatch.nextMatch.isHome ? "Sân nhà" : "Sân khách"}
                  </span>
                </div>

                <div className="flex items-center gap-1.5 text-[13px] font-extrabold ink-primary min-w-0 flex-wrap">
                  <ClubCrest
                    name={clubName || "CLB của bạn"}
                    size="xs"
                    dark={dark}
                  />
                  <span className="truncate">{clubName || "CLB của bạn"}</span>
                  <span className="ink-muted font-semibold mx-0.5 shrink-0">
                    vs
                  </span>
                  <ClubCrest
                    name={effectiveMatch.nextMatch.opponent}
                    size="xs"
                    dark={dark}
                  />
                  <span className="truncate">
                    {effectiveMatch.nextMatch.opponent}
                  </span>
                </div>

                <div className="flex items-center flex-wrap gap-3 text-[10.5px] ink-secondary">
                  {effectiveMatch.nextMatch.competition && (
                    <span className="inline-flex items-center gap-1.5 min-w-0">
                      <GameAvatar
                        kind="competition"
                        name={effectiveMatch.nextMatch.competition}
                        size="xs"
                        dark={dark}
                      />
                      <span className="truncate">
                        {effectiveMatch.nextMatch.competition}
                      </span>
                    </span>
                  )}
                  {effectiveMatch.nextMatch.date && (
                    <span className="inline-flex items-center gap-1 tabular-nums">
                      <Calendar className="w-3 h-3 shrink-0" />
                      {formatIsoDateDisplay(effectiveMatch.nextMatch.date)}
                    </span>
                  )}
                  {effectiveMatch.nextMatch.venue && (
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="w-3 h-3 shrink-0" />
                      {effectiveMatch.nextMatch.venue}
                    </span>
                  )}
                </div>
              </div>
            ) : (
              <div className="surface-well rounded-xl px-3 py-2.5 text-[11px] ink-secondary leading-relaxed">
                Khi bạn bước vào màn hình trận đấu trong FM27, bảng Live Match 2.0 sẽ tự động hiển thị tỷ số, xG, biểu đồ thế trận và trợ lý đường biên theo thời gian thực.
              </div>
            )}
          </section>

          {/* Pre-Match Squad Readiness Gauge */}
          <section className="surface-card rounded-2xl p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11.5px] font-bold ink-primary">
                Mức độ sẵn sàng trước trận
              </span>
              <span className="text-[10.5px] font-semibold ink-muted tabular-nums">
                {readiness.readyCount}/{readiness.totalPlayers} cầu thủ ≥85%
              </span>
            </div>

            <div className="flex items-center gap-3.5">
              {/* Circular SVG Readiness Gauge */}
              <div className="relative w-16 h-16 shrink-0 flex items-center justify-center">
                <svg viewBox="0 0 64 64" className="w-16 h-16 -rotate-90">
                  <circle
                    cx="32"
                    cy="32"
                    r={readyRingRadius}
                    fill="none"
                    stroke={
                      dark ? "rgba(255,255,255,0.08)" : "rgba(15,23,42,0.08)"
                    }
                    strokeWidth="6"
                  />
                  <circle
                    cx="32"
                    cy="32"
                    r={readyRingRadius}
                    fill="none"
                    stroke={
                      readiness.readyPct >= 75
                        ? "#22d36b"
                        : readiness.readyPct >= 50
                        ? "#f59e0b"
                        : "#f43f5e"
                    }
                    strokeWidth="6"
                    strokeLinecap="round"
                    strokeDasharray={readyRingCirc}
                    strokeDashoffset={readyRingOffset}
                  />
                </svg>
                <span className="absolute text-[13px] font-black ink-primary tabular-nums">
                  {readiness.readyPct}%
                </span>
              </div>

              {/* 4 Compact Readiness KPIs */}
              <div className="grid grid-cols-2 gap-1.5 flex-1 min-w-0">
                <div className="surface-well rounded-xl px-2.5 py-1.5">
                  <div className="text-[9.5px] ink-muted font-semibold">
                    Thể lực TB
                  </div>
                  <div className="text-[12.5px] font-extrabold ink-primary tabular-nums">
                    {readiness.avgCondition}%
                  </div>
                </div>
                <div className="surface-well rounded-xl px-2.5 py-1.5">
                  <div className="text-[9.5px] ink-muted font-semibold">
                    Sắc bén TB
                  </div>
                  <div className="text-[12.5px] font-extrabold ink-primary tabular-nums">
                    {readiness.avgSharpness}%
                  </div>
                </div>
                <div className="surface-well rounded-xl px-2.5 py-1.5">
                  <div className="text-[9.5px] ink-muted font-semibold">
                    Chấn thương
                  </div>
                  <div
                    className={`text-[12.5px] font-extrabold tabular-nums ${
                      readiness.injuredCount > 0
                        ? dark
                          ? "text-rose-300"
                          : "text-rose-700"
                        : "ink-primary"
                    }`}
                  >
                    {readiness.injuredCount}
                  </div>
                </div>
                <div className="surface-well rounded-xl px-2.5 py-1.5">
                  <div className="text-[9.5px] ink-muted font-semibold">
                    Treo giò / Mệt
                  </div>
                  <div
                    className={`text-[12.5px] font-extrabold tabular-nums ${
                      readiness.suspendedCount > 0 ||
                      readiness.fatiguedCount > 0
                        ? dark
                          ? "text-amber-300"
                          : "text-amber-700"
                        : "ink-primary"
                    }`}
                  >
                    {readiness.suspendedCount} / {readiness.fatiguedCount}
                  </div>
                </div>
              </div>
            </div>

            {/* Subtle Preview / Demo Toggle Button */}
            <div className="pt-1 flex justify-end">
              <button
                type="button"
                onClick={handleToggleDemo}
                className="btn-tonal rounded-xl px-3 py-1.5 text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Eye className="w-3.5 h-3.5 text-accent shrink-0" />
                <span>Mô phỏng giao diện Live Match</span>
              </button>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
