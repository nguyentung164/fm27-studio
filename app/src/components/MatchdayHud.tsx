import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  FastForward,
  HeartPulse,
  Loader2,
  Lock,
  Maximize2,
  RefreshCw,
  Save,
  ShieldCheck,
  SkipForward,
  Sparkles,
  WifiOff,
  Zap,
} from "lucide-react";
import type { SquadPlayer, StatusResponse } from "../types";
import { formatIsoDateDisplay, normalizeFitnessPct } from "../utils/fieldMeta";
import type { LiveMatchResponse } from "../utils/liveMatch";
import { LiveMatchPanel } from "./LiveMatchPanel";
import { ClubCrest } from "./GameAvatar";

export interface MatchdayHudProps {
  status: StatusResponse | null;
  squad: SquadPlayer[];
  connected: boolean;
  readOnlyMode?: boolean;
  dark: boolean;
  onExitHud: () => void;
  onRefresh: () => void;
  onRunQuickAction: (
    action: string,
    target: string,
    label: string
  ) => Promise<void>;
  onRunEvent: (
    event: string,
    label: string,
    target: string
  ) => Promise<void>;
  onSimContinue?: () => Promise<void>;
  onSimInstantResult?: () => Promise<void>;
  onHealPlayer: (player: SquadPlayer) => Promise<void>;
  onMaxFitnessPlayer: (player: SquadPlayer) => Promise<void>;
  onOpenPlayerFull: (player: SquadPlayer) => void;
  onFetchLiveMatch?: () => Promise<LiveMatchResponse | null>;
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

type WatchMode = "live" | "watch" | "all";

function isPlayerInjured(p: SquadPlayer): boolean {
  return Boolean(p.isInjured) || Boolean(p.injuryText?.trim());
}

function getConditionBadgeClass(pct: number | null, dark: boolean): string {
  if (pct === null) return "surface-card ink-muted";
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

function urgencyTier(p: SquadPlayer): number {
  if (isPlayerInjured(p)) return 0;
  if ((p.suspensions ?? 0) > 0) return 1;
  return 2;
}

export function MatchdayHud({
  status,
  squad,
  connected,
  readOnlyMode = false,
  dark,
  onExitHud,
  onRefresh,
  onRunQuickAction,
  onRunEvent,
  onSimContinue,
  onSimInstantResult,
  onHealPlayer,
  onMaxFitnessPlayer,
  onOpenPlayerFull,
  onFetchLiveMatch,
  onToast,
  renderAvatar,
}: MatchdayHudProps) {
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [armedInstant, setArmedInstant] = useState(false);
  const [mode, setMode] = useState<WatchMode>("watch");
  const [refreshPulse, setRefreshPulse] = useState(false);
  const [playerBusy, setPlayerBusy] = useState<
    Record<string, "heal" | "fit">
  >({});
  const [fitnessBusyKey, setFitnessBusyKey] = useState<string | null>(null);

  const armedTimerRef = useRef<number | null>(null);
  const refreshTimerRef = useRef<number | null>(null);
  const playerBusyRef = useRef<Record<string, boolean>>({});
  const fitnessBusyRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (armedTimerRef.current !== null) {
        window.clearTimeout(armedTimerRef.current);
      }
      if (refreshTimerRef.current !== null) {
        window.clearTimeout(refreshTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if ((!connected || readOnlyMode) && armedInstant) {
      setArmedInstant(false);
      if (armedTimerRef.current !== null) {
        window.clearTimeout(armedTimerRef.current);
        armedTimerRef.current = null;
      }
    }
  }, [connected, readOnlyMode, armedInstant]);

  useEffect(() => {
    if (!armedInstant) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        if (armedTimerRef.current !== null) {
          window.clearTimeout(armedTimerRef.current);
          armedTimerRef.current = null;
        }
        setArmedInstant(false);
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [armedInstant]);

  const disarmInstant = () => {
    if (armedTimerRef.current !== null) {
      window.clearTimeout(armedTimerRef.current);
      armedTimerRef.current = null;
    }
    setArmedInstant(false);
  };

  const runControl = async (key: string, fn: () => Promise<void>) => {
    if (!connected || readOnlyMode || busyKey !== null) return;
    disarmInstant();
    setBusyKey(key);
    try {
      await fn();
    } finally {
      if (mountedRef.current) {
        setBusyKey(null);
      }
    }
  };

  const handleInstantResultClick = () => {
    if (!connected || readOnlyMode || busyKey !== null) return;
    if (!armedInstant) {
      setArmedInstant(true);
      if (armedTimerRef.current !== null) {
        window.clearTimeout(armedTimerRef.current);
      }
      armedTimerRef.current = window.setTimeout(() => {
        if (mountedRef.current) {
          setArmedInstant(false);
        }
        armedTimerRef.current = null;
      }, 4000);
      return;
    }

    void runControl("instant-result", () =>
      onSimInstantResult
        ? onSimInstantResult()
        : onRunEvent(
            "EventFmxRequestInstantResult",
            "Đấu nhanh — Instant Result",
            "game"
          )
    );
  };

  const handleRefreshClick = () => {
    if (!connected) return;
    setRefreshPulse(true);
    if (refreshTimerRef.current !== null) {
      window.clearTimeout(refreshTimerRef.current);
    }
    refreshTimerRef.current = window.setTimeout(() => {
      if (mountedRef.current) setRefreshPulse(false);
      refreshTimerRef.current = null;
    }, 650);
    onRefresh();
  };

  const handlePlayerAction = async (
    player: SquadPlayer,
    kind: "heal" | "fit"
  ) => {
    if (!connected || readOnlyMode || playerBusyRef.current[player.refKey]) return;
    if (kind === "fit" && fitnessBusyRef.current) return;
    playerBusyRef.current[player.refKey] = true;
    if (kind === "fit") {
      fitnessBusyRef.current = true;
      setFitnessBusyKey(player.refKey);
    }
    setPlayerBusy((prev) => ({ ...prev, [player.refKey]: kind }));
    try {
      if (kind === "heal") {
        await onHealPlayer(player);
      } else {
        await onMaxFitnessPlayer(player);
      }
    } finally {
      delete playerBusyRef.current[player.refKey];
      if (kind === "fit") {
        fitnessBusyRef.current = false;
        if (mountedRef.current) {
          setFitnessBusyKey(null);
        }
      }
      if (mountedRef.current) {
        setPlayerBusy((prev) => {
          const next = { ...prev };
          delete next[player.refKey];
          return next;
        });
      }
    }
  };

  const watchlist = useMemo(() => {
    const filtered = squad.filter((p) => {
      const injured = isPlayerInjured(p);
      const banned = (p.suspensions ?? 0) > 0;
      const fatigued = (p.fatigue ?? 0) >= 220;
      const condPct = normalizeFitnessPct(p.condition);
      const lowCond = condPct !== null && condPct > 0 && condPct < 85;
      return injured || banned || fatigued || lowCond;
    });

    return filtered.sort((a, b) => {
      const tierDiff = urgencyTier(a) - urgencyTier(b);
      if (tierDiff !== 0) return tierDiff;
      const rawCondA = normalizeFitnessPct(a.condition);
      const rawCondB = normalizeFitnessPct(b.condition);
      const condA = rawCondA !== null && rawCondA > 0 ? rawCondA : 100;
      const condB = rawCondB !== null && rawCondB > 0 ? rawCondB : 100;
      if (condA !== condB) return condA - condB;
      const fatDiff = (b.fatigue ?? 0) - (a.fatigue ?? 0);
      if (fatDiff !== 0) return fatDiff;
      return (b.ca ?? 0) - (a.ca ?? 0);
    });
  }, [squad]);

  const allSorted = useMemo(
    () =>
      [...squad].sort(
        (a, b) =>
          (b.ca ?? 0) - (a.ca ?? 0) || a.name.localeCompare(b.name, "vi")
      ),
    [squad]
  );

  const visiblePlayers = mode === "watch" ? watchlist : allSorted;

  const formattedDate = status?.gameDate
    ? formatIsoDateDisplay(status.gameDate)
    : connected
    ? "Đang đồng bộ FM27"
    : "Ngoại tuyến";

  return (
    <div className="h-screen w-full flex flex-col surface-canvas overflow-hidden select-none">
      {/* 1. Draggable Top Bar */}
      <header
        data-tauri-drag-region
        className="px-3 py-2 surface-card flex items-center justify-between gap-2 shrink-0 min-w-0"
      >
        <div
          data-tauri-drag-region
          className="min-w-0 flex-1 flex items-center gap-2"
        >
          <span className="relative flex h-2 w-2 shrink-0">
            {connected && (
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-70" />
            )}
            <span
              className={`relative inline-flex rounded-full h-2 w-2 ${
                connected ? "bg-emerald-500" : "bg-rose-500"
              }`}
            />
          </span>

          <ClubCrest
            uid={status?.club?.uid}
            name={status?.club?.name || "FM27"}
            size="xs"
            dark={dark}
            enabled={connected}
          />
          <div data-tauri-drag-region className="min-w-0 flex-1">
            <div
              data-tauri-drag-region
              className="flex items-center gap-1.5 min-w-0"
            >
              <span className="text-[9px] font-extrabold tracking-wider uppercase px-1.5 py-0.5 rounded-md bg-accent-soft text-accent shrink-0 leading-none">
                HUD
              </span>
              {readOnlyMode && (
                <span
                  title="Chế độ Chỉ Đọc đang bật — mọi lệnh ghi bị khóa an toàn"
                  className={`inline-flex items-center gap-0.5 text-[9px] font-extrabold px-1.5 py-0.5 rounded-md shrink-0 leading-none ${
                    dark
                      ? "bg-amber-500/20 text-amber-300"
                      : "bg-amber-500/18 text-amber-800"
                  }`}
                >
                  <Lock className="w-2.5 h-2.5" />
                  <span>Chỉ đọc</span>
                </span>
              )}
              <span className="text-[12px] font-bold ink-primary truncate leading-tight">
                {status?.club?.name || "FM27"}
              </span>
            </div>
            <div
              data-tauri-drag-region
              className="text-[10px] ink-muted tabular-nums truncate leading-tight mt-0.5"
            >
              {formattedDate}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            data-tauri-drag-region="false"
            onClick={handleRefreshClick}
            disabled={!connected}
            title="Làm mới đội hình"
            aria-label="Làm mới đội hình"
            className="btn-tonal w-7 h-7 rounded-lg inline-flex items-center justify-center cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${refreshPulse ? "animate-spin" : ""}`}
            />
          </button>

          <button
            type="button"
            data-tauri-drag-region="false"
            onClick={onExitHud}
            title="Quay lại giao diện đầy đủ (Ctrl+Shift+H)"
            className="btn-tonal h-7 rounded-lg px-2 text-[11px] font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer whitespace-nowrap"
          >
            <Maximize2 className="w-3 h-3 shrink-0" />
            <span>Mở rộng</span>
          </button>
        </div>
      </header>

      {/* 2. 4 Instant Matchday Controls */}
      <section className="px-3 pt-2 pb-1.5 grid grid-cols-2 gap-1.5 shrink-0 min-w-0">
        {/* Button 1: Heal All Injuries */}
        <button
          type="button"
          disabled={!connected || readOnlyMode || busyKey !== null}
          onClick={() =>
            void runControl("heal-team", () =>
              onRunQuickAction(
                "TeamRemoveAllInjuries",
                "team",
                "Chữa chấn thương cả đội"
              )
            )
          }
          className={`rounded-xl px-2.5 py-2 flex items-center gap-1.5 text-left transition-all active:scale-[0.98] cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed min-w-0 ${
            dark
              ? "bg-emerald-500/14 hover:bg-emerald-500/22 text-emerald-300"
              : "bg-emerald-500/12 hover:bg-emerald-500/20 text-emerald-700"
          }`}
        >
          {busyKey === "heal-team" ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
          ) : (
            <HeartPulse className="w-3.5 h-3.5 shrink-0" />
          )}
          <span className="text-[12px] font-bold truncate leading-none">
            Chữa chấn thương
          </span>
        </button>

        {/* Button 2: Max Morale */}
        <button
          type="button"
          disabled={!connected || readOnlyMode || busyKey !== null}
          onClick={() =>
            void runControl("morale-team", () =>
              onRunQuickAction(
                "TeamChangeAllMorale",
                "team",
                "Kéo tinh thần cả đội lên Max"
              )
            )
          }
          className={`rounded-xl px-2.5 py-2 flex items-center gap-1.5 text-left transition-all active:scale-[0.98] cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed min-w-0 ${
            dark
              ? "bg-sky-500/14 hover:bg-sky-500/22 text-sky-300"
              : "bg-sky-500/12 hover:bg-sky-500/20 text-sky-700"
          }`}
        >
          {busyKey === "morale-team" ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
          ) : (
            <Sparkles className="w-3.5 h-3.5 shrink-0" />
          )}
          <span className="text-[12px] font-bold truncate leading-none">
            Max tinh thần
          </span>
        </button>

        {/* Button 3: Instant Result (2-click safety confirm) */}
        <button
          type="button"
          disabled={!connected || readOnlyMode || busyKey !== null}
          onClick={handleInstantResultClick}
          title={
            armedInstant
              ? "Nhấn lần nữa để thực thi Đấu nhanh ngay lập tức"
              : "Đấu nhanh trận đấu hiện tại (xác nhận 2 bước)"
          }
          className={`rounded-xl px-2.5 py-2 flex items-center gap-1.5 text-left transition-all active:scale-[0.98] cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed min-w-0 ${
            armedInstant
              ? dark
                ? "bg-amber-500/30 text-amber-200 animate-pulse shadow-sm"
                : "bg-amber-500/26 text-amber-900 animate-pulse shadow-sm"
              : dark
              ? "bg-amber-500/14 hover:bg-amber-500/22 text-amber-300"
              : "bg-amber-500/14 hover:bg-amber-500/22 text-amber-700"
          }`}
        >
          {busyKey === "instant-result" ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
          ) : armedInstant ? (
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          ) : (
            <FastForward className="w-3.5 h-3.5 shrink-0" />
          )}
          <span className="text-[12px] font-bold truncate leading-none">
            {armedInstant ? "Xác nhận đấu?" : "Đấu nhanh"}
          </span>
        </button>

        {/* Button 4: Quick Save / Next Date */}
        <div className="grid grid-cols-2 gap-1.5 min-w-0">
          <button
            type="button"
            disabled={!connected || readOnlyMode || busyKey !== null}
            onClick={() =>
              void runControl("next-date", () =>
                onSimContinue
                  ? onSimContinue()
                  : onRunEvent("EventFmxContinueGame", "Qua ngày (Next Date)", "game")
              )
            }
            title="Qua ngày (Continue) trong FM27"
            className={`rounded-xl px-2 py-2 flex items-center justify-center gap-1 transition-all active:scale-[0.98] cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed min-w-0 ${
              dark
                ? "bg-emerald-500/18 hover:bg-emerald-500/26 text-emerald-300"
                : "bg-emerald-500/14 hover:bg-emerald-500/22 text-emerald-700"
            }`}
          >
            {busyKey === "next-date" ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
            ) : (
              <SkipForward className="w-3.5 h-3.5 shrink-0" />
            )}
            <span className="text-[11px] font-bold truncate leading-none">Qua ngày</span>
          </button>
          <button
            type="button"
            disabled={!connected || readOnlyMode || busyKey !== null}
            onClick={() =>
              void runControl("quick-save", () =>
                onRunEvent("EventFmxSaveGame", "Lưu game nhanh", "game")
              )
            }
            title="Lưu game FM27 nhanh"
            className={`rounded-xl px-2 py-2 flex items-center justify-center gap-1 transition-all active:scale-[0.98] cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed min-w-0 ${
              dark
                ? "bg-violet-500/16 hover:bg-violet-500/24 text-violet-300"
                : "bg-violet-500/12 hover:bg-violet-500/20 text-violet-700"
            }`}
          >
            {busyKey === "quick-save" ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
            ) : (
              <Save className="w-3.5 h-3.5 shrink-0" />
            )}
            <span className="text-[11px] font-bold truncate leading-none">Lưu</span>
          </button>
        </div>
      </section>

      {/* 3. Live Matchday Watchlist */}
      <section className="flex-1 min-h-0 flex flex-col px-3 pb-2.5 min-w-0">
        {/* Segmented Sub-Header */}
        <div className="pb-1.5 shrink-0">
          <div className="surface-well rounded-xl p-0.5 grid grid-cols-3 gap-0.5">
            <button
              type="button"
              onClick={() => setMode("live")}
              className={`rounded-lg px-1.5 py-1 text-[11px] transition-all flex items-center justify-center gap-1 min-w-0 cursor-pointer ${
                mode === "live"
                  ? "surface-card ink-primary font-bold shadow-sm"
                  : "ink-secondary hover:ink-primary font-medium"
              }`}
            >
              <span className="truncate">Trực tiếp</span>
            </button>

            <button
              type="button"
              onClick={() => setMode("watch")}
              className={`rounded-lg px-1.5 py-1 text-[11px] transition-all flex items-center justify-center gap-1 min-w-0 cursor-pointer ${
                mode === "watch"
                  ? "surface-card ink-primary font-bold shadow-sm"
                  : "ink-secondary hover:ink-primary font-medium"
              }`}
            >
              <span className="truncate">Cần chú ý</span>
              <span
                className={`tabular-nums text-[10px] font-bold px-1 py-0.5 rounded-md leading-none shrink-0 ${
                  watchlist.length > 0
                    ? dark
                      ? "bg-amber-500/18 text-amber-300"
                      : "bg-amber-500/16 text-amber-700"
                    : "opacity-75"
                }`}
              >
                {watchlist.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setMode("all")}
              className={`rounded-lg px-1.5 py-1 text-[11px] transition-all flex items-center justify-center gap-1 min-w-0 cursor-pointer ${
                mode === "all"
                  ? "surface-card ink-primary font-bold shadow-sm"
                  : "ink-secondary hover:ink-primary font-medium"
              }`}
            >
              <span className="truncate">Toàn đội</span>
              <span className="tabular-nums text-[10px] opacity-80 shrink-0">
                ({squad.length})
              </span>
            </button>
          </div>
        </div>

        {/* Scrollable Player List or Live Match Telemetry */}
        <div className="flex-1 min-h-0 overflow-y-auto space-y-1 pr-0.5 min-w-0">
          {mode === "live" && onFetchLiveMatch ? (
            <LiveMatchPanel
              dark={dark}
              connected={connected}
              clubName={status?.club?.name}
              gameDate={status?.gameDate}
              squad={squad}
              compact
              readOnlyMode={readOnlyMode}
              bridgeVersion={status?.version}
              onFetchLiveMatch={onFetchLiveMatch}
              onHealPlayer={async (refKey, name) => {
                const found = squad.find((p) => p.refKey === refKey);
                if (found) {
                  await handlePlayerAction(found, "heal");
                } else {
                  await onRunQuickAction(
                    "PersonRemoveAllInjuries",
                    "person",
                    `Chữa chấn thương ${name}`
                  );
                }
              }}
              onMaxFitnessPlayer={async (refKey) => {
                const found = squad.find((p) => p.refKey === refKey);
                if (found) await handlePlayerAction(found, "fit");
              }}
              onOpenPlayer={(refKey) => {
                const found = squad.find((p) => p.refKey === refKey);
                if (found) onOpenPlayerFull(found);
              }}
              onToast={onToast}
              renderAvatar={renderAvatar}
            />
          ) : !connected ? (
            <div className="surface-elevated rounded-xl p-3.5 text-center space-y-1.5">
              <div
                className={`mx-auto h-7 w-7 rounded-lg flex items-center justify-center ${
                  dark
                    ? "bg-rose-500/16 text-rose-300"
                    : "bg-rose-500/12 text-rose-600"
                }`}
              >
                <WifiOff className="w-3.5 h-3.5" />
              </div>
              <p className="text-xs font-bold ink-primary">
                Chưa kết nối FM27 Bridge
              </p>
              <p className="text-[11px] ink-muted leading-snug">
                Mở Football Manager 2027 để kích hoạt điều khiển Matchday trực tiếp.
              </p>
            </div>
          ) : mode === "watch" && watchlist.length === 0 ? (
            <div
              className={`rounded-xl px-3 py-3 flex items-center gap-2 text-xs font-semibold leading-snug ${
                dark
                  ? "bg-emerald-500/14 text-emerald-300"
                  : "bg-emerald-500/12 text-emerald-700"
              }`}
            >
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>
                Toàn đội đang sung sức — không ai chấn thương hay quá tải!
              </span>
            </div>
          ) : visiblePlayers.length === 0 ? (
            <div className="surface-elevated rounded-xl p-3.5 text-center text-xs ink-muted">
              Chưa có cầu thủ nào trong danh sách đội hình.
            </div>
          ) : (
            visiblePlayers.map((p) => {
              const injured = isPlayerInjured(p);
              const banned = (p.suspensions ?? 0) > 0;
              const fatigued = (p.fatigue ?? 0) >= 220;
              const rawCondPct = normalizeFitnessPct(p.condition);
              const condPct = rawCondPct !== null && rawCondPct > 0 ? rawCondPct : null;
              const rowBusy = playerBusy[p.refKey];

              return (
                <div
                  key={p.refKey}
                  className="surface-elevated rounded-xl px-2.5 py-1.5 flex items-center justify-between gap-2 min-w-0"
                >
                  {/* Left: Player Name + Micro Status Badges */}
                  <div className="min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => onOpenPlayerFull(p)}
                      title={`Mở ${p.name} trong giao diện đầy đủ`}
                      className="block max-w-full truncate text-[11.5px] font-semibold ink-primary hover:text-accent transition-colors text-left leading-tight cursor-pointer"
                    >
                      {p.name}
                    </button>

                    <div className="flex flex-wrap items-center gap-1 mt-0.5">
                      <span
                        className={`text-[9.5px] font-semibold px-1.5 py-0.5 rounded-md leading-none max-w-[70px] truncate ${
                          dark
                            ? "bg-white/[0.06] ink-secondary"
                            : "bg-black/[0.05] ink-secondary"
                        }`}
                        title={p.position || (p.isGoalkeeper ? "GK" : "—")}
                      >
                        {p.position || (p.isGoalkeeper ? "GK" : "—")}
                      </span>

                      {condPct !== null && (
                        <span
                          className={`text-[9.5px] font-bold px-1.5 py-0.5 rounded-md leading-none tabular-nums ${getConditionBadgeClass(
                            condPct,
                            dark
                          )}`}
                          title="Thể lực hiện tại"
                        >
                          {condPct}%
                        </span>
                      )}

                      {injured && (
                        <span
                          className={`text-[9.5px] font-bold px-1.5 py-0.5 rounded-md leading-none ${
                            dark
                              ? "bg-rose-500/20 text-rose-300"
                              : "bg-rose-500/14 text-rose-700"
                          }`}
                          title={p.injuryText || "Đang chấn thương"}
                        >
                          CT
                        </span>
                      )}

                      {banned && (
                        <span
                          className={`text-[9.5px] font-bold px-1.5 py-0.5 rounded-md leading-none tabular-nums ${
                            dark
                              ? "bg-amber-500/20 text-amber-300"
                              : "bg-amber-500/16 text-amber-700"
                          }`}
                          title={`Treo giò ${p.suspensions} trận`}
                        >
                          TG {p.suspensions}
                        </span>
                      )}

                      {fatigued && (
                        <span
                          className={`text-[9.5px] font-bold px-1.5 py-0.5 rounded-md leading-none tabular-nums ${
                            (p.fatigue ?? 0) >= 400
                              ? dark
                                ? "bg-rose-500/18 text-rose-300"
                                : "bg-rose-500/14 text-rose-700"
                              : dark
                              ? "bg-amber-500/16 text-amber-300"
                              : "bg-amber-500/14 text-amber-700"
                          }`}
                          title={`Độ mệt mỏi ${p.fatigue}`}
                        >
                          Mệt {p.fatigue}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Right: Per-player Quick Action Pills */}
                  <div className="flex items-center gap-1 shrink-0">
                    {injured && (
                      <button
                        type="button"
                        disabled={!connected || readOnlyMode || Boolean(rowBusy)}
                        onClick={() => void handlePlayerAction(p, "heal")}
                        title="Chữa chấn thương ngay"
                        className={`rounded-lg px-2 py-1 text-[10px] font-bold inline-flex items-center gap-1 transition-all active:scale-95 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                          dark
                            ? "bg-rose-500/18 hover:bg-rose-500/28 text-rose-300"
                            : "bg-rose-500/14 hover:bg-rose-500/24 text-rose-700"
                        }`}
                      >
                        {rowBusy === "heal" ? (
                          <Loader2 className="w-3 h-3 animate-spin shrink-0" />
                        ) : (
                          <HeartPulse className="w-3 h-3 shrink-0" />
                        )}
                        <span>Chữa</span>
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={
                        !connected ||
                        readOnlyMode ||
                        Boolean(rowBusy) ||
                        fitnessBusyKey !== null
                      }
                      onClick={() => void handlePlayerAction(p, "fit")}
                      title={
                        fitnessBusyKey !== null && fitnessBusyKey !== p.refKey
                          ? "Đang hồi phục thể lực cầu thủ khác..."
                          : "Hồi phục 100% thể lực & sắc bén"
                      }
                      className={`rounded-lg px-2 py-1 text-[10px] font-bold inline-flex items-center gap-1 transition-all active:scale-95 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                        dark
                          ? "bg-emerald-500/16 hover:bg-emerald-500/26 text-emerald-300"
                          : "bg-emerald-500/14 hover:bg-emerald-500/24 text-emerald-700"
                      }`}
                    >
                      {rowBusy === "fit" || fitnessBusyKey === p.refKey ? (
                        <Loader2 className="w-3 h-3 animate-spin shrink-0" />
                      ) : (
                        <Zap className="w-3 h-3 shrink-0" />
                      )}
                      <span>100%</span>
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </section>
    </div>
  );
}
