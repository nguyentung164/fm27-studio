import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  Ban,
  Check,
  Compass,
  Cpu,
  Crosshair,
  CornerUpLeft,
  CornerUpRight,
  HeartPulse,
  Info,
  Loader2,
  MoveUpRight,
  Shield,
  Sparkles,
  Target,
  TowerControl,
  Wand2,
  Zap,
} from "lucide-react";
import { bridgeApi } from "../api";
import type { RamPersonIntelResponse } from "../types";
import { extractPersonIntelExtended } from "../utils/personIntel";
import type { TacticalPlayer } from "../utils/tacticalFit";
import {
  computeSetPieceLab,
  inferPreferredFootFromRatings,
  SET_PIECE_CATEGORY_LIST,
  type CornerSwingMode,
  type FootPreference,
  type FootSwingTag,
  type SetPieceCandidate,
  type SetPieceCategoryId,
  type SetPiecePlayerInput,
} from "../utils/setPieceCalc";

export interface SetPieceLabPanelProps {
  players: TacticalPlayer[];
  dark: boolean;
  connected: boolean;
  readOnlyMode?: boolean;
  onOpenPlayer?: (refKey: string, name: string, uid?: number) => void;
  onAutoAssignInGame?: () => Promise<void>;
}

interface RamEnrichedPlayerIntel {
  pressure?: number;
  importantMatches?: number;
  height?: number;
  preferredFoot?: FootPreference;
}

const RAM_ENRICH_CONCURRENCY = 4;
const RAM_ENRICH_MAX_CANDIDATES = 18;

function readPositiveNumber(
  obj: Record<string, unknown> | undefined | null,
  keys: string[]
): number | undefined {
  if (!obj || typeof obj !== "object") return undefined;
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === "number" && Number.isFinite(val) && val > 0) {
      return val;
    }
  }
  return undefined;
}

function parseRamIntelExtras(
  res: RamPersonIntelResponse
): RamEnrichedPlayerIntel {
  const parsed = extractPersonIntelExtended(res.extended);
  const out: RamEnrichedPlayerIntel = {};

  if (parsed.personality && parsed.personality.pressure > 0) {
    out.pressure = parsed.personality.pressure;
  }
  if (parsed.player && parsed.player.importantMatches > 0) {
    out.importantMatches = parsed.player.importantMatches;
  }

  const ext =
    res.extended && typeof res.extended === "object"
      ? (res.extended as Record<string, unknown>)
      : undefined;
  const extPlayer =
    ext?.player && typeof ext.player === "object"
      ? (ext.player as Record<string, unknown>)
      : undefined;

  const height =
    readPositiveNumber(extPlayer, ["height", "heightCm"]) ??
    readPositiveNumber(ext, ["height", "heightCm"]);
  if (height !== undefined && height >= 140 && height <= 230) {
    out.height = Math.round(height);
  }

  const leftFoot =
    readPositiveNumber(extPlayer, ["leftFoot", "left_foot"]) ??
    readPositiveNumber(ext, ["leftFoot", "left_foot"]);
  const rightFoot =
    readPositiveNumber(extPlayer, ["rightFoot", "right_foot"]) ??
    readPositiveNumber(ext, ["rightFoot", "right_foot"]);
  const inferredFoot = inferPreferredFootFromRatings(leftFoot, rightFoot);
  if (inferredFoot !== "unknown") {
    out.preferredFoot = inferredFoot;
  } else {
    const rawFoot = (extPlayer?.preferredFoot ?? ext?.preferredFoot) as
      | string
      | undefined;
    if (typeof rawFoot === "string") {
      const low = rawFoot.trim().toLowerCase();
      if (low === "left" || low === "right" || low === "either") {
        out.preferredFoot = low;
      }
    }
  }

  return out;
}

function getScoreToneClass(score: number, dark: boolean): string {
  if (score >= 80) {
    return dark
      ? "bg-emerald-500/20 text-emerald-300"
      : "bg-emerald-500/15 text-emerald-700";
  }
  if (score >= 68) {
    return dark ? "bg-sky-500/20 text-sky-300" : "bg-sky-500/15 text-sky-700";
  }
  if (score >= 55) {
    return dark
      ? "bg-amber-500/20 text-amber-300"
      : "bg-amber-500/15 text-amber-800";
  }
  return dark ? "bg-rose-500/20 text-rose-300" : "bg-rose-500/14 text-rose-700";
}

function getScoreBarColorClass(score: number): string {
  if (score >= 80) return "bg-emerald-500";
  if (score >= 68) return "bg-sky-500";
  if (score >= 55) return "bg-amber-500";
  return "bg-rose-500";
}

function getAttrPillToneClass(
  label: string,
  value: number,
  dark: boolean
): string {
  if (label.includes("cm")) {
    if (value >= 190) {
      return dark
        ? "bg-emerald-500/20 text-emerald-300"
        : "bg-emerald-500/14 text-emerald-700";
    }
    if (value >= 184) {
      return dark
        ? "bg-sky-500/18 text-sky-300"
        : "bg-sky-500/14 text-sky-700";
    }
    return "surface-well ink-secondary";
  }
  if (value >= 16) {
    return dark
      ? "bg-emerald-500/20 text-emerald-300"
      : "bg-emerald-500/14 text-emerald-700";
  }
  if (value >= 13) {
    return dark ? "bg-sky-500/18 text-sky-300" : "bg-sky-500/14 text-sky-700";
  }
  if (value >= 10) {
    return "surface-well ink-secondary";
  }
  return dark
    ? "bg-amber-500/16 text-amber-300"
    : "bg-amber-500/14 text-amber-800";
}

function getRankBadgeClass(index: number, dark: boolean): string {
  if (index === 0) {
    return dark
      ? "bg-amber-400/22 text-amber-200"
      : "bg-amber-500/20 text-amber-800";
  }
  if (index === 1) {
    return dark
      ? "bg-slate-300/20 text-slate-200"
      : "bg-slate-500/16 text-slate-700";
  }
  if (index === 2) {
    return dark
      ? "bg-orange-400/20 text-orange-300"
      : "bg-orange-500/16 text-orange-800";
  }
  return "surface-well ink-muted";
}

function getFootSwingBadgeClass(tag: FootSwingTag, dark: boolean): string {
  if (tag === "Hai chân") {
    return dark
      ? "bg-violet-500/22 text-violet-300"
      : "bg-violet-500/14 text-violet-700";
  }
  if (tag === "Xoáy vào (In-swinger)") {
    return dark
      ? "bg-emerald-500/20 text-emerald-300"
      : "bg-emerald-500/14 text-emerald-700";
  }
  return dark ? "bg-sky-500/20 text-sky-300" : "bg-sky-500/14 text-sky-700";
}

function getCategoryIcon(categoryId: SetPieceCategoryId): React.ReactNode {
  switch (categoryId) {
    case "penalties":
      return <Target className="w-3.5 h-3.5 shrink-0" />;
    case "corners_left":
      return <CornerUpLeft className="w-3.5 h-3.5 shrink-0" />;
    case "corners_right":
      return <CornerUpRight className="w-3.5 h-3.5 shrink-0" />;
    case "free_kicks_direct":
      return <Crosshair className="w-3.5 h-3.5 shrink-0" />;
    case "free_kicks_indirect":
      return <Compass className="w-3.5 h-3.5 shrink-0" />;
    case "long_throws":
      return <MoveUpRight className="w-3.5 h-3.5 shrink-0" />;
    case "aerial_threats":
      return <TowerControl className="w-3.5 h-3.5 shrink-0" />;
    case "stay_back":
      return <Shield className="w-3.5 h-3.5 shrink-0" />;
  }
}

interface SummaryCardDef {
  id: SetPieceCategoryId;
  title: string;
  accentLabel: string;
  icon: React.ReactNode;
}

const SUMMARY_STRIP_CARDS: readonly SummaryCardDef[] = [
  {
    id: "penalties",
    title: "Penalty",
    accentLabel: "Phạt đền #1",
    icon: <Target className="w-3.5 h-3.5 text-accent" />,
  },
  {
    id: "corners_left",
    title: "Phạt góc Trái",
    accentLabel: "Góc Trái #1",
    icon: <CornerUpLeft className="w-3.5 h-3.5 text-accent" />,
  },
  {
    id: "corners_right",
    title: "Phạt góc Phải",
    accentLabel: "Góc Phải #1",
    icon: <CornerUpRight className="w-3.5 h-3.5 text-accent" />,
  },
  {
    id: "free_kicks_direct",
    title: "Đá phạt Trực tiếp",
    accentLabel: "Sút phạt #1",
    icon: <Crosshair className="w-3.5 h-3.5 text-accent" />,
  },
  {
    id: "aerial_threats",
    title: "Mục tiêu Không chiến",
    accentLabel: "Cọc gần #1",
    icon: <TowerControl className="w-3.5 h-3.5 text-accent" />,
  },
  {
    id: "stay_back",
    title: "Chốt chặn Chống phản công",
    accentLabel: "Bọc lót #1",
    icon: <Shield className="w-3.5 h-3.5 text-accent" />,
  },
];

export const SetPieceLabPanel: React.FC<SetPieceLabPanelProps> = ({
  players,
  dark,
  connected,
  readOnlyMode = false,
  onOpenPlayer,
  onAutoAssignInGame,
}) => {
  const [swingMode, setSwingMode] = useState<CornerSwingMode>("inswing");
  const [reserveAerialGiants, setReserveAerialGiants] = useState<boolean>(true);
  const [activeCategory, setActiveCategory] =
    useState<SetPieceCategoryId>("penalties");

  const [ramIntelMap, setRamIntelMap] = useState<
    Record<string, RamEnrichedPlayerIntel>
  >({});
  const [ramLoading, setRamLoading] = useState(false);
  const [ramProgress, setRamProgress] = useState<{
    done: number;
    total: number;
  } | null>(null);
  const [ramStatus, setRamStatus] = useState<{
    tone: "ok" | "err";
    text: string;
  } | null>(null);

  const [autoAssignBusy, setAutoAssignBusy] = useState(false);
  const [autoAssignStatus, setAutoAssignStatus] = useState<{
    tone: "ok" | "warn" | "err";
    text: string;
  } | null>(null);

  const mountedRef = useRef(true);
  const ramFetchSeqRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      ramFetchSeqRef.current += 1;
    };
  }, []);

  const playerMetaByKey = useMemo(() => {
    const map = new Map<string, TacticalPlayer>();
    for (const p of players) {
      map.set(p.refKey, p);
    }
    return map;
  }, [players]);

  const setPieceInputs = useMemo<SetPiecePlayerInput[]>(() => {
    return players.map((p) => {
      const extra = ramIntelMap[p.refKey];
      const runtimeAny = p as TacticalPlayer & {
        height?: number;
        preferredFoot?: FootPreference;
        pressure?: number;
        importantMatches?: number;
      };
      return {
        refKey: p.refKey,
        uid: p.uid,
        name: p.name,
        position: p.position,
        age: p.age,
        ca: p.ca,
        isGoalkeeper: p.isGoalkeeper,
        height: extra?.height ?? runtimeAny.height,
        preferredFoot: extra?.preferredFoot ?? runtimeAny.preferredFoot,
        pressure: extra?.pressure ?? runtimeAny.pressure,
        importantMatches:
          extra?.importantMatches ?? runtimeAny.importantMatches,
        attrs: p.attrs as Partial<Record<string, number>>,
      };
    });
  }, [players, ramIntelMap]);

  const report = useMemo(
    () =>
      computeSetPieceLab(setPieceInputs, {
        swingMode,
        reserveAerialGiants,
      }),
    [setPieceInputs, swingMode, reserveAerialGiants]
  );

  const activeCategoryMeta = useMemo(
    () =>
      SET_PIECE_CATEGORY_LIST.find((c) => c.id === activeCategory) ??
      SET_PIECE_CATEGORY_LIST[0],
    [activeCategory]
  );

  const activeCandidates: SetPieceCandidate[] =
    report.categories[activeCategory] ?? [];

  const enrichedCount = useMemo(
    () =>
      players.filter((p) => {
        const intel = ramIntelMap[p.refKey];
        return (
          intel !== undefined &&
          (intel.pressure !== undefined ||
            intel.importantMatches !== undefined ||
            intel.preferredFoot !== undefined ||
            intel.height !== undefined)
        );
      }).length,
    [players, ramIntelMap]
  );

  const handleEnrichFromRam = useCallback(async () => {
    if (!connected || ramLoading || players.length === 0) return;

    // Collect top unique candidates across all categories first so we enrich
    // the players most relevant to penalties, corners, free kicks & aerial duels.
    const uniqueRefKeys: string[] = [];
    const seen = new Set<string>();
    const priorityOrder: SetPieceCategoryId[] = [
      "penalties",
      "corners_left",
      "corners_right",
      "free_kicks_direct",
      "aerial_threats",
      "free_kicks_indirect",
      "stay_back",
      "long_throws",
    ];
    for (const cat of priorityOrder) {
      for (const c of report.categories[cat]) {
        if (!seen.has(c.player.refKey)) {
          seen.add(c.player.refKey);
          uniqueRefKeys.push(c.player.refKey);
        }
        if (uniqueRefKeys.length >= RAM_ENRICH_MAX_CANDIDATES) break;
      }
      if (uniqueRefKeys.length >= RAM_ENRICH_MAX_CANDIDATES) break;
    }

    const targets = uniqueRefKeys
      .map((rk) => playerMetaByKey.get(rk))
      .filter((p): p is TacticalPlayer => Boolean(p));

    if (targets.length === 0) return;

    const seq = ++ramFetchSeqRef.current;
    setRamLoading(true);
    setRamStatus(null);
    setRamProgress({ done: 0, total: targets.length });

    let done = 0;
    let hits = 0;
    const updates: Record<string, RamEnrichedPlayerIntel> = {};

    try {
      for (let i = 0; i < targets.length; i += RAM_ENRICH_CONCURRENCY) {
        if (!mountedRef.current || ramFetchSeqRef.current !== seq) return;
        const batch = targets.slice(i, i + RAM_ENRICH_CONCURRENCY);
        await Promise.all(
          batch.map(async (p) => {
            try {
              const res = await bridgeApi.getRamPersonIntel({
                refKey: p.refKey,
                ...(p.uid > 0 ? { uid: p.uid } : {}),
              });
              if (res && res.ok) {
                const extras = parseRamIntelExtras(res);
                if (
                  extras.pressure !== undefined ||
                  extras.importantMatches !== undefined ||
                  extras.height !== undefined ||
                  extras.preferredFoot !== undefined
                ) {
                  updates[p.refKey] = extras;
                  hits += 1;
                }
              }
            } catch {
              // Ignore individual player RAM lookup errors and continue batch
            } finally {
              done += 1;
              if (mountedRef.current && ramFetchSeqRef.current === seq) {
                setRamProgress({ done, total: targets.length });
              }
            }
          })
        );
      }

      if (!mountedRef.current || ramFetchSeqRef.current !== seq) return;

      if (Object.keys(updates).length > 0) {
        setRamIntelMap((prev) => ({ ...prev, ...updates }));
        setRamStatus({
          tone: "ok",
          text: `Đã đọc chỉ số ẩn từ game cho ${hits}/${targets.length} ứng viên`,
        });
      } else {
        setRamStatus({
          tone: "err",
          text: "Game chưa trả về Áp lực / Trận lớn cho nhóm ứng viên này.",
        });
      }
    } catch (err) {
      if (!mountedRef.current || ramFetchSeqRef.current !== seq) return;
      setRamStatus({
        tone: "err",
        text:
          err instanceof Error
            ? err.message
            : "Không thể đọc Áp lực / Trận lớn từ game.",
      });
    } finally {
      if (mountedRef.current && ramFetchSeqRef.current === seq) {
        setRamLoading(false);
        setRamProgress(null);
      }
    }
  }, [connected, players.length, playerMetaByKey, ramLoading, report.categories]);

  const handleAutoAssignInGame = useCallback(async () => {
    if (!onAutoAssignInGame || !connected || readOnlyMode || autoAssignBusy) {
      return;
    }
    setAutoAssignBusy(true);
    setAutoAssignStatus(null);
    try {
      await onAutoAssignInGame();
      if (mountedRef.current) {
        setAutoAssignStatus({
          tone: "ok",
          text: "Đã áp dụng Auto-Pick cố định vào FM27",
        });
      }
    } catch (err) {
      if (mountedRef.current) {
        setAutoAssignStatus({
          tone: "err",
          text:
            err instanceof Error
              ? err.message
              : "Không thể áp dụng Auto-Pick vào FM27.",
        });
      }
    } finally {
      if (mountedRef.current) {
        setAutoAssignBusy(false);
      }
    }
  }, [onAutoAssignInGame, connected, readOnlyMode, autoAssignBusy]);

  const isCornerCategory =
    activeCategory === "corners_left" || activeCategory === "corners_right";

  return (
    <div className="space-y-3.5 animate-enter">
      {/* Top Controls Bar */}
      <div className="surface-card rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-accent-soft text-accent flex items-center justify-center shrink-0">
              <Sparkles className="w-4.5 h-4.5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-[14px] font-bold ink-primary tracking-tight">
                  Phân công Cố định (Set Piece Takers Lab)
                </h3>
                <span className="px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-accent-soft text-accent tabular-nums">
                  {players.length} cầu thủ
                </span>
                {enrichedCount > 0 && (
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-semibold tabular-nums ${
                      dark
                        ? "bg-emerald-500/18 text-emerald-300"
                        : "bg-emerald-500/14 text-emerald-700"
                    }`}
                  >
                    <Cpu className="w-3 h-3" />
                    Chi tiết: {enrichedCount}
                  </span>
                )}
              </div>
              <p className="text-[11.5px] ink-secondary mt-0.5">
                Xếp hạng thông minh theo FMST26: tối ưu chân xoáy phạt góc, chỉ
                số ẩn Penalty (Pressure / Trận lớn) và tách biệt tòa tháp không
                chiến.
              </p>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!connected || ramLoading || players.length === 0}
              onClick={() => void handleEnrichFromRam()}
              title={
                connected
                  ? "Đọc Áp lực & Trận lớn trực tiếp từ game FM27 cho nhóm ứng viên hàng đầu"
                  : "Cần kết nối FM27 để đọc chỉ số ẩn"
              }
              className="btn-tonal h-8 px-3 rounded-xl text-[11.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            >
              {ramLoading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-accent" />
              ) : (
                <Cpu className="w-3.5 h-3.5 text-accent" />
              )}
              <span>
                {ramProgress
                  ? `Đang đọc (${ramProgress.done}/${ramProgress.total})...`
                  : "Đọc Áp lực/Trận lớn"}
              </span>
            </button>

            {onAutoAssignInGame && (
              <button
                type="button"
                disabled={!connected || readOnlyMode || autoAssignBusy}
                onClick={() => void handleAutoAssignInGame()}
                title={
                  readOnlyMode
                    ? "Chế độ Chỉ Đọc đang bật — thao tác ghi đã bị khóa an toàn"
                    : !connected
                    ? "Cần kết nối FM27 để áp dụng"
                    : "Gọi Auto-Pick người đá cố định ngay trong FM27"
                }
                className="btn-primary h-8 px-3.5 rounded-xl text-[11.5px] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
              >
                {autoAssignBusy ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Wand2 className="w-3.5 h-3.5" />
                )}
                <span>Áp dụng Auto-Pick FM27</span>
              </button>
            )}

            <button
              type="button"
              disabled={!connected || readOnlyMode || autoAssignBusy}
              onClick={async () => {
                setAutoAssignBusy(true);
                setAutoAssignStatus(null);
                try {
                  const [r1, r2] = await Promise.all([
                    bridgeApi.runSetPiecesSync("refresh_responsibilities"),
                    bridgeApi.runSetPiecesSync("captain_quick_pick"),
                  ]);
                  if (r1.ok && r2.ok) {
                    setAutoAssignStatus({
                      tone: "ok",
                      text: "Đã đồng bộ phân công Cố định & Đội trưởng trực tiếp vào FM27!",
                    });
                  } else if (r1.ok && !r2.ok) {
                    setAutoAssignStatus({
                      tone: "warn",
                      text: `Đã đồng bộ Phân công Cố định, nhưng Quick-Pick Đội trưởng thất bại: ${
                        r2.error || "FM27 từ chối lệnh."
                      }`,
                    });
                  } else if (!r1.ok && r2.ok) {
                    setAutoAssignStatus({
                      tone: "warn",
                      text: `Đã đồng bộ Quick-Pick Đội trưởng, nhưng Phân công Cố định thất bại: ${
                        r1.error || "FM27 từ chối lệnh."
                      }`,
                    });
                  } else {
                    setAutoAssignStatus({
                      tone: "err",
                      text: r1.error || r2.error || "FM27 từ chối đồng bộ lúc này.",
                    });
                  }
                } catch (e) {
                  setAutoAssignStatus({
                    tone: "err",
                    text: e instanceof Error ? e.message : String(e),
                  });
                } finally {
                  setAutoAssignBusy(false);
                }
              }}
              title={
                readOnlyMode
                  ? "Chế độ Chỉ Đọc đang bật"
                  : !connected
                  ? "Cần kết nối FM27"
                  : "Đồng bộ phân công Tình huống cố định & Quick-Pick Đội trưởng thẳng vào FM27"
              }
              className="btn-tonal h-8 px-3 rounded-xl text-[11.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <Zap className="w-3.5 h-3.5 text-accent" />
              <span>Đồng bộ Cố định &amp; Đội trưởng</span>
            </button>
          </div>
        </div>

        {/* Tactical Settings Row */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
          <div className="flex flex-wrap items-center gap-2">
            {/* Swing Mode Segmented Switch */}
            <div className="surface-well p-1 rounded-xl inline-flex items-center gap-1">
              <button
                type="button"
                onClick={() => setSwingMode("inswing")}
                className={`h-7 px-2.5 rounded-lg text-[11.5px] font-semibold transition-all cursor-pointer ${
                  swingMode === "inswing"
                    ? "bg-accent-soft text-accent"
                    : "ink-secondary hover:ink-primary"
                }`}
              >
                Xoáy vào (In-swinger)
              </button>
              <button
                type="button"
                onClick={() => setSwingMode("outswing")}
                className={`h-7 px-2.5 rounded-lg text-[11.5px] font-semibold transition-all cursor-pointer ${
                  swingMode === "outswing"
                    ? "bg-accent-soft text-accent"
                    : "ink-secondary hover:ink-primary"
                }`}
              >
                Xoáy ra (Out-swinger)
              </button>
            </div>

            {/* Aerial Tower Box-Reservation Toggle */}
            <button
              type="button"
              role="switch"
              aria-checked={reserveAerialGiants}
              onClick={() => setReserveAerialGiants((v) => !v)}
              className={`h-9 px-3 rounded-xl text-[11.5px] font-semibold inline-flex items-center gap-2 transition-all cursor-pointer ${
                reserveAerialGiants
                  ? "bg-accent-soft text-accent"
                  : "surface-elevated ink-secondary hover:ink-primary"
              }`}
            >
              <span
                className={`w-4 h-4 rounded-md flex items-center justify-center shrink-0 transition-colors ${
                  reserveAerialGiants
                    ? "bg-accent"
                    : "surface-well ink-muted"
                }`}
              >
                {reserveAerialGiants && <Check className="w-3 h-3" />}
              </span>
              <span>
                Giữ &quot;tòa tháp&quot; (≥1m88 / JR≥15) đánh đầu trong vòng cấm
              </span>
            </button>
          </div>

          {/* Live Status Feedback Badges */}
          <div className="flex flex-wrap items-center gap-1.5">
            {ramStatus && (
              <span
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold ${
                  ramStatus.tone === "ok"
                    ? dark
                      ? "bg-emerald-500/18 text-emerald-300"
                      : "bg-emerald-500/14 text-emerald-700"
                    : dark
                    ? "bg-amber-500/18 text-amber-300"
                    : "bg-amber-500/14 text-amber-800"
                }`}
              >
                {ramStatus.tone === "ok" ? (
                  <Check className="w-3 h-3 shrink-0" />
                ) : (
                  <AlertTriangle className="w-3 h-3 shrink-0" />
                )}
                <span>{ramStatus.text}</span>
              </span>
            )}

            {autoAssignStatus && (
              <span
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold ${
                  autoAssignStatus.tone === "ok"
                    ? dark
                      ? "bg-emerald-500/18 text-emerald-300"
                      : "bg-emerald-500/14 text-emerald-700"
                    : autoAssignStatus.tone === "warn"
                    ? dark
                      ? "bg-amber-500/18 text-amber-300"
                      : "bg-amber-500/15 text-amber-800"
                    : dark
                    ? "bg-rose-500/18 text-rose-300"
                    : "bg-rose-500/14 text-rose-700"
                }`}
              >
                {autoAssignStatus.tone === "ok" ? (
                  <Check className="w-3 h-3 shrink-0" />
                ) : (
                  <AlertTriangle className="w-3 h-3 shrink-0" />
                )}
                <span>{autoAssignStatus.text}</span>
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Visual Summary Strip (6 Key #1 Picks) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2.5">
        {SUMMARY_STRIP_CARDS.map((card) => {
          const top = report.categories[card.id][0];
          const backup = report.categories[card.id][1];
          const isSelected = activeCategory === card.id;

          return (
            <button
              key={card.id}
              type="button"
              onClick={() => setActiveCategory(card.id)}
              className={`text-left rounded-2xl p-3 transition-all cursor-pointer ${
                isSelected
                  ? "surface-card ring-2 ring-[var(--accent)]/40"
                  : "surface-card-interactive"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="w-6 h-6 rounded-lg bg-accent-soft flex items-center justify-center shrink-0">
                    {card.icon}
                  </span>
                  <span className="text-[11.5px] font-semibold ink-secondary truncate">
                    {card.title}
                  </span>
                </div>
                {top ? (
                  <span
                    className={`px-2 py-0.5 rounded-full text-[11px] font-bold tabular-nums shrink-0 ${getScoreToneClass(
                      top.score,
                      dark
                    )}`}
                  >
                    {top.score.toFixed(1)}đ
                  </span>
                ) : (
                  <span className="px-2 py-0.5 rounded-full text-[10.5px] surface-well ink-muted">
                    —
                  </span>
                )}
              </div>

              {top ? (
                <div className="mt-2 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[13px] font-bold ink-primary truncate">
                      {top.player.name}
                    </span>
                    <span className="px-1.5 py-0.5 rounded-md text-[10px] font-semibold surface-well ink-secondary shrink-0">
                      {top.player.position || "—"}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-1 text-[10.5px] ink-muted">
                    <span className="truncate">
                      {backup
                        ? card.id === "aerial_threats"
                          ? `Cọc xa: ${backup.player.name}`
                          : `Dự phòng: ${backup.player.name}`
                        : card.accentLabel}
                    </span>
                    {top.footSwingTag && (
                      <span
                        className={`px-1.5 py-0.5 rounded-md text-[9.5px] font-semibold shrink-0 ${getFootSwingBadgeClass(
                          top.footSwingTag,
                          dark
                        )}`}
                      >
                        {top.footSwingTag === "Xoáy vào (In-swinger)"
                          ? "Xoáy vào"
                          : top.footSwingTag === "Xoáy ra (Out-swinger)"
                          ? "Xoáy ra"
                          : "Hai chân"}
                      </span>
                    )}
                  </div>
                </div>
              ) : (
                <div className="mt-2 text-[11.5px] ink-muted">
                  Chưa đủ dữ liệu cầu thủ ngoài sân
                </div>
              )}
            </button>
          );
        })}
      </div>

      {/* Category Tabs + Ranked Table */}
      <div className="surface-card rounded-2xl p-4 space-y-3">
        {/* Category Tab Strip */}
        <div className="flex flex-wrap items-center gap-1.5 surface-well p-1.5 rounded-xl">
          {SET_PIECE_CATEGORY_LIST.map((cat) => {
            const isActive = cat.id === activeCategory;
            const count = report.categories[cat.id].length;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setActiveCategory(cat.id)}
                className={`h-8 px-2.5 rounded-lg text-[11.5px] font-semibold inline-flex items-center gap-1.5 transition-all cursor-pointer ${
                  isActive
                    ? "bg-accent-soft text-accent"
                    : "ink-secondary hover:ink-primary"
                }`}
              >
                {getCategoryIcon(cat.id)}
                <span>{cat.label}</span>
                <span
                  className={`px-1.5 py-0.2 rounded-full text-[10px] tabular-nums ${
                    isActive
                      ? "bg-accent text-[var(--accent-fg)]"
                      : "surface-elevated ink-muted"
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Active Category Description + Conflict Resolution Banner */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <div className="flex items-center gap-1.5 text-[11.5px] ink-secondary">
            <Info className="w-3.5 h-3.5 text-accent shrink-0" />
            <span>{activeCategoryMeta.description}</span>
          </div>

          {isCornerCategory && report.cornerTakerConflictResolved && (
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10.5px] font-semibold ${
                dark
                  ? "bg-amber-500/18 text-amber-300"
                  : "bg-amber-500/14 text-amber-800"
              }`}
            >
              <TowerControl className="w-3 h-3 shrink-0" />
              <span>
                Đã tự động giảm -22% ưu tiên đá góc cho các tòa tháp không chiến
                để giữ trong vòng cấm
              </span>
            </span>
          )}
        </div>

        {/* Ranked Candidates Table */}
        {activeCandidates.length === 0 ? (
          <div className="surface-well rounded-xl py-10 px-4 text-center space-y-1.5">
            <Zap className="w-6 h-6 ink-muted mx-auto opacity-70" />
            <div className="text-[13px] font-semibold ink-primary">
              Chưa có ứng viên phù hợp
            </div>
            <div className="text-[11.5px] ink-muted">
              Hãy tải đội hình hoặc kết nối FM27 để tính toán thứ hạng đá cố
              định (Thủ môn tự động được loại khỏi danh sách).
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="surface-elevated text-[10.5px] font-semibold uppercase tracking-wider ink-muted">
                  <th className="py-2.5 pl-3 pr-2 w-12 rounded-l-xl">Hạng</th>
                  <th className="py-2.5 px-2.5 min-w-[190px]">Cầu thủ</th>
                  <th className="py-2.5 px-2.5 w-[155px]">Điểm phù hợp</th>
                  <th className="py-2.5 px-2.5 min-w-[165px]">
                    Nhãn chiến thuật
                  </th>
                  <th className="py-2.5 pl-2.5 pr-3 min-w-[260px] rounded-r-xl">
                    Chi tiết chỉ số
                  </th>
                </tr>
              </thead>
              <tbody>
                {activeCandidates.map((cand, idx) => {
                  const tacticalMeta = playerMetaByKey.get(cand.player.refKey);
                  const canOpen = Boolean(onOpenPlayer && cand.player.refKey);
                  const hasRamIntel = Boolean(ramIntelMap[cand.player.refKey]);

                  return (
                    <tr
                      key={cand.player.refKey}
                      onClick={() => {
                        if (canOpen) {
                          onOpenPlayer?.(
                            cand.player.refKey,
                            cand.player.name,
                            cand.player.uid
                          );
                        }
                      }}
                      className={`row-zebra row-interactive ${
                        canOpen ? "cursor-pointer" : ""
                      }`}
                    >
                      {/* Rank */}
                      <td className="py-2.5 pl-3 pr-2 align-middle">
                        <span
                          className={`inline-flex items-center justify-center w-7 h-7 rounded-lg text-[11.5px] font-bold tabular-nums ${getRankBadgeClass(
                            idx,
                            dark
                          )}`}
                        >
                          #{idx + 1}
                        </span>
                      </td>

                      {/* Player */}
                      <td className="py-2.5 px-2.5 align-middle">
                        <div className="flex items-center gap-2 min-w-0">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="text-[12.5px] font-bold ink-primary truncate">
                                {cand.player.name}
                              </span>
                              {canOpen && (
                                <ArrowUpRight className="w-3 h-3 ink-muted shrink-0 opacity-70" />
                              )}
                            </div>
                            <div className="flex flex-wrap items-center gap-1 mt-0.5">
                              <span className="px-1.5 py-0.2 rounded text-[10px] font-semibold surface-well ink-secondary">
                                {cand.player.position || "—"}
                              </span>
                              <span className="px-1.5 py-0.2 rounded text-[10px] font-medium tabular-nums surface-well ink-muted">
                                CA{" "}
                                {Number.isFinite(cand.player.ca)
                                  ? Math.round(cand.player.ca)
                                  : "—"}
                              </span>
                              {typeof cand.player.height === "number" &&
                                cand.player.height > 0 && (
                                  <span className="px-1.5 py-0.2 rounded text-[10px] font-medium tabular-nums surface-well ink-muted">
                                    {Math.round(cand.player.height)}cm
                                  </span>
                                )}
                              {hasRamIntel && (
                                <span
                                  className={`px-1.5 py-0.2 rounded text-[9.5px] font-semibold ${
                                    dark
                                      ? "bg-emerald-500/18 text-emerald-300"
                                      : "bg-emerald-500/14 text-emerald-700"
                                  }`}
                                >
                                  Chi tiết
                                </span>
                              )}
                              {tacticalMeta?.injured && (
                                <span
                                  title={
                                    tacticalMeta.injuryDescription ||
                                    "Đang chấn thương"
                                  }
                                  className={`inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded text-[9.5px] font-semibold ${
                                    dark
                                      ? "bg-rose-500/20 text-rose-300"
                                      : "bg-rose-500/14 text-rose-700"
                                  }`}
                                >
                                  <HeartPulse className="w-2.5 h-2.5" />
                                  Chấn thương
                                </span>
                              )}
                              {tacticalMeta?.suspended && (
                                <span
                                  className={`inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded text-[9.5px] font-semibold ${
                                    dark
                                      ? "bg-amber-500/20 text-amber-300"
                                      : "bg-amber-500/14 text-amber-800"
                                  }`}
                                >
                                  <Ban className="w-2.5 h-2.5" />
                                  Treo giò
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* Score + Bar */}
                      <td className="py-2.5 px-2.5 align-middle">
                        <div className="space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className={`px-2 py-0.5 rounded-md text-[11.5px] font-bold tabular-nums ${getScoreToneClass(
                                cand.score,
                                dark
                              )}`}
                            >
                              {cand.score.toFixed(1)}
                            </span>
                            <span className="text-[10px] ink-muted tabular-nums">
                              / 100
                            </span>
                          </div>
                          <div className="h-1.5 w-full rounded-full surface-well overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all duration-300 ${getScoreBarColorClass(
                                cand.score
                              )}`}
                              style={{
                                width: `${Math.max(
                                  4,
                                  Math.min(100, cand.score)
                                )}%`,
                              }}
                            />
                          </div>
                        </div>
                      </td>

                      {/* Tactical Badges & Notes */}
                      <td className="py-2.5 px-2.5 align-middle">
                        <div className="flex flex-wrap items-center gap-1">
                          {cand.footSwingTag && (
                            <span
                              className={`px-2 py-0.5 rounded-md text-[10.5px] font-semibold ${getFootSwingBadgeClass(
                                cand.footSwingTag,
                                dark
                              )}`}
                            >
                              {cand.footSwingTag}
                            </span>
                          )}
                          {cand.aerialReservePenalty && (
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10.5px] font-semibold ${
                                dark
                                  ? "bg-amber-500/20 text-amber-300"
                                  : "bg-amber-500/15 text-amber-800"
                              }`}
                            >
                              <TowerControl className="w-3 h-3 shrink-0" />
                              Giữ đánh đầu
                            </span>
                          )}
                        </div>
                        {cand.note && (
                          <div className="text-[10.5px] ink-muted mt-1 leading-snug">
                            {cand.note}
                          </div>
                        )}
                      </td>

                      {/* Breakdown Pills */}
                      <td className="py-2.5 pl-2.5 pr-3 align-middle">
                        <div className="flex flex-wrap items-center gap-1">
                          {cand.breakdown.map((item) => (
                            <span
                              key={item.label}
                              title={`${item.label}: ${item.value} (Trọng số ×${item.weight})`}
                              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10.5px] tabular-nums ${getAttrPillToneClass(
                                item.label,
                                item.value,
                                dark
                              )}`}
                            >
                              <span className="opacity-80">{item.label}</span>
                              <strong className="font-bold">
                                {item.label.includes("cm")
                                  ? `${item.value}cm`
                                  : item.value}
                              </strong>
                            </span>
                          ))}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
