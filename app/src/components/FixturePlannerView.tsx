import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Ban,
  Calendar,
  CalendarClock,
  CalendarPlus,
  Clock,
  Flame,
  HeartPulse,
  Home,
  Info,
  Layers,
  Loader2,
  Plane,
  Plus,
  Radar,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Trash2,
  Trophy,
  Users,
  WifiOff,
  X,
  Zap,
} from "lucide-react";
import type { ClubAuditPlayer, SquadPlayer } from "../types";
import { ClubCrest, GameAvatar } from "./GameAvatar";
import { FixtureCongestionChart } from "./charts/FixtureCongestionChart";
import { ForcedResultsPanel } from "./ForcedResultsPanel";
import { FixtureConditionsCard } from "./SecretIntelRadarView";
import { bridgeApi } from "../api";
import {
  buildFallbackFixturesFromSquad,
  buildRotationPlan,
  createSimulatedCongestionPack,
  createSimulatedFixture,
  FORMATION_PRESETS,
  formatFixtureDateFull,
  formatFixtureDateShort,
  SIMULATED_FIXTURE_PRESETS,
  type FixtureItem,
  type FixturesResponse,
  type FormationSlots,
  type RotationLine,
  type RotationPlanMatch,
  type RotationPlayerEntry,
  type RotationSquadTier,
  type RotationTeamSheet,
  type SimulatedFixtureDraft,
} from "../utils/fixturePlanner";

export interface FixturePlannerViewProps {
  dark: boolean;
  connected: boolean;
  clubName?: string;
  gameDate?: string;
  squad: SquadPlayer[];
  auditPlayers?: ClubAuditPlayer[];
  bridgeVersion?: string;
  onFetchFixtures: (force?: boolean) => Promise<FixturesResponse | null>;
  onOpenEntity: (
    refKey: string,
    name: string,
    kind?: "person" | "club"
  ) => void;
  onScoutOpponent?: (clubRefKey: string, clubName: string) => void;
  renderAvatar?: (
    uid: number,
    name: string,
    kind: "person" | "club"
  ) => React.ReactNode;
}

// ---------------------------------------------------------------------------
// Tonal Color Helpers (Zero Borders — Light & Dark Safe)
// ---------------------------------------------------------------------------

function getLineBadgeClass(line: RotationLine, dark: boolean): string {
  switch (line) {
    case "GK":
      return dark
        ? "bg-amber-400/18 text-amber-300"
        : "bg-amber-500/15 text-amber-700";
    case "DEF":
      return dark
        ? "bg-sky-400/18 text-sky-300"
        : "bg-sky-500/14 text-sky-700";
    case "MID":
      return dark
        ? "bg-emerald-400/18 text-emerald-300"
        : "bg-emerald-500/14 text-emerald-700";
    case "ATT":
      return dark
        ? "bg-rose-400/18 text-rose-300"
        : "bg-rose-500/14 text-rose-700";
  }
}

function getTierBadgeClass(
  tier: RotationSquadTier,
  active: boolean,
  dark: boolean
): string {
  if (!active) {
    return "surface-well ink-muted hover:ink-primary";
  }
  switch (tier) {
    case "A-Team":
      return dark
        ? "bg-emerald-500/22 text-emerald-300"
        : "bg-emerald-500/18 text-emerald-800";
    case "Hybrid":
      return dark
        ? "bg-amber-500/22 text-amber-300"
        : "bg-amber-500/18 text-amber-800";
    case "B-Team":
      return dark
        ? "bg-sky-500/22 text-sky-300"
        : "bg-sky-500/18 text-sky-800";
  }
}

function getRestPillInfo(
  daysRest: number,
  index: number,
  dark: boolean
): { label: string; cls: string; urgent: boolean } {
  if (daysRest < 0) {
    return {
      label: index === 0 ? "Trận kế tiếp" : "Chưa rõ ngày nghỉ",
      cls: "surface-elevated ink-secondary",
      urgent: false,
    };
  }
  if (daysRest <= 3) {
    return {
      label: `Nghỉ ${daysRest} ngày!`,
      cls: dark
        ? "bg-rose-500/22 text-rose-300"
        : "bg-rose-500/15 text-rose-700",
      urgent: true,
    };
  }
  if (daysRest === 4) {
    return {
      label: `Nghỉ ${daysRest} ngày`,
      cls: dark
        ? "bg-amber-500/20 text-amber-300"
        : "bg-amber-500/15 text-amber-700",
      urgent: false,
    };
  }
  return {
    label: `Nghỉ ${daysRest} ngày`,
    cls: dark
      ? "bg-emerald-500/18 text-emerald-300"
      : "bg-emerald-500/14 text-emerald-700",
    urgent: false,
  };
}

function getConditionBarColor(pct: number): string {
  if (pct >= 85) return "bg-emerald-500";
  if (pct >= 74) return "bg-amber-500";
  return "bg-rose-500";
}

function getConditionTextClass(pct: number, dark: boolean): string {
  if (pct >= 85) return dark ? "text-emerald-300" : "text-emerald-700";
  if (pct >= 74) return dark ? "text-amber-300" : "text-amber-700";
  return dark ? "text-rose-300" : "text-rose-700";
}

function getDifficultyDotColor(rating: number): string {
  if (rating >= 5) return "bg-rose-500";
  if (rating === 4) return "bg-orange-500";
  if (rating === 3) return "bg-amber-400";
  if (rating === 2) return "bg-sky-400";
  return "bg-emerald-400";
}

function DifficultyDots({
  rating,
  dark,
  size = "md",
}: {
  rating: number;
  dark: boolean;
  size?: "sm" | "md";
}) {
  const filledColor = getDifficultyDotColor(rating);
  const emptyColor = dark ? "bg-white/12" : "bg-slate-900/10";
  const dotCls = size === "sm" ? "w-2 h-2" : "w-2.5 h-2.5";

  return (
    <div
      className="flex items-center gap-1"
      title={`Độ khó trận đấu: ${rating}/5`}
      aria-label={`Độ khó ${rating} trên 5`}
    >
      {[1, 2, 3, 4, 5].map((n) => (
        <span
          key={n}
          className={`${dotCls} rounded-full transition-colors ${
            n <= rating ? filledColor : emptyColor
          }`}
        />
      ))}
    </div>
  );
}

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

// ---------------------------------------------------------------------------
// Main Component
// ---------------------------------------------------------------------------

export const FixturePlannerView: React.FC<FixturePlannerViewProps> = ({
  dark,
  connected,
  clubName,
  gameDate,
  squad,
  auditPlayers,
  bridgeVersion,
  onFetchFixtures,
  onOpenEntity,
  onScoutOpponent,
  renderAvatar,
}) => {
  const [liveResponse, setLiveResponse] = useState<FixturesResponse | null>(
    null
  );
  const [loading, setLoading] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [simulatedFixtures, setSimulatedFixtures] = useState<FixtureItem[]>([]);
  const [tierOverrides, setTierOverrides] = useState<
    Record<string, RotationSquadTier>
  >({});
  const [formationId, setFormationId] = useState<string>("4-3-3");
  const [selectedMatchId, setSelectedMatchId] = useState<string | null>(null);
  const [timelineLayout, setTimelineLayout] = useState<"strip" | "grid">(
    "strip"
  );
  const [showSimDrawer, setShowSimDrawer] = useState(false);
  const [bottomTab, setBottomTab] = useState<"unavailable" | "reserves">(
    "unavailable"
  );

  // Simulator form state
  const [simDraft, setSimDraft] = useState<SimulatedFixtureDraft>({
    opponentName: "Arsenal",
    competition: "Premier League",
    stage: "Vòng 30",
    opponentRep: 8400,
    isHome: false,
    daysAfterLast: 3,
  });

  const overloadSectionRef = useRef<HTMLDivElement | null>(null);
  const fetchedOnceRef = useRef(false);

  const handleLoadFixtures = useCallback(async (force = false) => {
    if (!connected) return;
    setLoading(true);
    setFetchError(null);
    try {
      const res = await onFetchFixtures(force);
      if (res && res.ok) {
        setLiveResponse(res);
      } else if (res && res.error) {
        setFetchError(res.error);
        setLiveResponse(null);
      } else {
        setLiveResponse(null);
      }
    } catch (err) {
      setFetchError(
        err instanceof Error ? err.message : "Không thể tải lịch thi đấu từ Bridge"
      );
      setLiveResponse(null);
    } finally {
      setLoading(false);
    }
  }, [connected, onFetchFixtures]);

  useEffect(() => {
    if (connected && !fetchedOnceRef.current) {
      fetchedOnceRef.current = true;
      void handleLoadFixtures();
    }
  }, [connected, handleLoadFixtures]);

  // Build fallback blueprint from live squad + auditPlayers when Bridge v5.3 or no live fixtures yet
  const fallbackData = useMemo(
    () =>
      buildFallbackFixturesFromSquad(
        squad ?? [],
        auditPlayers ?? [],
        clubName || "Câu lạc bộ của bạn",
        gameDate || ""
      ),
    [squad, auditPlayers, clubName, gameDate]
  );

  const effectiveClubName =
    liveResponse?.clubName || clubName || fallbackData.clubName;
  const effectiveGameDate =
    liveResponse?.gameDate || gameDate || fallbackData.gameDate;

  // Prefer Bridge v6.0 live squadReadiness if populated; merge fallback if empty
  const effectiveSquadReadiness = useMemo(() => {
    if (liveResponse?.squadReadiness && liveResponse.squadReadiness.length > 0) {
      return liveResponse.squadReadiness;
    }
    return fallbackData.squadReadiness;
  }, [liveResponse, fallbackData]);

  const liveFixtures = useMemo(
    () => (liveResponse?.fixtures ?? []).filter((f) => !f.isPlayed),
    [liveResponse]
  );

  const isFallbackMode = liveFixtures.length === 0;

  // Combine live fixtures + user-added simulated fixtures
  const combinedFixtures = useMemo(
    () => [...liveFixtures, ...simulatedFixtures],
    [liveFixtures, simulatedFixtures]
  );

  const activeFormationSlots: FormationSlots = useMemo(() => {
    const found = FORMATION_PRESETS.find((f) => f.id === formationId);
    return found ? found.slots : FORMATION_PRESETS[0].slots;
  }, [formationId]);

  const rotationPlan = useMemo(
    () =>
      buildRotationPlan(
        combinedFixtures,
        effectiveSquadReadiness,
        activeFormationSlots,
        tierOverrides,
        effectiveGameDate
      ),
    [
      combinedFixtures,
      effectiveSquadReadiness,
      activeFormationSlots,
      tierOverrides,
      effectiveGameDate,
    ]
  );

  const selectedMatch: RotationPlanMatch | null = useMemo(() => {
    if (!rotationPlan.matches.length) return null;
    if (selectedMatchId) {
      const found = rotationPlan.matches.find(
        (m) => m.fixture.id === selectedMatchId
      );
      if (found) return found;
    }
    return rotationPlan.matches[0];
  }, [rotationPlan.matches, selectedMatchId]);

  const handleOverrideTier = useCallback(
    (fixtureId: string, tier: RotationSquadTier, recommended: RotationSquadTier) => {
      setTierOverrides((prev) => {
        const next = { ...prev };
        if (tier === recommended) {
          delete next[fixtureId];
        } else {
          next[fixtureId] = tier;
        }
        return next;
      });
    },
    []
  );

  const handleResetAllOverrides = useCallback(() => {
    setTierOverrides({});
  }, []);

  const handleAddSimulatedMatch = useCallback(() => {
    const nextFx = createSimulatedFixture(
      combinedFixtures,
      effectiveGameDate,
      simDraft
    );
    setSimulatedFixtures((prev) => [...prev, nextFx]);
    setSelectedMatchId(nextFx.id);
    setShowSimDrawer(false);
  }, [combinedFixtures, effectiveGameDate, simDraft]);

  const handleAddSimulatedPack = useCallback(() => {
    const pack = createSimulatedCongestionPack(
      effectiveGameDate,
      combinedFixtures
    );
    setSimulatedFixtures((prev) => [...prev, ...pack]);
    if (pack.length > 0) setSelectedMatchId(pack[0].id);
    setShowSimDrawer(false);
  }, [effectiveGameDate, combinedFixtures]);

  const handleRemoveSimulated = useCallback((fixtureId: string) => {
    setSimulatedFixtures((prev) => prev.filter((f) => f.id !== fixtureId));
    setTierOverrides((prev) => {
      if (!(fixtureId in prev)) return prev;
      const next = { ...prev };
      delete next[fixtureId];
      return next;
    });
  }, []);

  const handleClearSimulated = useCallback(() => {
    setSimulatedFixtures([]);
    setTierOverrides({});
  }, []);

  const overrideCount = Object.keys(tierOverrides).length;
  const peakCongestion = rotationPlan.schedule.peakCongestion;

  const readinessUidMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of effectiveSquadReadiness) {
      if (p.refKey && p.uid > 0) {
        map.set(p.refKey, p.uid);
      }
    }
    return map;
  }, [effectiveSquadReadiness]);

  const peakCongestionCompetitions = useMemo(() => {
    if (!peakCongestion) return [] as string[];
    const idSet = new Set(peakCongestion.fixtureIds);
    const seen = new Set<string>();
    const list: string[] = [];
    for (const m of rotationPlan.matches) {
      if (!idSet.has(m.fixture.id)) continue;
      const comp = (m.fixture.competition || "").trim();
      if (comp && !seen.has(comp)) {
        seen.add(comp);
        list.push(comp);
      }
    }
    return list;
  }, [peakCongestion, rotationPlan.matches]);

  const handleFetchFixtureConditions = useCallback(
    () => bridgeApi.getFixtureConditions(),
    []
  );

  const renderPersonAvatar = (uid: number, name: string, refKey?: string) => {
    const resolvedUid = extractUidFromRefKey(refKey, uid);
    return renderAvatar ? (
      renderAvatar(resolvedUid ?? 0, name, "person")
    ) : (
      <GameAvatar
        uid={resolvedUid}
        refKey={refKey}
        name={name}
        kind="person"
        size="sm"
        dark={dark}
      />
    );
  };

  const renderClubAvatar = (uid: number, name: string, refKey?: string) => {
    const resolvedUid = extractUidFromRefKey(refKey, uid);
    return renderAvatar ? (
      renderAvatar(resolvedUid ?? 0, name, "club")
    ) : (
      <ClubCrest
        uid={resolvedUid}
        refKey={refKey}
        name={name}
        size="sm"
        dark={dark}
      />
    );
  };

  return (
    <div className="h-full overflow-y-auto px-5 py-5 space-y-5">
      {/* ==================== HERO HEADER ==================== */}
      <div className="surface-hero rounded-2xl p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-accent-soft text-accent">
                <CalendarClock className="w-3.5 h-3.5" />
                Kế hoạch Xoay tua A/B
              </span>
              {effectiveClubName && (
                <span className="inline-flex items-center gap-1.5 pl-1.5 pr-2.5 py-0.5 rounded-full text-[11px] font-medium surface-elevated ink-primary max-w-full">
                  <ClubCrest name={effectiveClubName} size="xs" dark={dark} />
                  <span className="truncate">{effectiveClubName}</span>
                </span>
              )}
              {effectiveGameDate && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium surface-elevated ink-secondary tabular-nums">
                  <Calendar className="w-3 h-3" />
                  {formatFixtureDateFull(effectiveGameDate)}
                </span>
              )}
              {bridgeVersion && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono-code surface-well ink-muted">
                  Bridge v{bridgeVersion}
                </span>
              )}
            </div>

            <h1 className="text-xl font-bold ink-primary tracking-tight">
              Lịch thi đấu & Phân bổ Đội hình A / B
            </h1>
            <p className="text-xs ink-secondary max-w-2xl leading-relaxed">
              Phân tích mật độ thi đấu, độ khó đối thủ và tự động chia đội hình{" "}
              <span className="font-semibold ink-primary">Đội A</span> /{" "}
              <span className="font-semibold ink-primary">Hybrid</span> /{" "}
              <span className="font-semibold ink-primary">Đội B</span> nhằm
              chống quá tải & giảm chấn thương trụ cột.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowSimDrawer((v) => !v)}
              className="btn-primary inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl text-xs whitespace-nowrap cursor-pointer"
            >
              <CalendarPlus className="w-3.5 h-3.5" />
              Thêm trận mô phỏng lịch
            </button>

            {simulatedFixtures.length > 0 && (
              <button
                type="button"
                onClick={handleClearSimulated}
                className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-xl text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
                  dark
                    ? "bg-rose-500/16 text-rose-300 hover:bg-rose-500/24"
                    : "bg-rose-500/12 text-rose-700 hover:bg-rose-500/20"
                }`}
              >
                <Trash2 className="w-3.5 h-3.5" />
                Xoá mô phỏng ({simulatedFixtures.length})
              </button>
            )}

            <button
              type="button"
              onClick={() => void handleLoadFixtures(true)}
              disabled={!connected || loading}
              className="btn-tonal inline-flex items-center gap-1.5 h-9 px-3 rounded-xl text-xs whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              {loading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              Đồng bộ lịch
            </button>
          </div>
        </div>

        {/* Bridge v5.3 / Fallback Notice Banner */}
        {(isFallbackMode || !connected || fetchError) && (
          <div
            className={`mt-4 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3 ${
              !connected
                ? dark
                  ? "bg-amber-500/14 text-amber-200"
                  : "bg-amber-500/12 text-amber-900"
                : "surface-well ink-secondary"
            }`}
          >
            <div className="flex items-start gap-2.5 min-w-0 flex-1">
              {!connected ? (
                <WifiOff className="w-4 h-4 shrink-0 mt-0.5 text-amber-500" />
              ) : (
                <Info className="w-4 h-4 shrink-0 mt-0.5 text-accent" />
              )}
              <div className="text-xs leading-relaxed">
                {!connected ? (
                  <span>
                    Chưa kết nối FM27 Bridge. Bạn vẫn có thể thêm lịch mô phỏng
                    để thử nghiệm bộ máy xoay tua.
                  </span>
                ) : (
                  <span>
                    <strong className="ink-primary">
                      Chế độ tương thích Bridge{" "}
                      {bridgeVersion ? `v${bridgeVersion}` : "v5.3"}:
                    </strong>{" "}
                    Bridge v6.0 sẽ tự động tải lịch thi đấu trực tiếp từ FM27.
                    Hiện hệ thống đã chia sẵn khung{" "}
                    <strong className="ink-primary">Đội A / Đội B</strong> từ
                    đội hình thật của bạn — bấm{" "}
                    <strong className="text-accent">
                      “Nạp chuỗi 5 trận dày đặc”
                    </strong>{" "}
                    để kiểm thử cảnh báo quá tải ngay!
                    {fetchError ? ` (${fetchError})` : ""}
                  </span>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={handleAddSimulatedPack}
              className="btn-tonal inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold shrink-0 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5 text-accent" />
              Nạp chuỗi 5 trận dày đặc
            </button>
          </div>
        )}

        {/* Inline Simulated Fixture Builder Drawer */}
        {showSimDrawer && (
          <div className="mt-4 surface-well rounded-xl p-4 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CalendarPlus className="w-4 h-4 text-accent" />
                <span className="text-xs font-bold ink-primary">
                  Thêm trận mô phỏng lịch thi đấu
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowSimDrawer(false)}
                className="btn-ghost p-1 rounded-lg cursor-pointer"
                aria-label="Đóng khung mô phỏng"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Quick Presets */}
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] ink-muted font-medium">
                Mẫu nhanh:
              </span>
              {SIMULATED_FIXTURE_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => setSimDraft({ ...preset.draft })}
                  className="btn-tonal inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-[11px] whitespace-nowrap cursor-pointer"
                >
                  {preset.draft.competition && (
                    <GameAvatar
                      kind="competition"
                      name={preset.draft.competition}
                      size="xs"
                      dark={dark}
                    />
                  )}
                  <span>{preset.label}</span>
                </button>
              ))}
              <button
                type="button"
                onClick={handleAddSimulatedPack}
                className="inline-flex items-center h-8 px-2.5 rounded-lg text-[11px] font-semibold bg-accent-soft text-accent whitespace-nowrap cursor-pointer"
              >
                + Nạp trọn gói 5 trận dày đặc
              </button>
            </div>

            {/* Form Fields */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 items-end">
              <div className="lg:col-span-2 space-y-1">
                <label className="text-[11px] ink-muted block">
                  Tên đối thủ
                </label>
                <input
                  type="text"
                  value={simDraft.opponentName}
                  onChange={(e) =>
                    setSimDraft((d) => ({ ...d, opponentName: e.target.value }))
                  }
                  placeholder="VD: Real Madrid, Arsenal..."
                  className="w-full h-9 px-3 rounded-lg text-xs surface-card ink-primary outline-none"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] ink-muted block">Giải đấu</label>
                <input
                  type="text"
                  value={simDraft.competition}
                  onChange={(e) =>
                    setSimDraft((d) => ({ ...d, competition: e.target.value }))
                  }
                  placeholder="Premier League, UCL..."
                  className="w-full h-9 px-3 rounded-lg text-xs surface-card ink-primary outline-none"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] ink-muted block">Vòng đấu</label>
                <input
                  type="text"
                  value={simDraft.stage ?? ""}
                  onChange={(e) =>
                    setSimDraft((d) => ({ ...d, stage: e.target.value }))
                  }
                  placeholder="Vòng 30, Quarter Final..."
                  className="w-full h-9 px-3 rounded-lg text-xs surface-card ink-primary outline-none"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] ink-muted block">
                  Uy tín đối thủ ({simDraft.opponentRep})
                </label>
                <div className="h-9 px-2.5 rounded-lg surface-card flex items-center">
                  <input
                    type="range"
                    min={2500}
                    max={9600}
                    step={100}
                    value={simDraft.opponentRep}
                    onChange={(e) =>
                      setSimDraft((d) => ({
                        ...d,
                        opponentRep: Number(e.target.value),
                      }))
                    }
                    className="w-full accent-emerald-500"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] ink-muted block">
                  Cách trận trước (ngày)
                </label>
                <input
                  type="number"
                  min={1}
                  max={14}
                  value={simDraft.daysAfterLast}
                  onChange={(e) =>
                    setSimDraft((d) => ({
                      ...d,
                      daysAfterLast: Number(e.target.value) || 3,
                    }))
                  }
                  className="w-full h-9 px-3 rounded-lg text-xs surface-card ink-primary tabular-nums outline-none"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSimDraft((d) => ({ ...d, isHome: true }))}
                  className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-medium whitespace-nowrap cursor-pointer ${
                    simDraft.isHome
                      ? dark
                        ? "bg-emerald-500/22 text-emerald-300"
                        : "bg-emerald-500/18 text-emerald-800"
                      : "surface-card ink-muted"
                  }`}
                >
                  <Home className="w-3.5 h-3.5" />
                  Sân nhà
                </button>
                <button
                  type="button"
                  onClick={() => setSimDraft((d) => ({ ...d, isHome: false }))}
                  className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-medium whitespace-nowrap cursor-pointer ${
                    !simDraft.isHome
                      ? dark
                        ? "bg-sky-500/22 text-sky-300"
                        : "bg-sky-500/18 text-sky-800"
                      : "surface-card ink-muted"
                  }`}
                >
                  <Plane className="w-3.5 h-3.5" />
                  Sân khách (+0.5 độ khó)
                </button>
              </div>

              <button
                type="button"
                onClick={handleAddSimulatedMatch}
                className="btn-primary inline-flex items-center gap-1.5 h-8 px-4 rounded-lg text-xs whitespace-nowrap cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Thêm vào lịch
              </button>
            </div>
          </div>
        )}
      </div>

      {/* ==================== TOP CONGESTION SUMMARY BAR ==================== */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        {/* Card 1: Upcoming Matches */}
        <div className="surface-card h-full rounded-2xl p-4 flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium ink-secondary">
              Số trận sắp tới
            </span>
            <Calendar className="w-4 h-4 text-accent" />
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-bold ink-primary tabular-nums">
              {rotationPlan.matches.length}
            </span>
            <span className="text-[11px] ink-muted">
              {simulatedFixtures.length > 0
                ? `(${simulatedFixtures.length} mô phỏng)`
                : "trận đã lên kế hoạch"}
            </span>
          </div>
        </div>

        {/* Card 2: Densest Congestion Window */}
        <div className="surface-card h-full rounded-2xl p-4 flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium ink-secondary">
              Mật độ dày nhất
            </span>
            <Flame
              className={`w-4 h-4 ${
                peakCongestion?.severity === "critical"
                  ? "text-rose-500"
                  : peakCongestion
                  ? "text-amber-500"
                  : "text-emerald-500"
              }`}
            />
          </div>
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              {peakCongestion ? (
                <>
                  <span
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold tabular-nums ${
                      peakCongestion.severity === "critical"
                        ? dark
                          ? "bg-rose-500/22 text-rose-300"
                          : "bg-rose-500/15 text-rose-700"
                        : dark
                        ? "bg-amber-500/22 text-amber-300"
                        : "bg-amber-500/15 text-amber-700"
                    }`}
                  >
                    {peakCongestion.label}
                  </span>
                  <span className="text-[11px] ink-muted tabular-nums">
                    {rotationPlan.schedule.shortRestCount} trận nghỉ ≤3 ngày
                  </span>
                </>
              ) : (
                <span
                  className={`inline-flex items-center px-2.5 py-1 rounded-lg text-xs font-semibold ${
                    dark
                      ? "bg-emerald-500/18 text-emerald-300"
                      : "bg-emerald-500/14 text-emerald-700"
                  }`}
                >
                  {rotationPlan.matches.length > 0 ? "Lịch thoáng" : "Chưa có lịch"}
                </span>
              )}
            </div>
            {peakCongestionCompetitions.length > 0 && (
              <div className="flex flex-wrap items-center gap-1 min-w-0">
                {peakCongestionCompetitions.slice(0, 2).map((comp) => (
                  <span
                    key={comp}
                    className="inline-flex items-center gap-1 pl-1 pr-2 py-0.5 rounded-full surface-well text-[10px] font-medium ink-secondary max-w-full"
                  >
                    <GameAvatar
                      kind="competition"
                      name={comp}
                      size="xs"
                      dark={dark}
                    />
                    <span className="truncate">{comp}</span>
                  </span>
                ))}
                {peakCongestionCompetitions.length > 2 && (
                  <span className="px-1.5 py-0.5 rounded-full surface-well text-[10px] font-semibold ink-muted tabular-nums">
                    +{peakCongestionCompetitions.length - 2}
                  </span>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Card 3: Average Difficulty */}
        <div className="surface-card h-full rounded-2xl p-4 flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium ink-secondary">
              Độ khó TB
            </span>
            <Trophy className="w-4 h-4 text-amber-500" />
          </div>
          <div className="flex items-center gap-2.5">
            <span className="text-2xl font-bold ink-primary tabular-nums">
              {rotationPlan.schedule.avgDifficulty > 0
                ? rotationPlan.schedule.avgDifficulty.toFixed(1)
                : "—"}
            </span>
            {rotationPlan.schedule.avgDifficulty > 0 && (
              <DifficultyDots
                rating={Math.round(rotationPlan.schedule.avgDifficulty)}
                dark={dark}
                size="sm"
              />
            )}
          </div>
        </div>

        {/* Card 4: Overload Risk Players */}
        <button
          type="button"
          onClick={() =>
            overloadSectionRef.current?.scrollIntoView({
              behavior: "smooth",
              block: "nearest",
            })
          }
          className="surface-card-interactive h-full rounded-2xl p-4 flex flex-col justify-between gap-2 text-left cursor-pointer"
        >
          <div className="flex items-center justify-between w-full">
            <span className="text-[11px] font-medium ink-secondary">
              Cầu thủ nguy cơ quá tải
            </span>
            <HeartPulse
              className={`w-4 h-4 ${
                rotationPlan.overloadAlerts.length > 0
                  ? "text-rose-500"
                  : "text-emerald-500"
              }`}
            />
          </div>
          <div className="flex items-baseline gap-2">
            <span
              className={`text-2xl font-bold tabular-nums ${
                rotationPlan.overloadAlerts.length > 0
                  ? dark
                    ? "text-rose-300"
                    : "text-rose-600"
                  : "ink-primary"
              }`}
            >
              {rotationPlan.overloadAlerts.length}
            </span>
            <span className="text-[11px] ink-muted">
              {rotationPlan.overloadAlerts.length > 0
                ? "cần được nghỉ xoay tua"
                : "thể lực toàn đội ổn định"}
            </span>
          </div>
        </button>
      </div>

      {/* ==================== FIXTURE CONGESTION & DIFFICULTY WAVE CHART ==================== */}
      <FixtureCongestionChart
        matches={rotationPlan.matches}
        dark={dark}
        selectedMatchId={selectedMatch?.fixture.id ?? null}
        onSelectMatch={(fixtureId) => setSelectedMatchId(fixtureId)}
        onLoadSimulatedPack={handleAddSimulatedPack}
      />

      {/* ==================== FORCED MATCH RESULTS (NATIVE FM27 EDIT) ==================== */}
      <ForcedResultsPanel
        dark={dark}
        connected={connected}
        clubName={clubName}
        fixtures={rotationPlan.matches.map((m) => m.fixture)}
      />

      {/* ==================== VISUAL FIXTURE TIMELINE STRIP ==================== */}
      <div className="surface-card rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold ink-primary flex items-center gap-2">
              <Clock className="w-4 h-4 text-accent" />
              Dòng thời gian lịch thi đấu & Chỉ định Xoay tua
            </h2>
            <p className="text-[11px] ink-muted mt-0.5">
              Bấm chọn <strong className="ink-secondary">Đội A / Hybrid / Đội B</strong> trên từng trận để tuỳ chỉnh kế hoạch và xem ngay dự báo thể lực.
            </p>
          </div>

          <div className="flex items-center gap-2">
            {overrideCount > 0 && (
              <button
                type="button"
                onClick={handleResetAllOverrides}
                className="btn-ghost inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Đặt lại tự động ({overrideCount})
              </button>
            )}

            <div className="surface-well p-1 rounded-xl inline-flex items-center gap-1">
              <button
                type="button"
                onClick={() => setTimelineLayout("strip")}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-medium cursor-pointer transition-colors ${
                  timelineLayout === "strip"
                    ? "surface-card ink-primary"
                    : "ink-muted hover:ink-primary"
                }`}
              >
                Dải ngang
              </button>
              <button
                type="button"
                onClick={() => setTimelineLayout("grid")}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-medium cursor-pointer transition-colors ${
                  timelineLayout === "grid"
                    ? "surface-card ink-primary"
                    : "ink-muted hover:ink-primary"
                }`}
              >
                Dạng lưới
              </button>
            </div>
          </div>
        </div>

        {rotationPlan.matches.length === 0 ? (
          <div className="surface-well rounded-2xl p-8 text-center space-y-3">
            <div className="w-11 h-11 rounded-2xl surface-elevated mx-auto flex items-center justify-center">
              <CalendarClock className="w-5 h-5 text-accent" />
            </div>
            <div className="space-y-1">
              <div className="text-sm font-semibold ink-primary">
                Chưa có trận đấu sắp tới nào được nạp
              </div>
              <p className="text-xs ink-muted max-w-md mx-auto">
                Sơ đồ <strong className="ink-secondary">Đội A vs Đội B</strong>{" "}
                bên dưới đã sẵn sàng dựa trên đội hình hiện tại. Bạn có thể nạp
                lịch mô phỏng để kiểm thử kế hoạch xoay tua mật độ cao ngay lập
                tức.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={handleAddSimulatedPack}
                className="btn-primary inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Nạp chuỗi 5 trận dày đặc mẫu
              </button>
              <button
                type="button"
                onClick={() => setShowSimDrawer(true)}
                className="btn-tonal inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs cursor-pointer"
              >
                <CalendarPlus className="w-3.5 h-3.5" />
                Tự tạo 1 trận mô phỏng
              </button>
            </div>
          </div>
        ) : (
          <>
            <div
              className={
                timelineLayout === "strip"
                  ? "flex items-stretch gap-3.5 overflow-x-auto pb-2"
                  : "grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5"
              }
            >
              {rotationPlan.matches.map((match, idx) => {
                const fx = match.fixture;
                const isSelected = selectedMatch?.fixture.id === fx.id;
                const restPill = getRestPillInfo(fx.daysRestFromPrev, idx, dark);
                const canScout =
                  Boolean(onScoutOpponent) &&
                  Boolean(fx.opponentRefKey || fx.opponentName);

                return (
                  <div
                    key={fx.id}
                    onClick={() => setSelectedMatchId(fx.id)}
                    className={`rounded-2xl p-4 flex flex-col justify-between gap-3 cursor-pointer transition-all ${
                      timelineLayout === "strip"
                        ? "w-[304px] shrink-0"
                        : "w-full"
                    } ${
                      isSelected
                        ? "surface-elevated"
                        : "surface-well hover:surface-elevated"
                    }`}
                    style={
                      isSelected
                        ? {
                            boxShadow:
                              "inset 0 0 0 2px rgba(var(--accent-rgb), 0.55)",
                          }
                        : undefined
                    }
                  >
                    {/* Top Row: Date + Rest Pill + Remove Simulated */}
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            className="text-xs font-bold ink-primary tabular-nums"
                            title={formatFixtureDateFull(fx.date)}
                          >
                            {formatFixtureDateShort(fx.date)}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold tabular-nums ${restPill.cls}`}
                          >
                            {restPill.label}
                          </span>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                              fx.isHome
                                ? dark
                                  ? "bg-emerald-500/18 text-emerald-300"
                                  : "bg-emerald-500/14 text-emerald-700"
                                : dark
                                ? "bg-sky-500/18 text-sky-300"
                                : "bg-sky-500/14 text-sky-700"
                            }`}
                          >
                            {fx.isHome ? (
                              <Home className="w-2.5 h-2.5" />
                            ) : (
                              <Plane className="w-2.5 h-2.5" />
                            )}
                            {fx.isHome ? "Nhà" : "Khách"}
                          </span>

                          {fx.isSimulated && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleRemoveSimulated(fx.id);
                              }}
                              className="btn-ghost p-1 rounded-md cursor-pointer"
                              title="Xoá trận mô phỏng này"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Opponent Row */}
                      <div className="flex items-center justify-between gap-2 min-w-0">
                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                          {renderClubAvatar(
                            fx.opponentUid || 0,
                            fx.opponentName || "Đối thủ",
                            fx.opponentRefKey
                          )}
                          <div className="min-w-0 flex-1">
                            {fx.opponentRefKey ? (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onOpenEntity(
                                    fx.opponentRefKey!,
                                    fx.opponentName,
                                    "club"
                                  );
                                }}
                                className="text-sm font-bold ink-primary hover:text-accent truncate block max-w-full text-left cursor-pointer"
                              >
                                {fx.opponentName || "Đối thủ"}
                              </button>
                            ) : (
                              <div className="text-sm font-bold ink-primary truncate">
                                {fx.opponentName || "Đối thủ"}
                              </div>
                            )}
                            <div className="flex items-center gap-1.5 min-w-0 mt-0.5">
                              {fx.competition && (
                                <GameAvatar
                                  kind="competition"
                                  name={fx.competition}
                                  size="xs"
                                  dark={dark}
                                />
                              )}
                              <span className="text-[11px] ink-secondary truncate min-w-0">
                                {fx.competition}
                                {fx.stage ? ` • ${fx.stage}` : ""}
                              </span>
                            </div>
                          </div>
                        </div>

                        {fx.opponentRep > 0 && (
                          <span
                            className="text-[10px] font-mono-code px-1.5 py-0.5 rounded-md surface-card ink-muted shrink-0 tabular-nums"
                            title="Uy tín câu lạc bộ đối thủ"
                          >
                            Rep {fx.opponentRep}
                          </span>
                        )}
                      </div>

                      {/* Difficulty + Congestion Badges */}
                      <div className="flex items-center justify-between gap-2 pt-0.5">
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] ink-muted">Độ khó:</span>
                          <DifficultyDots
                            rating={fx.computedDifficulty}
                            dark={dark}
                            size="sm"
                          />
                        </div>

                        <div className="flex items-center gap-1">
                          {fx.inCongestionWindow && fx.congestionLabel && (
                            <span
                              className={`px-1.5 py-0.5 rounded-md text-[10px] font-semibold tabular-nums ${
                                dark
                                  ? "bg-rose-500/18 text-rose-300"
                                  : "bg-rose-500/14 text-rose-700"
                              }`}
                            >
                              {fx.congestionLabel}
                            </span>
                          )}
                          {fx.isSimulated && (
                            <span className="px-1.5 py-0.5 rounded-md text-[10px] font-medium surface-card ink-muted">
                              Mô phỏng
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Interactive Squad Tier Switcher */}
                    <div className="space-y-2 pt-1">
                      <div className="grid grid-cols-3 gap-1 surface-card p-1 rounded-xl">
                        {(
                          ["A-Team", "Hybrid", "B-Team"] as RotationSquadTier[]
                        ).map((tierOpt) => {
                          const isCurrent = match.activeTier === tierOpt;
                          const shortLabel =
                            tierOpt === "A-Team"
                              ? "Đội A"
                              : tierOpt === "Hybrid"
                              ? "Hybrid"
                              : "Đội B";
                          return (
                            <button
                              key={tierOpt}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleOverrideTier(
                                  fx.id,
                                  tierOpt,
                                  match.recommendedTier
                                );
                              }}
                              className={`py-1.5 px-1.5 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${getTierBadgeClass(
                                tierOpt,
                                isCurrent,
                                dark
                              )}`}
                            >
                              {shortLabel}
                            </button>
                          );
                        })}
                      </div>

                      <p className="text-[11px] ink-secondary leading-snug line-clamp-2 min-h-[30px]">
                        {match.reason}
                      </p>

                      {/* Footer: Projected XI summary + Soi đối thủ */}
                      <div className="flex items-center justify-between gap-2 pt-1">
                        <div className="flex items-center gap-2 text-[10px] tabular-nums">
                          <span className="ink-muted">
                            CA TB:{" "}
                            <strong className="ink-primary">
                              {match.avgStarterCa || "—"}
                            </strong>
                          </span>
                          <span className="ink-muted">
                            TL:{" "}
                            <strong
                              className={getConditionTextClass(
                                match.avgPreCondition,
                                dark
                              )}
                            >
                              {match.avgPreCondition}%
                            </strong>
                          </span>
                          {match.atRiskCount > 0 && (
                            <span
                              className={`inline-flex items-center gap-0.5 font-semibold ${
                                dark ? "text-rose-300" : "text-rose-600"
                              }`}
                              title={`${match.atRiskCount} cầu thủ có nguy cơ mệt/quá tải`}
                            >
                              <AlertTriangle className="w-3 h-3" />
                              {match.atRiskCount}
                            </span>
                          )}
                        </div>

                        {canScout && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onScoutOpponent?.(
                                fx.opponentRefKey || "",
                                fx.opponentName
                              );
                            }}
                            className="btn-tonal inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer shrink-0"
                            title={`Mở Soi đối thủ cho ${fx.opponentName}`}
                          >
                            <Radar className="w-3 h-3 text-accent" />
                            Soi đối thủ
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Pre-Match Live Odds, Weather & Pitch Briefing */}
            {connected && (
              <FixtureConditionsCard
                dark={dark}
                connected={connected}
                compact
                onFetchConditions={handleFetchFixtureConditions}
              />
            )}

            {/* Selected Match Projected XI Strip */}
            {selectedMatch && selectedMatch.starters.length > 0 && (
              <div className="surface-well rounded-xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <Zap className="w-4 h-4 text-accent shrink-0" />
                    <ClubCrest
                      uid={extractUidFromRefKey(
                        selectedMatch.fixture.opponentRefKey,
                        selectedMatch.fixture.opponentUid
                      )}
                      refKey={selectedMatch.fixture.opponentRefKey}
                      name={selectedMatch.fixture.opponentName || "Đối thủ"}
                      size="xs"
                      dark={dark}
                    />
                    <span className="text-xs font-bold ink-primary">
                      Dự kiến đá chính vs {selectedMatch.fixture.opponentName} (
                      {formatFixtureDateShort(selectedMatch.fixture.date)})
                    </span>
                    {selectedMatch.fixture.competition && (
                      <span className="inline-flex items-center gap-1 pl-1 pr-2 py-0.5 rounded-full text-[10px] font-medium surface-card ink-secondary max-w-full">
                        <GameAvatar
                          kind="competition"
                          name={selectedMatch.fixture.competition}
                          size="xs"
                          dark={dark}
                        />
                        <span className="truncate max-w-[160px]">
                          {selectedMatch.fixture.competition}
                        </span>
                      </span>
                    )}
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${getTierBadgeClass(
                        selectedMatch.activeTier,
                        true,
                        dark
                      )}`}
                    >
                      {selectedMatch.tierLabel}
                    </span>
                  </div>

                  {selectedMatch.restedKeyPlayers.length > 0 && (
                    <span className="text-[11px] ink-secondary">
                      Cho nghỉ giữ chân:{" "}
                      <strong className="ink-primary">
                        {selectedMatch.restedKeyPlayers.slice(0, 4).join(", ")}
                        {selectedMatch.restedKeyPlayers.length > 4
                          ? ` +${selectedMatch.restedKeyPlayers.length - 4}`
                          : ""}
                      </strong>
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-2">
                  {selectedMatch.starters.map((st) => {
                    const starterUid = extractUidFromRefKey(
                      st.refKey,
                      readinessUidMap.get(st.refKey)
                    );
                    return (
                      <button
                        key={st.refKey}
                        type="button"
                        onClick={() => onOpenEntity(st.refKey, st.name, "person")}
                        className="surface-card-interactive rounded-xl p-2.5 text-left space-y-1.5 cursor-pointer min-w-0"
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span
                            className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${getLineBadgeClass(
                              st.line,
                              dark
                            )}`}
                          >
                            {st.line}
                          </span>
                          <span className="text-[10px] font-mono-code ink-muted tabular-nums">
                            CA {st.ca}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 min-w-0">
                          <GameAvatar
                            uid={starterUid}
                            refKey={st.refKey}
                            name={st.name}
                            kind="person"
                            size="xs"
                            dark={dark}
                          />
                          <span className="text-xs font-semibold ink-primary truncate min-w-0">
                            {st.name}
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-[10px] tabular-nums">
                          <span
                            className={getConditionTextClass(
                              st.projectedPreCondition,
                              dark
                            )}
                          >
                            {st.projectedPreCondition}% →{" "}
                            {st.projectedPostCondition}%
                          </span>
                          {st.riskFlag && (
                            <AlertTriangle className="w-3 h-3 text-rose-500 shrink-0" />
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* ==================== OVERLOAD & INJURY RISK ALERTS ==================== */}
      {rotationPlan.overloadAlerts.length > 0 && (
        <div
          ref={overloadSectionRef}
          className="surface-card rounded-2xl p-5 space-y-3.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-rose-500" />
              <h2 className="text-sm font-bold ink-primary">
                Cảnh báo Quá tải & Nguy cơ Chấn thương ({rotationPlan.overloadAlerts.length})
              </h2>
            </div>
            <span className="text-[11px] ink-muted">
              Mô phỏng qua tối đa 8 trận kế tiếp — nên cho nghỉ ở các trận Độ khó ≤ 2
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
            {rotationPlan.overloadAlerts.slice(0, 6).map((alert) => (
              <button
                key={alert.player.refKey}
                type="button"
                onClick={() =>
                  onOpenEntity(alert.player.refKey, alert.player.name, "person")
                }
                className={`rounded-xl p-3 text-left flex items-start gap-3 cursor-pointer transition-colors ${
                  alert.severity === "critical"
                    ? dark
                      ? "bg-rose-500/14 hover:bg-rose-500/20"
                      : "bg-rose-500/10 hover:bg-rose-500/15"
                    : dark
                    ? "bg-amber-500/14 hover:bg-amber-500/20"
                    : "bg-amber-500/10 hover:bg-amber-500/15"
                }`}
              >
                {renderPersonAvatar(
                  alert.player.uid,
                  alert.player.name,
                  alert.player.refKey
                )}
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold ink-primary truncate">
                      {alert.player.name}
                    </span>
                    <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded surface-card ink-secondary shrink-0">
                      {alert.tier === "A-Team" ? "Đội A" : "Đội B"}
                    </span>
                  </div>
                  <div className="text-[11px] ink-secondary leading-snug">
                    {alert.reason}
                  </div>
                  <div className="flex items-center gap-2 text-[10px] tabular-nums">
                    <span
                      className={`font-semibold ${getConditionTextClass(
                        alert.conditionPct,
                        dark
                      )}`}
                    >
                      Hiện tại: {alert.conditionPct}%
                    </span>
                    <span className="ink-muted">•</span>
                    <span
                      className={`font-semibold ${getConditionTextClass(
                        alert.projectedMinCondition,
                        dark
                      )}`}
                    >
                      Đáy dự báo: {alert.projectedMinCondition}%
                    </span>
                    {alert.injuryProneness >= 15 && (
                      <>
                        <span className="ink-muted">•</span>
                        <span
                          className={
                            dark
                              ? "text-rose-300 font-semibold"
                              : "text-rose-700 font-semibold"
                          }
                        >
                          Dễ chấn thương
                        </span>
                      </>
                    )}
                  </div>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* ==================== A-TEAM VS B-TEAM SPLIT BOARD ==================== */}
      <div className="space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold ink-primary flex items-center gap-2">
              <Layers className="w-4 h-4 text-accent" />
              Bảng chia Đội hình A (Mạnh nhất) vs Đội hình B (Xoay tua & U21)
            </h2>
            <p className="text-[11px] ink-muted mt-0.5">
              Tự động lọc bỏ cầu thủ chấn thương/treo giò và phân bổ đúng tuyến vị trí.
            </p>
          </div>

          <div className="surface-well p-0.5 rounded-xl inline-flex flex-wrap items-center gap-0.5">
            {FORMATION_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => setFormationId(preset.id)}
                className={`h-7 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center cursor-pointer transition-colors ${
                  formationId === preset.id
                    ? "surface-card text-accent"
                    : "ink-muted hover:ink-primary"
                }`}
              >
                {preset.id}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          <TeamSheetCard
            title="Đội hình A (Mạnh nhất)"
            subtitle="11 cầu thủ CA cao nhất theo khung chiến thuật"
            sheet={rotationPlan.aTeam}
            accentTone="emerald"
            dark={dark}
            onOpenEntity={onOpenEntity}
            renderPersonAvatar={renderPersonAvatar}
          />
          <TeamSheetCard
            title="Đội hình B (Xoay tua & Giữ chân)"
            subtitle="11 cầu thủ dự phòng + ưu tiên tài năng trẻ U21"
            sheet={rotationPlan.bTeam}
            accentTone="sky"
            dark={dark}
            onOpenEntity={onOpenEntity}
            renderPersonAvatar={renderPersonAvatar}
          />
        </div>
      </div>

      {/* ==================== UNAVAILABLE & RESERVES FOOTER ==================== */}
      <div className="surface-card rounded-2xl p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="surface-well p-0.5 rounded-xl inline-flex items-center gap-0.5">
            <button
              type="button"
              onClick={() => setBottomTab("unavailable")}
              className={`inline-flex items-center gap-1.5 h-7 px-3 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                bottomTab === "unavailable"
                  ? "surface-card ink-primary"
                  : "ink-muted hover:ink-primary"
              }`}
            >
              <Ban className="w-3.5 h-3.5 text-rose-500" />
              Chấn thương / Treo giò ({rotationPlan.unavailable.length})
            </button>
            <button
              type="button"
              onClick={() => setBottomTab("reserves")}
              className={`inline-flex items-center gap-1.5 h-7 px-3 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                bottomTab === "reserves"
                  ? "surface-card ink-primary"
                  : "ink-muted hover:ink-primary"
              }`}
            >
              <Users className="w-3.5 h-3.5 text-accent" />
              Dự bị sẵn sàng ({rotationPlan.reserves.length})
            </button>
          </div>
          <span className="text-[11px] ink-muted">
            Tổng quân số phân tích: {effectiveSquadReadiness.length} cầu thủ
          </span>
        </div>

        {bottomTab === "unavailable" ? (
          rotationPlan.unavailable.length === 0 ? (
            <div className="surface-well rounded-xl p-4 text-xs ink-secondary flex items-center gap-2">
              <Activity className="w-4 h-4 text-emerald-500" />
              Tuyệt vời! Hiện không có cầu thủ nào chấn thương hoặc bị treo giò.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
              {rotationPlan.unavailable.map((entry) => (
                <button
                  key={entry.player.refKey}
                  type="button"
                  onClick={() =>
                    onOpenEntity(
                      entry.player.refKey,
                      entry.player.name,
                      "person"
                    )
                  }
                  className="surface-well hover:surface-elevated rounded-xl p-3 flex items-center gap-3 text-left cursor-pointer transition-colors"
                >
                  {renderPersonAvatar(entry.player.uid, entry.player.name, entry.player.refKey)}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold ink-primary truncate">
                        {entry.player.name}
                      </span>
                      <span className="text-[10px] font-mono-code ink-muted tabular-nums">
                        CA {entry.player.ca}
                      </span>
                    </div>
                    <div
                      className={`text-[11px] truncate mt-0.5 ${
                        dark ? "text-rose-300" : "text-rose-700"
                      }`}
                    >
                      {entry.restReason || "Vắng mặt"}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )
        ) : rotationPlan.reserves.length === 0 ? (
          <div className="surface-well rounded-xl p-4 text-xs ink-muted">
            Toàn bộ cầu thủ khả dụng đã được xếp vào Đội A và Đội B.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
            {rotationPlan.reserves.map((entry) => (
              <button
                key={entry.player.refKey}
                type="button"
                onClick={() =>
                  onOpenEntity(entry.player.refKey, entry.player.name, "person")
                }
                className="surface-well hover:surface-elevated rounded-xl p-3 flex items-center gap-3 text-left cursor-pointer transition-colors"
              >
                {renderPersonAvatar(entry.player.uid, entry.player.name, entry.player.refKey)}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold ink-primary truncate">
                      {entry.player.name}
                    </span>
                    <span className="text-[10px] font-mono-code ink-muted tabular-nums">
                      CA {entry.player.ca} / PA {entry.player.pa}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-[10px] ink-secondary mt-0.5">
                    <span>{entry.player.position || entry.assignedLine}</span>
                    <span>•</span>
                    <span>{entry.player.age}t</span>
                    <span>•</span>
                    <span
                      className={getConditionTextClass(entry.conditionPct, dark)}
                    >
                      TL {entry.conditionPct}%
                    </span>
                  </div>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// Sub-component: TeamSheetCard (Đội hình A / Đội hình B)
// ---------------------------------------------------------------------------

function TeamSheetCard({
  title,
  subtitle,
  sheet,
  accentTone,
  dark,
  onOpenEntity,
  renderPersonAvatar,
}: {
  title: string;
  subtitle: string;
  sheet: RotationTeamSheet;
  accentTone: "emerald" | "sky";
  dark: boolean;
  onOpenEntity: (
    refKey: string,
    name: string,
    kind?: "person" | "club"
  ) => void;
  renderPersonAvatar: (
    uid: number,
    name: string,
    refKey?: string
  ) => React.ReactNode;
}) {
  const pillCls =
    accentTone === "emerald"
      ? dark
        ? "bg-emerald-500/18 text-emerald-300"
        : "bg-emerald-500/14 text-emerald-700"
      : dark
      ? "bg-sky-500/18 text-sky-300"
      : "bg-sky-500/14 text-sky-700";

  return (
    <div className="surface-card rounded-2xl p-4 space-y-3.5">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-bold ink-primary">{title}</h3>
            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${pillCls}`}>
              {sheet.players.length}/11
            </span>
          </div>
          <p className="text-[11px] ink-muted mt-0.5">{subtitle}</p>
        </div>

        <div className="flex items-center gap-2 text-[11px] tabular-nums">
          <div className="surface-well px-2.5 py-1.5 rounded-xl text-center">
            <div className="text-[9px] ink-muted">CA TB</div>
            <div className="font-bold ink-primary">
              {sheet.avgCa > 0 ? sheet.avgCa.toFixed(1) : "—"}
            </div>
          </div>
          <div className="surface-well px-2.5 py-1.5 rounded-xl text-center">
            <div className="text-[9px] ink-muted">Thể lực TB</div>
            <div
              className={`font-bold ${getConditionTextClass(
                sheet.avgConditionPct,
                dark
              )}`}
            >
              {sheet.avgConditionPct > 0 ? `${sheet.avgConditionPct}%` : "—"}
            </div>
          </div>
          <div className="surface-well px-2.5 py-1.5 rounded-xl text-center">
            <div className="text-[9px] ink-muted">Tuổi TB</div>
            <div className="font-bold ink-primary">
              {sheet.avgAge > 0 ? sheet.avgAge.toFixed(1) : "—"}
            </div>
          </div>
        </div>
      </div>

      {/* Line Breakdown Chips */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[10px]">
        <div className="flex items-center gap-1.5">
          {(["GK", "DEF", "MID", "ATT"] as RotationLine[]).map((line) => (
            <span
              key={line}
              className={`px-2 py-0.5 rounded-md font-semibold tabular-nums ${getLineBadgeClass(
                line,
                dark
              )}`}
            >
              {line}: {sheet.lineCounts[line]}
            </span>
          ))}
        </div>

        <div className="flex items-center gap-2">
          {sheet.u21Count > 0 && (
            <span
              className={`px-2 py-0.5 rounded-md font-semibold ${
                dark
                  ? "bg-violet-500/18 text-violet-300"
                  : "bg-violet-500/14 text-violet-700"
              }`}
            >
              {sheet.u21Count} tài năng U21
            </span>
          )}
          {sheet.injuryProneCount > 0 && (
            <span
              className={`px-2 py-0.5 rounded-md font-semibold ${
                dark
                  ? "bg-rose-500/18 text-rose-300"
                  : "bg-rose-500/14 text-rose-700"
              }`}
            >
              {sheet.injuryProneCount} dễ chấn thương
            </span>
          )}
        </div>
      </div>

      {/* Player Rows */}
      {sheet.players.length === 0 ? (
        <div className="surface-well rounded-xl p-6 text-center text-xs ink-muted">
          Không đủ cầu thủ khả dụng để lập đội hình này.
        </div>
      ) : (
        <div className="space-y-1">
          {sheet.players.map((entry: RotationPlayerEntry) => (
            <button
              key={entry.player.refKey}
              type="button"
              onClick={() =>
                onOpenEntity(entry.player.refKey, entry.player.name, "person")
              }
              className="w-full row-zebra row-interactive rounded-xl px-2.5 py-2 flex items-center gap-2.5 text-left cursor-pointer"
            >
              <span
                className={`w-9 text-center py-0.5 rounded-md text-[10px] font-bold shrink-0 ${getLineBadgeClass(
                  entry.assignedLine,
                  dark
                )}`}
              >
                {entry.assignedLine}
              </span>

              {renderPersonAvatar(entry.player.uid, entry.player.name, entry.player.refKey)}

              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-semibold ink-primary truncate">
                    {entry.player.name}
                  </span>
                  {entry.isU21 && (
                    <span
                      className={`px-1.5 py-0.5 rounded text-[9px] font-bold shrink-0 ${
                        dark
                          ? "bg-violet-500/20 text-violet-300"
                          : "bg-violet-500/15 text-violet-700"
                      }`}
                    >
                      U21
                    </span>
                  )}
                  {entry.isInjuryProne && (
                    <span
                      className={`px-1.5 py-0.5 rounded text-[9px] font-semibold shrink-0 ${
                        dark
                          ? "bg-rose-500/20 text-rose-300"
                          : "bg-rose-500/14 text-rose-700"
                      }`}
                      title={`Chỉ số dễ chấn thương: ${entry.player.injuryProneness}/20`}
                    >
                      Dễ chấn thương
                    </span>
                  )}
                  {entry.mustRest && !entry.isInjuryProne && (
                    <span
                      className={`px-1.5 py-0.5 rounded text-[9px] font-semibold shrink-0 ${
                        dark
                          ? "bg-amber-500/20 text-amber-300"
                          : "bg-amber-500/15 text-amber-700"
                      }`}
                      title={entry.restReason}
                    >
                      Cần nghỉ
                    </span>
                  )}
                </div>
                <div className="text-[10px] ink-muted truncate">
                  {entry.player.position || entry.assignedLine} •{" "}
                  {entry.player.age}t
                  {entry.projectedStarts > 0 && (
                    <>
                      {" "}
                      • Dự báo đáy TL:{" "}
                      <span
                        className={`font-semibold ${getConditionTextClass(
                          entry.projectedMinCondition,
                          dark
                        )}`}
                      >
                        {entry.projectedMinCondition}%
                      </span>
                    </>
                  )}
                </div>
              </div>

              {/* CA/PA + Condition Bar */}
              <div className="flex items-center gap-3 shrink-0">
                <div className="text-right tabular-nums">
                  <div className="text-xs font-bold ink-primary">
                    {entry.player.ca}
                  </div>
                  <div className="text-[9px] ink-muted">
                    PA {entry.player.pa}
                  </div>
                </div>

                <div className="w-16 space-y-1">
                  <div className="flex items-center justify-between text-[10px] tabular-nums">
                    <span className="ink-muted">TL</span>
                    <span
                      className={`font-bold ${getConditionTextClass(
                        entry.conditionPct,
                        dark
                      )}`}
                    >
                      {entry.conditionPct}%
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full surface-well overflow-hidden">
                    <div
                      className={`h-full rounded-full ${getConditionBarColor(
                        entry.conditionPct
                      )}`}
                      style={{
                        width: `${Math.max(4, Math.min(100, entry.conditionPct))}%`,
                      }}
                    />
                  </div>
                </div>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export default FixturePlannerView;
