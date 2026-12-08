import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Ban,
  Briefcase,
  ClipboardList,
  Crosshair,
  Flame,
  HeartPulse,
  Loader2,
  Radar,
  RefreshCw,
  Scale,
  Search,
  Shield,
  ShieldAlert,
  Target,
  Trophy,
  Users,
  WifiOff,
  X,
  Zap,
} from "lucide-react";
import type {
  GlobalSearchResult,
  OppositionPlayer,
  OppositionScoutResponse,
  RamDirectBatchEdit,
} from "../types";
import { bridgeApi } from "../api";
import { normalizeFitnessPct } from "../utils/fieldMeta";
import {
  analyzeOpposition,
  oppositionPlayerKey,
  type OppositionBestXISlot,
  type OppositionDangerLevel,
  type OppositionLine,
} from "../utils/oppositionAnalyzer";
import { ClubCrest, GameAvatar } from "./GameAvatar";

export interface OppositionScoutViewProps {
  connected: boolean;
  dark: boolean;
  data: OppositionScoutResponse | null;
  loading: boolean;
  error?: string | null;
  recentClubs: Array<{ refKey: string; name: string; uid: number }>;
  onSearchClubs: (query: string) => Promise<GlobalSearchResult[]>;
  onSelectClub: (
    clubRefKey: string,
    clubName?: string,
    clubUid?: number
  ) => Promise<void>;
  onOpenPlayer: (player: OppositionPlayer) => void;
  onOpenClub: (clubRefKey: string, clubName: string, clubUid: number) => void;
  onComparePlayer?: (player: OppositionPlayer) => void;
}

type AlertSubTab = "absentees" | "fatigued" | "cardProne";

const DANGER_STROKE: Record<OppositionDangerLevel, string> = {
  extreme: "#f43f5e",
  high: "#f59e0b",
  moderate: "#0ea5e9",
  low: "#10b981",
};

function getDangerBadgeClass(
  level: OppositionDangerLevel,
  dark: boolean
): string {
  switch (level) {
    case "extreme":
      return dark
        ? "bg-rose-500/18 text-rose-300"
        : "bg-rose-500/14 text-rose-700";
    case "high":
      return dark
        ? "bg-amber-500/18 text-amber-300"
        : "bg-amber-500/15 text-amber-700";
    case "moderate":
      return dark ? "bg-sky-500/18 text-sky-300" : "bg-sky-500/14 text-sky-700";
    case "low":
      return dark
        ? "bg-emerald-500/18 text-emerald-300"
        : "bg-emerald-500/14 text-emerald-700";
  }
}

function getLineBadgeClass(line: OppositionLine, dark: boolean): string {
  switch (line) {
    case "GK":
      return dark
        ? "bg-amber-400/16 text-amber-300"
        : "bg-amber-500/15 text-amber-700";
    case "DEF":
      return dark ? "bg-sky-400/16 text-sky-300" : "bg-sky-500/14 text-sky-700";
    case "MID":
      return dark
        ? "bg-emerald-400/16 text-emerald-300"
        : "bg-emerald-500/14 text-emerald-700";
    case "ATT":
      return dark
        ? "bg-rose-400/16 text-rose-300"
        : "bg-rose-500/14 text-rose-700";
  }
}

function getConditionPct(condition: number): number | null {
  const pct = normalizeFitnessPct(condition);
  return pct !== null && pct > 0 ? pct : null;
}

function getConditionPillClass(pct: number | null, dark: boolean): string {
  if (pct === null) return "surface-elevated ink-muted";
  if (pct >= 85) {
    return dark
      ? "bg-emerald-500/16 text-emerald-300"
      : "bg-emerald-500/14 text-emerald-700";
  }
  if (pct >= 75) {
    return dark
      ? "bg-amber-500/16 text-amber-300"
      : "bg-amber-500/14 text-amber-700";
  }
  return dark ? "bg-rose-500/18 text-rose-300" : "bg-rose-500/14 text-rose-700";
}

function DangerGauge({
  score,
  level,
  label,
  dark,
}: {
  score: number;
  level: OppositionDangerLevel;
  label: string;
  dark: boolean;
}) {
  const size = 56;
  const strokeWidth = 5;
  const center = size / 2;
  const radius = (size - strokeWidth * 2) / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, score));
  const dash = (clamped / 100) * circumference;

  return (
    <div className="flex items-center gap-2.5 shrink-0">
      <div
        className="relative flex items-center justify-center shrink-0"
        style={{ width: size, height: size }}
        title={`Điểm nguy hiểm ${clamped}/100`}
      >
        <svg width={size} height={size} aria-label={`Điểm nguy hiểm ${clamped}/100`}>
          <circle
            cx={center}
            cy={center}
            r={radius}
            fill="none"
            stroke={dark ? "rgba(255,255,255,0.08)" : "rgba(15,23,42,0.08)"}
            strokeWidth={strokeWidth}
          />
          <circle
            cx={center}
            cy={center}
            r={radius}
            fill="none"
            stroke={DANGER_STROKE[level]}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={`${dash} ${circumference}`}
            transform={`rotate(-90 ${center} ${center})`}
            style={{
              transition: "stroke-dasharray 0.55s cubic-bezier(0.22, 1, 0.36, 1)",
            }}
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-[15px] leading-none font-extrabold tracking-tight tabular-nums ink-primary">
            {clamped}
          </span>
          <span className="text-[8.5px] font-medium mt-0.5 tabular-nums ink-muted leading-none">
            /100
          </span>
        </div>
      </div>

      <div className="flex flex-col items-start gap-1 min-w-0">
        <span className="text-[9.5px] font-semibold uppercase tracking-wider ink-muted">
          Mức độ đe dọa
        </span>
        <span
          className={`inline-flex items-center px-2 py-0.5 rounded-lg text-[11px] font-bold whitespace-nowrap ${getDangerBadgeClass(
            level,
            dark
          )}`}
        >
          {label}
        </span>
      </div>
    </div>
  );
}

export function OppositionScoutView({
  connected,
  dark,
  data,
  loading,
  error,
  recentClubs,
  onSearchClubs,
  onSelectClub,
  onOpenPlayer,
  onOpenClub,
  onComparePlayer,
}: OppositionScoutViewProps) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<GlobalSearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [searched, setSearched] = useState(false);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [highlightedIdx, setHighlightedIdx] = useState(0);
  const [alertTab, setAlertTab] = useState<AlertSubTab>("absentees");
  const [interventionBusy, setInterventionBusy] = useState<string | null>(null);
  const [interventionMsg, setInterventionMsg] = useState<string | null>(null);

  const handleDebuffOpponentXI = async (players: OppositionPlayer[]) => {
    if (!connected || interventionBusy) return;
    const edits: RamDirectBatchEdit[] = [];
    for (const p of players) {
      if (!p.uid || p.uid <= 0) continue;
      edits.push(
        { key: `opp_${p.uid}_c`, uid: p.uid, refKey: p.refKey, sectionGroup: "PlayerAttributeSections", path: "fitness", name: "condition", mode: "set", value: "5000" },
        { key: `opp_${p.uid}_f`, uid: p.uid, refKey: p.refKey, sectionGroup: "PlayerAttributeSections", path: "fitness", name: "fatigue", mode: "set", value: "850" },
        { key: `opp_${p.uid}_m`, uid: p.uid, refKey: p.refKey, sectionGroup: "PlayerAttributeSections", path: "fitness", name: "morale", mode: "set", value: "2" }
      );
    }
    if (edits.length === 0) return;
    setInterventionBusy("debuff");
    setInterventionMsg(null);
    try {
      const res = await bridgeApi.ramDirectBatch(edits);
      if (res.ok && res.applied > 0) {
        const writtenCount = new Set(
          (res.results ?? [])
            .filter((r) => r.written)
            .map((r) => r.key.split("_")[1] || r.key)
        ).size;
        setInterventionMsg(
          `Đã rút thể lực & hạ tinh thần ${writtenCount || players.length} trụ cột đối thủ qua RAM.`
        );
      } else {
        setInterventionMsg(res.error || "RAM Turbo chưa sẵn sàng hoặc đang bật Chế độ Chỉ Đọc.");
      }
    } catch (e) {
      setInterventionMsg(e instanceof Error ? e.message : String(e));
    } finally {
      if (mountedRef.current) setInterventionBusy(null);
    }
  };

  const handleForceWinAgainstOpponent = async (opponentClubRefKey: string, clubName: string) => {
    if (!connected || interventionBusy) return;
    setInterventionBusy("force_win");
    setInterventionMsg(null);
    try {
      const res = await bridgeApi.mutateForcedResult({
        op: "add",
        opponentRefKey: opponentClubRefKey,
        homeScore: 3,
        awayScore: 0,
        isHome: true,
      });
      setInterventionMsg(
        res.ok
          ? `Đã đặt kết quả ép thắng 3-0 trước ${clubName} (EventFmxAddForcedResult).`
          : res.error || "FM27 chưa chấp nhận Forced Result cho CLB này."
      );
    } catch (e) {
      setInterventionMsg(e instanceof Error ? e.message : String(e));
    } finally {
      if (mountedRef.current) setInterventionBusy(null);
    }
  };

  const searchBoxRef = useRef<HTMLDivElement | null>(null);
  const searchReqIdRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Close search dropdown when clicking outside
  useEffect(() => {
    const onMouseDown = (e: MouseEvent) => {
      if (
        searchBoxRef.current &&
        !searchBoxRef.current.contains(e.target as Node)
      ) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", onMouseDown);
    return () => document.removeEventListener("mousedown", onMouseDown);
  }, []);

  // Debounced live club search (240ms) with request-id race guard
  useEffect(() => {
    const trimmed = query.trim();
    if (!connected || trimmed.length < 2) {
      searchReqIdRef.current += 1;
      setResults([]);
      setSearching(false);
      setSearched(false);
      setHighlightedIdx(0);
      return;
    }

    const reqId = ++searchReqIdRef.current;
    setSearching(true);
    setDropdownOpen(true);

    const timer = window.setTimeout(async () => {
      try {
        const raw = await onSearchClubs(trimmed);
        if (!mountedRef.current || reqId !== searchReqIdRef.current) return;
        const clubs = Array.isArray(raw)
          ? raw.filter((r) => r.kind === "club")
          : [];
        setResults(clubs);
        setSearched(true);
        setHighlightedIdx(0);
      } catch {
        if (!mountedRef.current || reqId !== searchReqIdRef.current) return;
        setResults([]);
        setSearched(true);
      } finally {
        if (mountedRef.current && reqId === searchReqIdRef.current) {
          setSearching(false);
        }
      }
    }, 240);

    return () => {
      window.clearTimeout(timer);
    };
  }, [query, connected, onSearchClubs]);

  const analysis = useMemo(
    () => (data ? analyzeOpposition(data) : null),
    [data]
  );

  // Pick the first non-empty alert tab whenever the scouted club changes
  useEffect(() => {
    if (!analysis) return;
    if (analysis.alerts.absentees.length > 0) {
      setAlertTab("absentees");
    } else if (analysis.alerts.fatigued.length > 0) {
      setAlertTab("fatigued");
    } else if (analysis.alerts.cardProne.length > 0) {
      setAlertTab("cardProne");
    } else {
      setAlertTab("absentees");
    }
  }, [
    data?.club?.refKey,
    analysis?.alerts.absentees.length,
    analysis?.alerts.fatigued.length,
    analysis?.alerts.cardProne.length,
  ]);

  const bestXIRows = useMemo(() => {
    const grouped: Record<OppositionLine, OppositionBestXISlot[]> = {
      ATT: [],
      MID: [],
      DEF: [],
      GK: [],
    };
    if (!analysis) return grouped;
    for (const slot of analysis.bestXI) {
      grouped[slot.line].push(slot);
    }
    return grouped;
  }, [analysis]);

  const handlePickClub = (club: {
    refKey: string;
    name: string;
    uid: number;
  }) => {
    setDropdownOpen(false);
    setQuery("");
    setResults([]);
    setSearched(false);
    void onSelectClub(club.refKey, club.name, club.uid);
  };

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") {
      setDropdownOpen(false);
      return;
    }
    if (e.key === "ArrowDown" && results.length > 0) {
      e.preventDefault();
      setDropdownOpen(true);
      setHighlightedIdx((prev) => (prev + 1) % results.length);
      return;
    }
    if (e.key === "ArrowUp" && results.length > 0) {
      e.preventDefault();
      setDropdownOpen(true);
      setHighlightedIdx((prev) => (prev - 1 + results.length) % results.length);
      return;
    }
    if (e.key === "Enter" && results.length > 0) {
      e.preventDefault();
      const target = results[highlightedIdx] ?? results[0];
      if (target) handlePickClub(target);
    }
  };

  const totalAlerts = analysis
    ? analysis.alerts.absentees.length +
      analysis.alerts.fatigued.length +
      analysis.alerts.cardProne.length
    : 0;

  const renderBestXISlot = (slot: OppositionBestXISlot) => {
    const p = slot.player;
    const condPct = getConditionPct(p.condition);
    return (
      <div
        key={`${slot.line}-${oppositionPlayerKey(p)}`}
        className={`relative z-10 rounded-lg px-2.5 py-1.5 surface-card shadow-sm flex flex-col gap-1 min-w-0 transition-transform duration-150 hover:-translate-y-0.5 ${
          !slot.isAvailable ? "opacity-80" : ""
        }`}
      >
        {/* Top badges: Position + Condition + CA */}
        <div className="flex items-center justify-between gap-1 min-w-0">
          <span
            className={`text-[9.5px] font-bold px-1.5 py-0.5 rounded-md truncate min-w-0 ${getLineBadgeClass(
              slot.line,
              dark
            )}`}
            title={p.position || slot.line}
          >
            {p.position || slot.line}
          </span>
          <div className="flex items-center gap-1 shrink-0">
            <span
              className={`text-[9.5px] font-semibold px-1 py-0.5 rounded-md tabular-nums ${getConditionPillClass(
                condPct,
                dark
              )}`}
              title="Thể lực hiện tại"
            >
              {condPct !== null ? `${condPct}%` : "—"}
            </span>
            <span
              className={`text-[9.5px] font-bold px-1.5 py-0.5 rounded-md tabular-nums ${
                dark
                  ? "bg-white/[0.08] ink-primary"
                  : "bg-black/[0.06] ink-primary"
              }`}
              title={`CA ${p.ca} / PA ${p.pa}`}
            >
              {p.ca}
            </span>
          </div>
        </div>

        {/* Clickable Player Name + Status + Compare */}
        <div className="flex items-center justify-between gap-1 min-w-0">
          <button
            type="button"
            onClick={() => onOpenPlayer(p)}
            title={`Mở hồ sơ ${p.name} (CA ${p.ca} / PA ${p.pa})`}
            className="inline-flex items-center gap-1.5 text-left text-[11.5px] font-bold ink-primary hover:text-accent truncate transition-colors min-w-0 flex-1 cursor-pointer"
          >
            <GameAvatar
              uid={p.uid}
              refKey={p.refKey}
              name={p.name}
              kind="person"
              size="xs"
              dark={dark}
              enabled={connected}
            />
            <span className="truncate">{p.name}</span>
          </button>

          <div className="flex items-center gap-1 shrink-0">
            {!slot.isAvailable && (
              <span
                className={`text-[9px] font-semibold px-1 py-0.5 rounded-md ${
                  dark
                    ? "bg-rose-500/20 text-rose-300"
                    : "bg-rose-500/14 text-rose-700"
                }`}
              >
                Vắng
              </span>
            )}
            {!slot.naturalFit && (
              <span
                className={`text-[9px] font-semibold px-1 py-0.5 rounded-md ${
                  dark
                    ? "bg-amber-500/18 text-amber-300"
                    : "bg-amber-500/15 text-amber-700"
                }`}
                title="Đá trái sở trường"
              >
                Trái vị trí
              </span>
            )}
            {slot.isAvailable && slot.naturalFit && p.age > 0 && (
              <span className="text-[9.5px] ink-muted tabular-nums">
                {p.age}t
              </span>
            )}
            {onComparePlayer && (
              <button
                type="button"
                onClick={() => onComparePlayer(p)}
                title={`So sánh ${p.name}`}
                aria-label={`So sánh ${p.name}`}
                className="btn-ghost rounded-md p-0.5 shrink-0 cursor-pointer"
              >
                <Scale className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-2.5 pb-6 min-w-0 animate-enter">
      {/* 1. Unified Slim Search + Recent Clubs Toolbar */}
      <section className="surface-card rounded-xl px-3.5 py-2.5 space-y-2 min-w-0">
        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
          <div
            className="flex items-center gap-2 shrink-0"
            title="Phân tích Best XI dự kiến, mục tiêu ép Pressing, ngòi nổ nguy hiểm và cảnh báo lực lượng đối phương."
          >
            <div className="h-7 w-7 rounded-lg bg-accent-soft text-accent flex items-center justify-center shrink-0">
              <Crosshair className="w-3.5 h-3.5" />
            </div>
            <h2 className="text-[14.5px] font-bold tracking-tight ink-primary whitespace-nowrap">
              Soi đối thủ
            </h2>
          </div>

          {/* Inline Live Club Search Input + Dropdown */}
          <div ref={searchBoxRef} className="relative flex-1 min-w-[200px]">
            <div className="surface-well rounded-lg h-8 px-2.5 flex items-center gap-2">
              {searching ? (
                <Loader2 className="w-3.5 h-3.5 text-accent animate-spin shrink-0" />
              ) : (
                <Search className="w-3.5 h-3.5 ink-muted shrink-0" />
              )}
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onFocus={() => {
                  if (query.trim().length >= 2) setDropdownOpen(true);
                }}
                onKeyDown={handleSearchKeyDown}
                disabled={!connected}
                placeholder="Tìm CLB đối thủ (vd: Arsenal, Man City, Real Madrid)..."
                className="w-full min-w-0 bg-transparent text-[12.5px] ink-primary placeholder:text-[var(--ink-muted)] placeholder:opacity-65 focus:outline-none disabled:opacity-50"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery("");
                    setResults([]);
                    setSearched(false);
                    setDropdownOpen(false);
                  }}
                  aria-label="Xóa từ khóa"
                  className="btn-ghost rounded-md p-0.5 shrink-0 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            {dropdownOpen && query.trim().length >= 2 && (
              <div className="absolute left-0 right-0 top-full mt-1 z-30 surface-modal rounded-xl p-1.5 max-h-60 overflow-y-auto shadow-xl">
                {searching && results.length === 0 ? (
                  <div className="px-3 py-3 text-xs ink-secondary flex items-center justify-center gap-2">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-accent" />
                    <span>Đang tìm kiếm CLB trong cơ sở dữ liệu FM27...</span>
                  </div>
                ) : results.length > 0 ? (
                  <ul className="space-y-0.5">
                    {results.map((item, idx) => {
                      const active = idx === highlightedIdx;
                      return (
                        <li key={item.refKey}>
                          <button
                            type="button"
                            onMouseEnter={() => setHighlightedIdx(idx)}
                            onClick={() => handlePickClub(item)}
                            className={`w-full rounded-lg px-2.5 py-1.5 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer ${
                              active
                                ? "bg-accent-soft ink-primary"
                                : "row-interactive ink-primary"
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <Shield className="w-3.5 h-3.5 text-accent shrink-0" />
                              <span className="text-[12.5px] font-semibold truncate">
                                {item.name}
                              </span>
                            </div>
                            <span className="text-[10.5px] font-mono-code ink-muted shrink-0 tabular-nums">
                              UID {item.uid}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                ) : searched ? (
                  <div className="px-3 py-3 text-xs ink-muted text-center">
                    Không tìm thấy CLB nào khớp với &ldquo;{query.trim()}&rdquo;.
                  </div>
                ) : null}
              </div>
            )}
          </div>

          {data?.club?.refKey && (
            <button
              type="button"
              onClick={() =>
                void onSelectClub(
                  data.club.refKey,
                  data.club.name,
                  data.club.uid
                )
              }
              disabled={loading || !connected}
              className="btn-tonal rounded-lg h-8 px-2.5 text-[11.5px] font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`}
              />
              <span>Cập nhật lại</span>
            </button>
          )}
        </div>

        {/* Recent Opponents Chips */}
        {recentClubs.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-medium ink-muted mr-0.5">
              Gần đây:
            </span>
            {recentClubs.map((club) => {
              const isActive =
                Boolean(data?.club) &&
                (data!.club.refKey === club.refKey ||
                  (club.uid > 0 && data!.club.uid === club.uid));
              return (
                <button
                  key={club.refKey}
                  type="button"
                  disabled={!connected || loading}
                  onClick={() =>
                    void onSelectClub(club.refKey, club.name, club.uid)
                  }
                  className={`inline-flex items-center rounded-lg h-7 px-2.5 text-[11px] font-semibold transition-all cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed max-w-[180px] truncate ${
                    isActive
                      ? "bg-accent shadow-sm"
                      : "btn-tonal ink-secondary hover:ink-primary"
                  }`}
                  title={`${club.name} (UID ${club.uid})`}
                >
                  {club.name}
                </button>
              );
            })}
          </div>
        )}
      </section>

      {error && (
        <div
          className={`rounded-xl px-3.5 py-2 text-xs font-medium flex items-center gap-2 ${
            dark
              ? "bg-rose-500/16 text-rose-300"
              : "bg-rose-500/12 text-rose-700"
          }`}
        >
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* 2. Offline / Loading / Empty States */}
      {!connected && !data ? (
        <section className="surface-card rounded-xl p-6 text-center space-y-2.5">
          <div
            className={`mx-auto h-10 w-10 rounded-xl flex items-center justify-center ${
              dark
                ? "bg-rose-500/14 text-rose-300"
                : "bg-rose-500/12 text-rose-600"
            }`}
          >
            <WifiOff className="w-5 h-5" />
          </div>
          <h3 className="text-[15px] font-bold ink-primary">
            Chưa kết nối với FM27 Bridge
          </h3>
          <p className="text-[12.5px] ink-secondary max-w-md mx-auto leading-snug">
            Hãy mở Football Manager 2027 và tải bản lưu để FM27 Studio đọc trực tiếp đội hình, phong độ và điểm yếu của mọi đối thủ.
          </p>
        </section>
      ) : loading && !data ? (
        <section className="space-y-2.5">
          <div className="surface-card rounded-xl p-4 flex items-center justify-center gap-2.5">
            <Loader2 className="w-4 h-4 text-accent animate-spin shrink-0" />
            <span className="text-[13px] font-semibold ink-primary">
              Đang phân tích đội hình và chiến thuật đối thủ...
            </span>
          </div>
          <div className="surface-card rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-4">
              <div className="space-y-2 flex-1">
                <div className="skeleton h-5 w-48 rounded-lg" />
                <div className="skeleton h-3.5 w-72 max-w-full rounded-lg" />
              </div>
              <div className="skeleton h-14 w-14 rounded-full shrink-0" />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div className="skeleton h-20 rounded-xl" />
              <div className="skeleton h-20 rounded-xl" />
              <div className="skeleton h-20 rounded-xl" />
            </div>
          </div>
        </section>
      ) : !data || !analysis ? (
        <section className="surface-card rounded-xl p-5 space-y-4">
          <div className="flex flex-col items-center text-center space-y-1.5 max-w-lg mx-auto">
            <div className="h-10 w-10 rounded-xl bg-accent-soft text-accent flex items-center justify-center">
              <Radar className="w-5 h-5" />
            </div>
            <h3 className="text-[15px] font-bold ink-primary">
              Chọn CLB đối thủ để lập hồ sơ tình báo
            </h3>
            <p className="text-[12px] ink-secondary leading-snug">
              Tìm tên bất kỳ câu lạc bộ nào ở ô phía trên để nhận báo cáo phân tích chuyên sâu trước trận đấu chỉ trong tích tắc.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            <div className="surface-elevated h-full rounded-xl p-3 space-y-1">
              <div className="flex items-center gap-1.5 text-[12px] font-bold ink-primary">
                <Shield className="w-3.5 h-3.5 text-accent shrink-0" />
                <span>Đội hình Best XI</span>
              </div>
              <p className="text-[11px] ink-secondary leading-snug">
                Dự đoán sơ đồ 1-4-3-3 mạnh nhất dựa trên CA, thể lực và trạng thái sẵn sàng ra sân.
              </p>
            </div>

            <div className="surface-elevated h-full rounded-xl p-3 space-y-1">
              <div className="flex items-center gap-1.5 text-[12px] font-bold ink-primary">
                <Target
                  className={`w-3.5 h-3.5 shrink-0 ${
                    dark ? "text-amber-300" : "text-amber-600"
                  }`}
                />
                <span>Điểm yếu Pressing</span>
              </div>
              <p className="text-[11px] ink-secondary leading-snug">
                Phát hiện các mắt xích Bình tĩnh, Tập trung, Dũng cảm thấp để dồn lực áp sát.
              </p>
            </div>

            <div className="surface-elevated h-full rounded-xl p-3 space-y-1">
              <div className="flex items-center gap-1.5 text-[12px] font-bold ink-primary">
                <Flame
                  className={`w-3.5 h-3.5 shrink-0 ${
                    dark ? "text-rose-300" : "text-rose-600"
                  }`}
                />
                <span>Ngòi nổ nguy hiểm</span>
              </div>
              <p className="text-[11px] ink-secondary leading-snug">
                Chấm điểm Top 5 ngôi sao sát thương cao nhất kèm phương án khóa chặt cụ thể.
              </p>
            </div>

            <div className="surface-elevated h-full rounded-xl p-3 space-y-1">
              <div className="flex items-center gap-1.5 text-[12px] font-bold ink-primary">
                <AlertTriangle
                  className={`w-3.5 h-3.5 shrink-0 ${
                    dark ? "text-sky-300" : "text-sky-600"
                  }`}
                />
                <span>Y tế · Mệt mỏi · Thẻ</span>
              </div>
              <p className="text-[11px] ink-secondary leading-snug">
                Bóc tách ca chấn thương, treo giò, cầu thủ kiệt sức và các mục tiêu dễ dính thẻ phạt.
              </p>
            </div>
          </div>
        </section>
      ) : (
        /* 3. Full Tactical Dossier */
        <div
          className={`space-y-2.5 min-w-0 transition-opacity duration-200 ${
            loading ? "opacity-70" : "opacity-100"
          }`}
        >
          {/* 3A. Compact Opponent Hero */}
          <section className="surface-hero rounded-xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 min-w-0">
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <div className="flex items-center gap-1.5 shrink-0">
                <ClubCrest
                  uid={analysis.club.uid}
                  name={analysis.club.name || "CLB"}
                  size="lg"
                  dark={dark}
                  enabled={connected}
                />
                <GameAvatar
                  uid={analysis.club.uid}
                  name={analysis.club.name || "CLB"}
                  kind="kit"
                  size="md"
                  dark={dark}
                  enabled={connected}
                />
              </div>
              <div className="min-w-0 flex-1 space-y-2">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
                <button
                  type="button"
                  onClick={() =>
                    onOpenClub(
                      analysis.club.refKey,
                      analysis.club.name,
                      analysis.club.uid
                    )
                  }
                  title="Mở hồ sơ CLB trong Trình chỉnh sửa"
                  className="group inline-flex items-center gap-1.5 max-w-full text-left cursor-pointer"
                >
                  <span className="text-[18px] sm:text-[19px] font-extrabold tracking-tight ink-primary group-hover:text-accent transition-colors truncate">
                    {analysis.club.name || "CLB chưa xác định"}
                  </span>
                  <ArrowUpRight className="w-4 h-4 ink-muted group-hover:text-accent transition-colors shrink-0" />
                </button>

                <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md bg-accent-soft text-accent whitespace-nowrap">
                  Hồ sơ đối thủ
                </span>
                {analysis.club.uid > 0 && (
                  <span className="text-[10.5px] font-mono-code ink-muted tabular-nums whitespace-nowrap">
                    UID #{analysis.club.uid}
                  </span>
                )}
                {loading && (
                  <span className="inline-flex items-center gap-1 text-[10.5px] font-medium text-accent">
                    <Loader2 className="w-3 h-3 animate-spin" />
                    Đang làm mới...
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-semibold tabular-nums ${
                    dark
                      ? "bg-amber-500/15 text-amber-300"
                      : "bg-amber-500/14 text-amber-700"
                  }`}
                >
                  <Trophy className="w-3 h-3 shrink-0" />
                  <span>
                    Danh tiếng{" "}
                    {(analysis.club.reputation ?? 0).toLocaleString("en-US")}
                  </span>
                </span>

                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-medium surface-elevated ink-primary max-w-full">
                  <Briefcase className="w-3 h-3 ink-muted shrink-0" />
                  <span className="truncate">
                    HLV: {analysis.club.managerName || "Chưa rõ"}
                    {analysis.club.managerCa > 0
                      ? ` · CA ${analysis.club.managerCa}`
                      : ""}
                  </span>
                </span>

                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-semibold tabular-nums ${
                    dark
                      ? "bg-emerald-500/14 text-emerald-300"
                      : "bg-emerald-500/12 text-emerald-700"
                  }`}
                >
                  <Users className="w-3 h-3 shrink-0" />
                  <span>
                    {analysis.availableCount}/{analysis.totalPlayers} sẵn sàng
                  </span>
                </span>

                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-semibold tabular-nums ${
                    dark
                      ? "bg-sky-500/15 text-sky-300"
                      : "bg-sky-500/12 text-sky-700"
                  }`}
                >
                  <Activity className="w-3 h-3 shrink-0" />
                  <span>CA TB Best XI: {analysis.bestXIAvgCa}</span>
                </span>
              </div>
              </div>
            </div>

            <DangerGauge
              score={analysis.dangerScore}
              level={analysis.dangerLevel}
              label={analysis.dangerLabel}
              dark={dark}
            />
          </section>

          {/* 3A-bis. Pre-Match Active Intervention Bar */}
          {connected && data?.club && (
            <section className="surface-card rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-bold uppercase tracking-wider ink-muted mr-1">
                  Can thiệp trước trận:
                </span>
                <button
                  type="button"
                  disabled={Boolean(interventionBusy) || analysis.bestXI.length === 0}
                  onClick={() =>
                    void handleDebuffOpponentXI(
                      analysis.bestXI.map((slot) => slot.player)
                    )
                  }
                  className={`h-7.5 px-2.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45 ${
                    dark
                      ? "bg-rose-500/18 hover:bg-rose-500/28 text-rose-300"
                      : "bg-rose-500/14 hover:bg-rose-500/24 text-rose-700"
                  }`}
                >
                  {interventionBusy === "debuff" ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <Zap className="w-3 h-3" />
                  )}
                  <span>Rút thể lực &amp; tinh thần Best XI đối thủ (RAM)</span>
                </button>

                <button
                  type="button"
                  disabled={Boolean(interventionBusy)}
                  onClick={() =>
                    void handleForceWinAgainstOpponent(
                      data.club.refKey,
                      data.club.name
                    )
                  }
                  className="btn-tonal h-7.5 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
                >
                  {interventionBusy === "force_win" ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <Trophy className="w-3 h-3 text-amber-400" />
                  )}
                  <span>Ép thắng 3-0</span>
                </button>
              </div>
              {interventionMsg && (
                <span className="text-[11px] font-semibold text-accent">
                  {interventionMsg}
                </span>
              )}
            </section>
          )}

          {/* 3B. Crisp Tactical Tips */}
          <section className="surface-card rounded-xl p-3 space-y-2 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <div className="h-6 w-6 rounded-md bg-accent-soft text-accent flex items-center justify-center shrink-0">
                  <ClipboardList className="w-3.5 h-3.5" />
                </div>
                <h3 className="text-[12.5px] font-bold ink-primary truncate">
                  Khuyến nghị chiến thuật trước trận
                </h3>
              </div>
              <span className="text-[10.5px] font-semibold px-2 py-0.5 rounded-md surface-elevated ink-secondary tabular-nums shrink-0">
                {analysis.tacticalTips.length} chỉ dẫn
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {analysis.tacticalTips.map((tip, idx) => {
                const spanFull =
                  analysis.tacticalTips.length % 2 === 1 &&
                  idx === analysis.tacticalTips.length - 1;
                return (
                  <div
                    key={idx}
                    className={`surface-elevated rounded-lg px-3 py-2 flex items-start gap-2 min-w-0 ${
                      spanFull ? "md:col-span-2" : ""
                    }`}
                  >
                    <span className="h-4.5 w-4.5 rounded-md bg-accent-soft text-accent text-[10px] font-bold flex items-center justify-center shrink-0 mt-0.5 tabular-nums">
                      {idx + 1}
                    </span>
                    <p className="text-[12px] leading-snug ink-primary min-w-0">
                      {tip}
                    </p>
                  </div>
                );
              })}
            </div>
          </section>

          {/* 3C. Sleek Projected Best XI Board (1 GK · 4 DEF · 3 MID · 3 ATT) */}
          <section className="surface-card rounded-xl p-3 space-y-2 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <div
                  className={`h-6 w-6 rounded-md flex items-center justify-center shrink-0 ${
                    dark
                      ? "bg-emerald-500/16 text-emerald-300"
                      : "bg-emerald-500/14 text-emerald-700"
                  }`}
                >
                  <Shield className="w-3.5 h-3.5" />
                </div>
                <h3 className="text-[12.5px] font-bold ink-primary truncate">
                  Đội hình dự kiến mạnh nhất (Best XI · 1-4-3-3)
                </h3>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-[10.5px] ink-muted">
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-rose-400" />
                  Tấn công
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-emerald-400" />
                  Tiền vệ
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-sky-400" />
                  Hậu vệ
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-amber-400" />
                  Thủ môn
                </span>
              </div>
            </div>

            {analysis.bestXI.length === 0 ? (
              <div className="surface-elevated rounded-xl p-4 text-center text-xs ink-muted">
                Chưa đủ dữ liệu cầu thủ để xây dựng đội hình dự kiến.
              </div>
            ) : (
              <div
                className="relative rounded-xl p-2.5 overflow-hidden space-y-2"
                style={{
                  background: dark
                    ? "linear-gradient(180deg, rgba(16, 185, 129, 0.12) 0%, rgba(15, 23, 42, 0.42) 50%, rgba(16, 185, 129, 0.11) 100%), var(--bg-well)"
                    : "linear-gradient(180deg, rgba(16, 185, 129, 0.13) 0%, rgba(16, 185, 129, 0.05) 50%, rgba(16, 185, 129, 0.12) 100%), var(--bg-elevated)",
                }}
              >
                {/* Subtle SVG tactical pitch markings */}
                <svg
                  className="pointer-events-none absolute inset-0 w-full h-full opacity-25"
                  viewBox="0 0 1000 540"
                  preserveAspectRatio="none"
                  aria-hidden="true"
                >
                  <line
                    x1="32"
                    y1="270"
                    x2="968"
                    y2="270"
                    stroke={dark ? "#6ee7b7" : "#059669"}
                    strokeWidth="1.5"
                    strokeDasharray="6 6"
                  />
                  <circle
                    cx="500"
                    cy="270"
                    r="68"
                    fill="none"
                    stroke={dark ? "#6ee7b7" : "#059669"}
                    strokeWidth="1.5"
                  />
                  <rect
                    x="320"
                    y="16"
                    width="360"
                    height="92"
                    rx="6"
                    fill="none"
                    stroke={dark ? "#6ee7b7" : "#059669"}
                    strokeWidth="1.5"
                  />
                  <rect
                    x="320"
                    y="432"
                    width="360"
                    height="92"
                    rx="6"
                    fill="none"
                    stroke={dark ? "#6ee7b7" : "#059669"}
                    strokeWidth="1.5"
                  />
                </svg>

                {/* Row 1: ATT (top) */}
                {bestXIRows.ATT.length > 0 && (
                  <div className="relative z-10 space-y-1">
                    <div className="text-[9.5px] font-bold uppercase tracking-widest text-center ink-muted">
                      Hàng công ({bestXIRows.ATT.length})
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 max-w-4xl mx-auto">
                      {bestXIRows.ATT.map(renderBestXISlot)}
                    </div>
                  </div>
                )}

                {/* Row 2: MID */}
                {bestXIRows.MID.length > 0 && (
                  <div className="relative z-10 space-y-1">
                    <div className="text-[9.5px] font-bold uppercase tracking-widest text-center ink-muted">
                      Tuyến giữa ({bestXIRows.MID.length})
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 max-w-4xl mx-auto">
                      {bestXIRows.MID.map(renderBestXISlot)}
                    </div>
                  </div>
                )}

                {/* Row 3: DEF */}
                {bestXIRows.DEF.length > 0 && (
                  <div className="relative z-10 space-y-1">
                    <div className="text-[9.5px] font-bold uppercase tracking-widest text-center ink-muted">
                      Hàng thủ ({bestXIRows.DEF.length})
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                      {bestXIRows.DEF.map(renderBestXISlot)}
                    </div>
                  </div>
                )}

                {/* Row 4: GK (bottom) */}
                {bestXIRows.GK.length > 0 && (
                  <div className="relative z-10 space-y-1">
                    <div className="text-[9.5px] font-bold uppercase tracking-widest text-center ink-muted">
                      Thủ môn ({bestXIRows.GK.length})
                    </div>
                    <div className="flex flex-wrap justify-center gap-2">
                      {bestXIRows.GK.map((slot) => (
                        <div
                          key={`gk-wrap-${oppositionPlayerKey(slot.player)}`}
                          className="w-full sm:w-[216px] min-w-0"
                        >
                          {renderBestXISlot(slot)}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* 3D. Dense 3-Column Intelligence Grid */}
          <section className="grid grid-cols-1 lg:grid-cols-3 gap-2.5 min-w-0">
            {/* Column 1: Pressing Targets (Weak Links) */}
            <div className="surface-card rounded-xl p-3 flex flex-col gap-2 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <div
                    className={`h-7 w-7 rounded-lg flex items-center justify-center shrink-0 ${
                      dark
                        ? "bg-amber-500/16 text-amber-300"
                        : "bg-amber-500/14 text-amber-700"
                    }`}
                  >
                    <Target className="w-3.5 h-3.5" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-[12.5px] font-bold ink-primary truncate">
                      Mục tiêu ép Pressing
                    </h3>
                    <p className="text-[10.5px] ink-muted truncate">
                      Bình tĩnh · Tập trung · Dũng cảm yếu
                    </p>
                  </div>
                </div>
                <span className="text-[10.5px] font-bold px-2 py-0.5 rounded-md surface-elevated ink-secondary tabular-nums shrink-0">
                  {analysis.weakLinks.length}
                </span>
              </div>

              <div className="space-y-1.5 max-h-[420px] overflow-y-auto pr-0.5 min-w-0">
                {analysis.weakLinks.length === 0 ? (
                  <div
                    className={`rounded-lg p-3 text-xs font-medium text-center ${
                      dark
                        ? "bg-emerald-500/12 text-emerald-300"
                        : "bg-emerald-500/10 text-emerald-700"
                    }`}
                  >
                    Đối thủ không có mắt xích tâm lý rõ rệt.
                  </div>
                ) : (
                  analysis.weakLinks.map((item) => (
                    <div
                      key={`weak-${oppositionPlayerKey(item.player)}`}
                      className="surface-elevated rounded-lg px-2.5 py-1.5 space-y-1.5 min-w-0"
                    >
                      <div className="flex items-start justify-between gap-1.5 min-w-0">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1 min-w-0">
                            <button
                              type="button"
                              onClick={() => onOpenPlayer(item.player)}
                              className="text-[12px] font-bold ink-primary hover:text-accent truncate text-left transition-colors cursor-pointer"
                              title={item.player.name}
                            >
                              {item.player.name}
                            </button>
                            {item.inBestXI && (
                              <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-md bg-accent-soft text-accent shrink-0">
                                Chính
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1 text-[10px] ink-muted">
                            <span className="truncate">
                              {item.player.position || "—"}
                            </span>
                            <span>·</span>
                            <span className="tabular-nums">
                              CA {item.player.ca}
                            </span>
                          </div>
                        </div>

                        <span
                          title={`Tâm lý TB ${item.mentalComposite}/20`}
                          className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md tabular-nums shrink-0 ${
                            item.mentalComposite <= 9.5
                              ? dark
                                ? "bg-rose-500/18 text-rose-300"
                                : "bg-rose-500/14 text-rose-700"
                              : dark
                              ? "bg-amber-500/18 text-amber-300"
                              : "bg-amber-500/15 text-amber-700"
                          }`}
                        >
                          TB {item.mentalComposite}/20
                        </span>
                      </div>

                      <div className="flex flex-wrap gap-1">
                        {item.weaknesses.map((w) => (
                          <span
                            key={w.attr}
                            className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-md tabular-nums ${
                              w.value <= 9
                                ? dark
                                  ? "bg-rose-500/18 text-rose-300"
                                  : "bg-rose-500/14 text-rose-700"
                                : dark
                                ? "bg-amber-500/16 text-amber-300"
                                : "bg-amber-500/14 text-amber-700"
                            }`}
                          >
                            {w.label}
                          </span>
                        ))}
                      </div>

                      {item.weaknesses[0]?.tip && (
                        <div
                          className={`rounded-md px-2 py-1 text-[10.5px] leading-snug flex items-start gap-1.5 ${
                            dark
                              ? "bg-white/[0.04] ink-secondary"
                              : "bg-black/[0.04] ink-secondary"
                          }`}
                        >
                          <Zap className="w-3 h-3 text-accent shrink-0 mt-0.5" />
                          <span className="min-w-0">
                            {item.weaknesses[0].tip}
                          </span>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Column 2: Key Threats (Top 5) */}
            <div className="surface-card rounded-xl p-3 flex flex-col gap-2 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <div
                    className={`h-7 w-7 rounded-lg flex items-center justify-center shrink-0 ${
                      dark
                        ? "bg-rose-500/16 text-rose-300"
                        : "bg-rose-500/14 text-rose-700"
                    }`}
                  >
                    <Flame className="w-3.5 h-3.5" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-[12.5px] font-bold ink-primary truncate">
                      Ngòi nổ nguy hiểm
                    </h3>
                    <p className="text-[10.5px] ink-muted truncate">
                      Top {analysis.keyThreats.length} mũi nhọn cần phong tỏa
                    </p>
                  </div>
                </div>
                <span className="text-[10.5px] font-bold px-2 py-0.5 rounded-md surface-elevated ink-secondary tabular-nums shrink-0">
                  Top {analysis.keyThreats.length}
                </span>
              </div>

              <div className="space-y-1.5 max-h-[420px] overflow-y-auto pr-0.5 min-w-0">
                {analysis.keyThreats.length === 0 ? (
                  <div className="surface-elevated rounded-lg p-3 text-xs ink-muted text-center">
                    Chưa có dữ liệu ngòi nổ nổi bật.
                  </div>
                ) : (
                  analysis.keyThreats.map((item, idx) => {
                    const barColor =
                      item.threatScore >= 80
                        ? "bg-rose-500"
                        : item.threatScore >= 65
                        ? "bg-amber-500"
                        : "bg-sky-500";
                    return (
                      <div
                        key={`threat-${oppositionPlayerKey(item.player)}`}
                        className="surface-elevated rounded-lg px-2.5 py-1.5 space-y-1.5 min-w-0"
                      >
                        <div className="flex items-center justify-between gap-1.5 min-w-0">
                          <div className="flex items-center gap-1.5 min-w-0 flex-1">
                            <span
                              className={`text-[10px] font-extrabold px-1.5 py-0.5 rounded-md tabular-nums shrink-0 ${
                                idx === 0
                                  ? dark
                                    ? "bg-rose-500/22 text-rose-300"
                                    : "bg-rose-500/16 text-rose-700"
                                  : dark
                                  ? "bg-white/[0.08] ink-secondary"
                                  : "bg-black/[0.06] ink-secondary"
                              }`}
                            >
                              #{idx + 1}
                            </span>
                            <button
                              type="button"
                              onClick={() => onOpenPlayer(item.player)}
                              className="text-[12px] font-bold ink-primary hover:text-accent truncate text-left transition-colors cursor-pointer"
                              title={item.player.name}
                            >
                              {item.player.name}
                            </button>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <span className="text-[10px] font-medium ink-muted max-w-[76px] truncate">
                              {item.player.position || "—"}
                            </span>
                            <span
                              className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md tabular-nums ${
                                dark
                                  ? "bg-white/[0.08] ink-primary"
                                  : "bg-black/[0.06] ink-primary"
                              }`}
                            >
                              CA {item.player.ca}
                            </span>
                            {onComparePlayer && (
                              <button
                                type="button"
                                onClick={() => onComparePlayer(item.player)}
                                title={`So sánh ${item.player.name}`}
                                aria-label={`So sánh ${item.player.name}`}
                                className="btn-ghost rounded-md p-0.5 cursor-pointer"
                              >
                                <Scale className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Danger Bar */}
                        <div className="space-y-0.5">
                          <div className="flex items-center justify-between text-[10px]">
                            <span className="ink-muted font-medium">
                              Đe dọa
                            </span>
                            <span className="font-bold ink-primary tabular-nums">
                              {item.threatScore}/100
                            </span>
                          </div>
                          <div
                            className={`h-1.5 w-full rounded-full overflow-hidden ${
                              dark ? "bg-white/[0.07]" : "bg-black/[0.07]"
                            }`}
                          >
                            <div
                              className={`h-full rounded-full transition-all duration-500 ${barColor}`}
                              style={{
                                width: `${Math.max(
                                  4,
                                  Math.min(100, item.threatScore)
                                )}%`,
                              }}
                            />
                          </div>
                        </div>

                        {item.threatTags.length > 0 && (
                          <div className="flex flex-wrap gap-1">
                            {item.threatTags.map((tag) => (
                              <span
                                key={tag}
                                className={`text-[9.5px] font-semibold px-1.5 py-0.5 rounded-md ${
                                  dark
                                    ? "bg-rose-500/14 text-rose-300"
                                    : "bg-rose-500/12 text-rose-700"
                                }`}
                              >
                                {tag}
                              </span>
                            ))}
                          </div>
                        )}

                        <div
                          className={`rounded-md px-2 py-1 text-[10.5px] leading-snug flex items-start gap-1.5 ${
                            dark
                              ? "bg-white/[0.04] ink-secondary"
                              : "bg-black/[0.04] ink-secondary"
                          }`}
                        >
                          <ShieldAlert
                            className={`w-3 h-3 shrink-0 mt-0.5 ${
                              dark ? "text-rose-300" : "text-rose-600"
                            }`}
                          />
                          <span className="min-w-0">{item.counterTip}</span>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* Column 3: Medical, Bans, Fatigue & Card-Prone Alerts */}
            <div className="surface-card rounded-xl p-3 flex flex-col gap-2 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <div
                    className={`h-7 w-7 rounded-lg flex items-center justify-center shrink-0 ${
                      dark
                        ? "bg-sky-500/16 text-sky-300"
                        : "bg-sky-500/14 text-sky-700"
                    }`}
                  >
                    <AlertTriangle className="w-3.5 h-3.5" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-[12.5px] font-bold ink-primary truncate">
                      Y tế · Mệt mỏi · Dễ ăn thẻ
                    </h3>
                    <p className="text-[10.5px] ink-muted truncate">
                      Cảnh báo nhân sự &amp; kỷ luật
                    </p>
                  </div>
                </div>
                <span className="text-[10.5px] font-bold px-2 py-0.5 rounded-md surface-elevated ink-secondary tabular-nums shrink-0">
                  {totalAlerts}
                </span>
              </div>

              {/* Segmented sub-pills */}
              <div className="surface-well rounded-lg p-0.5 grid grid-cols-3 gap-0.5">
                {(
                  [
                    {
                      id: "absentees",
                      label: "Vắng mặt",
                      count: analysis.alerts.absentees.length,
                    },
                    {
                      id: "fatigued",
                      label: "Mệt mỏi",
                      count: analysis.alerts.fatigued.length,
                    },
                    {
                      id: "cardProne",
                      label: "Dễ thẻ",
                      count: analysis.alerts.cardProne.length,
                    },
                  ] as Array<{ id: AlertSubTab; label: string; count: number }>
                ).map((tab) => {
                  const active = alertTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setAlertTab(tab.id)}
                      className={`rounded-md px-1 py-1 text-[10px] transition-all flex items-center justify-center gap-0.5 min-w-0 cursor-pointer ${
                        active
                          ? "surface-card ink-primary font-bold shadow-sm"
                          : "ink-secondary hover:ink-primary font-medium"
                      }`}
                    >
                      <span className="truncate">{tab.label}</span>
                      <span className="tabular-nums opacity-80 shrink-0">
                        ({tab.count})
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Tab Content */}
              <div className="space-y-1.5 max-h-[380px] overflow-y-auto pr-0.5 min-w-0">
                {alertTab === "absentees" &&
                  (analysis.alerts.absentees.length === 0 ? (
                    <div className="surface-elevated rounded-lg p-3 text-xs ink-muted text-center">
                      Đối thủ không có cầu thủ chấn thương hay treo giò.
                    </div>
                  ) : (
                    analysis.alerts.absentees.map((a) => (
                      <div
                        key={`abs-${oppositionPlayerKey(a.player)}`}
                        className="surface-elevated rounded-lg px-2.5 py-1.5 space-y-1 min-w-0"
                      >
                        <div className="flex items-center justify-between gap-1.5 min-w-0">
                          <button
                            type="button"
                            onClick={() => onOpenPlayer(a.player)}
                            className="text-[12px] font-bold ink-primary hover:text-accent truncate text-left transition-colors cursor-pointer"
                            title={a.player.name}
                          >
                            {a.player.name}
                          </button>
                          <div className="flex items-center gap-1 shrink-0">
                            <span className="text-[10px] ink-muted max-w-[52px] truncate">
                              {a.player.position || "—"}
                            </span>
                            <span className="text-[10px] font-bold ink-secondary tabular-nums">
                              CA {a.player.ca}
                            </span>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 min-w-0">
                          {a.reason === "suspended" ? (
                            <Ban
                              className={`w-3 h-3 shrink-0 ${
                                dark ? "text-amber-300" : "text-amber-600"
                              }`}
                            />
                          ) : (
                            <HeartPulse
                              className={`w-3 h-3 shrink-0 ${
                                dark ? "text-rose-300" : "text-rose-600"
                              }`}
                            />
                          )}
                          <span
                            className={`text-[10.5px] font-semibold truncate ${
                              a.reason === "suspended"
                                ? dark
                                  ? "text-amber-300"
                                  : "text-amber-700"
                                : dark
                                ? "text-rose-300"
                                : "text-rose-700"
                            }`}
                            title={a.detail}
                          >
                            {a.detail}
                          </span>
                        </div>
                      </div>
                    ))
                  ))}

                {alertTab === "fatigued" &&
                  (analysis.alerts.fatigued.length === 0 ? (
                    <div className="surface-elevated rounded-lg p-3 text-xs ink-muted text-center">
                      Không ghi nhận cầu thủ đối thủ nào bị suy giảm thể lực.
                    </div>
                  ) : (
                    analysis.alerts.fatigued.map((p) => {
                      const condPct = getConditionPct(p.condition);
                      return (
                        <div
                          key={`fat-${oppositionPlayerKey(p)}`}
                          className="surface-elevated rounded-lg px-2.5 py-1.5 flex items-center justify-between gap-2 min-w-0"
                        >
                          <div className="min-w-0 flex-1">
                            <button
                              type="button"
                              onClick={() => onOpenPlayer(p)}
                              className="block max-w-full text-[12px] font-bold ink-primary hover:text-accent truncate text-left transition-colors cursor-pointer"
                              title={p.name}
                            >
                              {p.name}
                            </button>
                            <div className="text-[10px] ink-muted flex items-center gap-1">
                              <span className="truncate">
                                {p.position || "—"}
                              </span>
                              <span>·</span>
                              <span className="tabular-nums">CA {p.ca}</span>
                            </div>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            {condPct !== null && (
                              <span
                                className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md tabular-nums ${getConditionPillClass(
                                  condPct,
                                  dark
                                )}`}
                              >
                                {condPct}%
                              </span>
                            )}
                            <span
                              className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md tabular-nums ${
                                p.fatigue >= 400
                                  ? dark
                                    ? "bg-rose-500/18 text-rose-300"
                                    : "bg-rose-500/14 text-rose-700"
                                  : dark
                                  ? "bg-amber-500/16 text-amber-300"
                                  : "bg-amber-500/14 text-amber-700"
                              }`}
                            >
                              Mệt {p.fatigue}
                            </span>
                          </div>
                        </div>
                      );
                    })
                  ))}

                {alertTab === "cardProne" &&
                  (analysis.alerts.cardProne.length === 0 ? (
                    <div className="surface-elevated rounded-lg p-3 text-xs ink-muted text-center">
                      Không có cầu thủ đối thủ nào có chỉ số chơi bẩn cao (≥ 14).
                    </div>
                  ) : (
                    analysis.alerts.cardProne.map((p) => (
                      <div
                        key={`card-${oppositionPlayerKey(p)}`}
                        className="surface-elevated rounded-lg px-2.5 py-1.5 flex items-center justify-between gap-2 min-w-0"
                      >
                        <div className="min-w-0 flex-1">
                          <button
                            type="button"
                            onClick={() => onOpenPlayer(p)}
                            className="block max-w-full text-[12px] font-bold ink-primary hover:text-accent truncate text-left transition-colors cursor-pointer"
                            title={p.name}
                          >
                            {p.name}
                          </button>
                          <div className="text-[10px] ink-muted flex items-center gap-1">
                            <span className="truncate">
                              {p.position || "—"}
                            </span>
                            <span>·</span>
                            <span className="tabular-nums">CA {p.ca}</span>
                          </div>
                        </div>

                        <span
                          className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md tabular-nums shrink-0 ${
                            p.dirtiness >= 17
                              ? dark
                                ? "bg-rose-500/18 text-rose-300"
                                : "bg-rose-500/14 text-rose-700"
                              : dark
                              ? "bg-amber-500/16 text-amber-300"
                              : "bg-amber-500/14 text-amber-700"
                          }`}
                        >
                          Chơi bẩn {p.dirtiness}/20
                        </span>
                      </div>
                    ))
                  ))}
              </div>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
