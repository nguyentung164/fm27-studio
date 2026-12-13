import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Award,
  BookOpen,
  Calendar,
  Camera,
  CheckCircle2,
  Circle,
  Crown,
  Download,
  Flag,
  Flame,
  Globe,
  Image as ImageIcon,
  Medal,
  Plus,
  ScrollText,
  Search,
  Shield,
  Sparkles,
  Star,
  Swords,
  Target,
  Trash2,
  TrendingUp,
  Trophy,
  User,
  Users,
  Wallet,
  WifiOff,
  X,
  Zap,
} from "lucide-react";
import { desktopApi } from "../api";
import type {
  CareerChronicleStore,
  SaveChallengeItem,
  SaveDiaryEntry,
  SeasonArchiveRecord,
  SquadPlayer,
  ToastMsg,
  TrophyEntry,
  WagePeriod,
} from "../types";
import {
  CHALLENGE_TEMPLATES,
  EMPTY_CHRONICLE_STORE,
  buildSeasonArchiveFromLiveState,
  computeCareerEvolutionMetrics,
  createChallengesFromTemplate,
  deriveSeasonLabelFromGameDate,
  getChronicleForSave,
  sanitizeChronicleStore,
  type CareerSeasonPoint,
  type ChallengeTemplate,
} from "../utils/careerChronicle";
import { formatWageByPeriod } from "../utils/displayUnits";
import {
  downloadPngBlob,
  renderPlayerShareCardPng,
  renderSeasonShareCardPng,
} from "../utils/shareCardPng";
import { formatMoney, matchesQuery } from "../utils/text";

export interface CareerChronicleViewProps {
  dark: boolean;
  connected: boolean;
  saveGuid: number;
  gameDate?: string;
  clubName?: string;
  clubUid?: number;
  managerName?: string;
  squad: SquadPlayer[];
  clubBalance?: number;
  transferBudget?: number;
  currencySymbol: string;
  wagePeriod?: WagePeriod;
  onToast?: (
    title: string,
    detail?: string,
    tone?: ToastMsg["tone"]
  ) => void;
}

type ChronicleSubTab = "seasons" | "trophies" | "diary" | "challenges";

interface TrophyTierMeta {
  tier: TrophyEntry["tier"];
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
  darkCls: string;
  lightCls: string;
  dotColor: string;
}

const TROPHY_TIERS: readonly TrophyTierMeta[] = [
  {
    tier: "continental",
    label: "Châu lục",
    shortLabel: "Châu lục",
    icon: Crown,
    darkCls: "bg-amber-400/18 text-amber-300",
    lightCls: "bg-amber-500/15 text-amber-700",
    dotColor: "#f4b731",
  },
  {
    tier: "domestic_league",
    label: "Vô địch Quốc gia",
    shortLabel: "VĐQG",
    icon: Trophy,
    darkCls: "bg-emerald-400/18 text-emerald-300",
    lightCls: "bg-emerald-500/14 text-emerald-700",
    dotColor: "#22d36b",
  },
  {
    tier: "domestic_cup",
    label: "Cúp Quốc gia",
    shortLabel: "Cúp QG",
    icon: Award,
    darkCls: "bg-sky-400/18 text-sky-300",
    lightCls: "bg-sky-500/14 text-sky-700",
    dotColor: "#38bdf8",
  },
  {
    tier: "super_cup",
    label: "Siêu Cúp",
    shortLabel: "Siêu Cúp",
    icon: Medal,
    darkCls: "bg-orange-400/18 text-orange-300",
    lightCls: "bg-orange-500/14 text-orange-700",
    dotColor: "#fb923c",
  },
  {
    tier: "international",
    label: "Đội tuyển Quốc gia",
    shortLabel: "ĐTQG",
    icon: Globe,
    darkCls: "bg-violet-400/18 text-violet-300",
    lightCls: "bg-violet-500/14 text-violet-700",
    dotColor: "#c084fc",
  },
  {
    tier: "other",
    label: "Danh hiệu khác",
    shortLabel: "Khác",
    icon: Star,
    darkCls: "bg-slate-400/18 text-slate-300",
    lightCls: "bg-slate-500/14 text-slate-700",
    dotColor: "#94a3b8",
  },
];

interface DiaryCategoryMeta {
  id: SaveDiaryEntry["category"];
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  darkCls: string;
  lightCls: string;
}

const DIARY_CATEGORIES: readonly DiaryCategoryMeta[] = [
  {
    id: "milestone",
    label: "Cột mốc",
    icon: Flag,
    darkCls: "bg-amber-400/18 text-amber-300",
    lightCls: "bg-amber-500/15 text-amber-700",
  },
  {
    id: "transfer",
    label: "Chuyển nhượng",
    icon: Zap,
    darkCls: "bg-emerald-400/18 text-emerald-300",
    lightCls: "bg-emerald-500/14 text-emerald-700",
  },
  {
    id: "tactics",
    label: "Chiến thuật",
    icon: Shield,
    darkCls: "bg-sky-400/18 text-sky-300",
    lightCls: "bg-sky-500/14 text-sky-700",
  },
  {
    id: "youth",
    label: "Học viện",
    icon: Sparkles,
    darkCls: "bg-violet-400/18 text-violet-300",
    lightCls: "bg-violet-500/14 text-violet-700",
  },
  {
    id: "match",
    label: "Trận đấu",
    icon: Swords,
    darkCls: "bg-rose-400/18 text-rose-300",
    lightCls: "bg-rose-500/14 text-rose-700",
  },
  {
    id: "note",
    label: "Ghi chú",
    icon: BookOpen,
    darkCls: "bg-slate-400/18 text-slate-300",
    lightCls: "bg-slate-500/14 text-slate-700",
  },
];

const CARD_ACCENT_SWATCHES = [
  { id: "emerald", label: "Emerald", hex: "#22d36b" },
  { id: "gold", label: "Gold", hex: "#f4b731" },
  { id: "sapphire", label: "Sapphire", hex: "#3b93ff" },
  { id: "crimson", label: "Crimson", hex: "#ff4d57" },
] as const;

function getTierMeta(tier: TrophyEntry["tier"]): TrophyTierMeta {
  return (
    TROPHY_TIERS.find((t) => t.tier === tier) ??
    TROPHY_TIERS[TROPHY_TIERS.length - 1]
  );
}

function getDiaryCategoryMeta(
  category: SaveDiaryEntry["category"]
): DiaryCategoryMeta {
  return (
    DIARY_CATEGORIES.find((c) => c.id === category) ??
    DIARY_CATEGORIES[DIARY_CATEGORIES.length - 1]
  );
}

// ---------------------------------------------------------------------------
// Inline Multi-Season SVG Evolution Chart (Avg CA & Club Balance)
// ---------------------------------------------------------------------------

function MultiSeasonEvolutionChart({
  points,
  currencySymbol,
  dark,
}: {
  points: CareerSeasonPoint[];
  currencySymbol: string;
  dark: boolean;
}) {
  if (points.length === 0) return null;

  const width = 760;
  const height = 228;
  const padL = 48;
  const padR = 56;
  const padT = 24;
  const padB = 34;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const caValues = points.map((p) => p.avgCa);
  const rawCaMin = Math.min(...caValues);
  const rawCaMax = Math.max(...caValues);
  const caMin = Math.max(0, Math.floor((rawCaMin - 8) / 5) * 5);
  const caMax = Math.min(200, Math.ceil((rawCaMax + 8) / 5) * 5);
  const caSpan = Math.max(10, caMax - caMin);

  const balancePoints = points
    .map((p, idx) =>
      p.clubBalance !== null ? { idx, val: p.clubBalance } : null
    )
    .filter((x): x is { idx: number; val: number } => x !== null);

  const balMinRaw =
    balancePoints.length > 0
      ? Math.min(...balancePoints.map((b) => b.val))
      : 0;
  const balMaxRaw =
    balancePoints.length > 0
      ? Math.max(...balancePoints.map((b) => b.val))
      : 1;
  const balPad = Math.max(1_000_000, (balMaxRaw - balMinRaw) * 0.15);
  const balMin = balMinRaw - balPad;
  const balMax = balMaxRaw + balPad;
  const balSpan = Math.max(1, balMax - balMin);

  const xFor = (idx: number) =>
    points.length === 1
      ? padL + plotW / 2
      : padL + (idx / (points.length - 1)) * plotW;

  const yForCa = (ca: number) =>
    padT + plotH - ((ca - caMin) / caSpan) * plotH;

  const yForBal = (bal: number) =>
    padT + plotH - ((bal - balMin) / balSpan) * plotH;

  const caCoords = points.map((p, idx) => ({
    x: xFor(idx),
    y: yForCa(p.avgCa),
    p,
  }));

  const caPolyline = caCoords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");
  const caAreaPath =
    caCoords.length >= 2
      ? `M ${caCoords[0].x.toFixed(1)},${(padT + plotH).toFixed(1)} ` +
        caCoords.map((c) => `L ${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ") +
        ` L ${caCoords[caCoords.length - 1].x.toFixed(1)},${(padT + plotH).toFixed(1)} Z`
      : "";

  const balCoords = balancePoints.map((b) => ({
    x: xFor(b.idx),
    y: yForBal(b.val),
    val: b.val,
  }));
  const balPolyline = balCoords
    .map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`)
    .join(" ");

  const gridLines = [0, 0.25, 0.5, 0.75, 1];
  const gridStroke = dark ? "rgba(255,255,255,0.06)" : "rgba(15,23,42,0.08)";
  const labelFill = dark ? "#959eb3" : "#5a6378";

  return (
    <div className="w-full overflow-x-auto">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full min-w-[460px] h-auto select-none"
        role="img"
        aria-label="Biểu đồ tiến hóa Avg CA và Số dư CLB qua các mùa giải"
      >
        <defs>
          <linearGradient id="chronicleCaArea" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#22d36b" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#22d36b" stopOpacity="0.01" />
          </linearGradient>
        </defs>

        {/* Horizontal gridlines + Y labels */}
        {gridLines.map((ratio, idx) => {
          const y = padT + plotH * (1 - ratio);
          const caTick = Math.round(caMin + caSpan * ratio);
          const balTick = balMin + balSpan * ratio;
          return (
            <g key={idx}>
              <line
                x1={padL}
                y1={y}
                x2={width - padR}
                y2={y}
                stroke={gridStroke}
                strokeWidth="1"
              />
              <text
                x={padL - 8}
                y={y + 3.5}
                textAnchor="end"
                fontSize="10"
                fill={labelFill}
                fontFamily="var(--font-mono)"
              >
                {caTick}
              </text>
              {balancePoints.length > 0 && (idx === 0 || idx === 2 || idx === 4) && (
                <text
                  x={width - padR + 8}
                  y={y + 3.5}
                  textAnchor="start"
                  fontSize="10"
                  fill="#f4b731"
                  fontFamily="var(--font-mono)"
                >
                  {formatMoney(balTick, currencySymbol)}
                </text>
              )}
            </g>
          );
        })}

        {/* Area & line for Avg CA */}
        {caAreaPath && <path d={caAreaPath} fill="url(#chronicleCaArea)" />}
        {caCoords.length >= 2 && (
          <polyline
            fill="none"
            stroke="#22d36b"
            strokeWidth="2.75"
            strokeLinecap="round"
            strokeLinejoin="round"
            points={caPolyline}
          />
        )}

        {/* Line for Club Balance */}
        {balCoords.length >= 2 && (
          <polyline
            fill="none"
            stroke="#f4b731"
            strokeWidth="2.25"
            strokeDasharray="6 4"
            strokeLinecap="round"
            strokeLinejoin="round"
            points={balPolyline}
          />
        )}

        {/* Balance dots */}
        {balCoords.map((c, idx) => (
          <g key={`bal-${idx}`}>
            <circle cx={c.x} cy={c.y} r="4.5" fill="#f4b731" />
            <title>{`Số dư CLB: ${formatMoney(c.val, currencySymbol)}`}</title>
          </g>
        ))}

        {/* Avg CA dots + value callouts + X-axis season labels */}
        {caCoords.map((c, idx) => (
          <g key={c.p.id || idx}>
            <circle
              cx={c.x}
              cy={c.y}
              r="5.5"
              fill="#22d36b"
              stroke={dark ? "#1a1e28" : "#ffffff"}
              strokeWidth="2"
            />
            <text
              x={c.x}
              y={Math.max(14, c.y - 11)}
              textAnchor="middle"
              fontSize="11"
              fontWeight="700"
              fill={dark ? "#86efac" : "#0f9d4c"}
              fontFamily="var(--font-mono)"
            >
              {c.p.avgCa.toFixed(1)}
            </text>
            <text
              x={c.x}
              y={height - 10}
              textAnchor="middle"
              fontSize="11"
              fontWeight="600"
              fill={labelFill}
              fontFamily="var(--font-mono)"
            >
              {c.p.seasonLabel}
            </text>
            <title>
              {`${c.p.seasonLabel} (${c.p.clubName}) — Avg CA: ${c.p.avgCa.toFixed(1)}, Avg PA: ${c.p.avgPa.toFixed(1)}${
                c.p.clubBalance !== null
                  ? `, Số dư: ${formatMoney(c.p.clubBalance, currencySymbol)}`
                  : ""
              }`}
            </title>
          </g>
        ))}
      </svg>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main Component
// ---------------------------------------------------------------------------

export const CareerChronicleView: React.FC<CareerChronicleViewProps> = ({
  dark,
  connected,
  saveGuid,
  gameDate,
  clubName,
  clubUid,
  managerName,
  squad,
  clubBalance,
  transferBudget,
  currencySymbol,
  wagePeriod = "weekly",
  onToast,
}) => {
  const [store, setStore] = useState<CareerChronicleStore>(EMPTY_CHRONICLE_STORE);
  const [loaded, setLoaded] = useState(false);
  const [activeTab, setActiveTab] = useState<ChronicleSubTab>("seasons");

  // Player Share Card PNG Quick Studio
  const [showPlayerCardStudio, setShowPlayerCardStudio] = useState(false);
  const [selectedPlayerKey, setSelectedPlayerKey] = useState<string>("");
  const [playerCardAccent, setPlayerCardAccent] = useState<string>("#22d36b");
  const [exportingPlayerCard, setExportingPlayerCard] = useState(false);
  const [exportingSeasonId, setExportingSeasonId] = useState<string | null>(null);

  // Season Capture form state
  const [captureLeaguePos, setCaptureLeaguePos] = useState("");
  const [captureNotes, setCaptureNotes] = useState("");

  // Trophy form & filter state
  const [trophyTierFilter, setTrophyTierFilter] = useState<
    TrophyEntry["tier"] | "all"
  >("all");
  const [trophyComp, setTrophyComp] = useState("");
  const [trophySeason, setTrophySeason] = useState("");
  const [trophyClub, setTrophyClub] = useState("");
  const [trophyTier, setTrophyTier] =
    useState<TrophyEntry["tier"]>("domestic_league");
  const [trophyWonDate, setTrophyWonDate] = useState("");
  const [trophyNotes, setTrophyNotes] = useState("");

  // Diary form & filter state
  const [diaryFilter, setDiaryFilter] = useState<
    SaveDiaryEntry["category"] | "all"
  >("all");
  const [diaryQuery, setDiaryQuery] = useState("");
  const [diaryTitle, setDiaryTitle] = useState("");
  const [diaryCategory, setDiaryCategory] =
    useState<SaveDiaryEntry["category"]>("milestone");
  const [diaryDate, setDiaryDate] = useState("");
  const [diaryBody, setDiaryBody] = useState("");

  // Custom Challenge form state
  const [customChalTitle, setCustomChalTitle] = useState("");
  const [customChalDesc, setCustomChalDesc] = useState("");

  const currentSeasonLabel = useMemo(
    () => deriveSeasonLabelFromGameDate(gameDate),
    [gameDate]
  );

  // Sync smart defaults for trophy & diary inputs when live state updates
  useEffect(() => {
    setTrophySeason((prev) => prev || currentSeasonLabel);
  }, [currentSeasonLabel]);

  useEffect(() => {
    if (clubName) {
      setTrophyClub((prev) => prev || clubName);
    }
  }, [clubName]);

  useEffect(() => {
    if (gameDate) {
      setTrophyWonDate((prev) => prev || gameDate);
      setDiaryDate((prev) => prev || gameDate);
    }
  }, [gameDate]);

  // Hydrate chronicle.json from Tauri disk store / localStorage
  useEffect(() => {
    let active = true;
    desktopApi
      .loadStudioStore<unknown>("chronicle.json", EMPTY_CHRONICLE_STORE)
      .then((raw) => {
        if (!active) return;
        setStore(sanitizeChronicleStore(raw));
        setLoaded(true);
      })
      .catch(() => {
        if (!active) return;
        setStore(EMPTY_CHRONICLE_STORE);
        setLoaded(true);
      });
    return () => {
      active = false;
    };
  }, []);

  const persistStore = useCallback(
    (updater: (prev: CareerChronicleStore) => CareerChronicleStore) => {
      setStore((prev) => {
        const next = sanitizeChronicleStore(updater(prev));
        void desktopApi.saveStudioStore("chronicle.json", next);
        return next;
      });
    },
    []
  );

  // Scoped chronicle for active save
  const saveChronicle = useMemo(
    () => getChronicleForSave(store, saveGuid),
    [store, saveGuid]
  );

  const metrics = useMemo(
    () =>
      computeCareerEvolutionMetrics(
        saveChronicle.seasons,
        saveChronicle.trophies,
        saveChronicle.challenges
      ),
    [saveChronicle]
  );

  // Live preview stats for current squad
  const liveSquadPreview = useMemo(() => {
    if (!squad || squad.length === 0) {
      return { avgCa: 0, avgPa: 0, avgAge: 0, count: 0 };
    }
    const snap = buildSeasonArchiveFromLiveState({
      saveGuid,
      gameDate,
      clubName: clubName || "CLB của bạn",
      squad,
    });
    return {
      avgCa: snap.avgCa,
      avgPa: snap.avgPa,
      avgAge: snap.avgAge,
      count: snap.squadCount,
    };
  }, [squad, saveGuid, gameDate, clubName]);

  // Sorted squad for player share card picker
  const sortedSquad = useMemo(() => {
    return [...(squad ?? [])].sort((a, b) => {
      const caDiff = (b.ca || 0) - (a.ca || 0);
      if (caDiff !== 0) return caDiff;
      return (b.pa || 0) - (a.pa || 0);
    });
  }, [squad]);

  // Ensure a player is selected whenever squad populates
  useEffect(() => {
    if (sortedSquad.length === 0) {
      setSelectedPlayerKey("");
      return;
    }
    const stillExists = sortedSquad.some(
      (p) => (p.refKey || String(p.uid)) === selectedPlayerKey
    );
    if (!stillExists) {
      const first = sortedSquad[0];
      setSelectedPlayerKey(first.refKey || String(first.uid));
    }
  }, [sortedSquad, selectedPlayerKey]);

  const selectedPlayer = useMemo(() => {
    if (!selectedPlayerKey) return sortedSquad[0] ?? null;
    return (
      sortedSquad.find(
        (p) => (p.refKey || String(p.uid)) === selectedPlayerKey
      ) ??
      sortedSquad[0] ??
      null
    );
  }, [sortedSquad, selectedPlayerKey]);

  // --- Handlers: Season Archive ---
  const handleCaptureSeason = useCallback(() => {
    const effectiveClub = (clubName ?? "").trim() || "CLB của bạn";
    const record = buildSeasonArchiveFromLiveState({
      saveGuid,
      gameDate,
      clubName: effectiveClub,
      clubUid,
      managerName,
      squad,
      clubBalance,
      transferBudget,
      leaguePosition: captureLeaguePos.trim() || undefined,
      notes: captureNotes.trim() || undefined,
    });

    persistStore((prev) => ({
      ...prev,
      seasons: [...prev.seasons, record],
    }));

    setCaptureLeaguePos("");
    setCaptureNotes("");
    onToast?.(
      `Đã lưu tổng kết mùa ${record.seasonLabel}`,
      `${record.clubName} • Avg CA ${record.avgCa.toFixed(1)} (${record.squadCount} cầu thủ)`,
      "success"
    );
  }, [
    saveGuid,
    gameDate,
    clubName,
    clubUid,
    managerName,
    squad,
    clubBalance,
    transferBudget,
    captureLeaguePos,
    captureNotes,
    persistStore,
    onToast,
  ]);

  const handleDeleteSeason = useCallback(
    (id: string) => {
      persistStore((prev) => ({
        ...prev,
        seasons: prev.seasons.filter((s) => s.id !== id),
      }));
      onToast?.("Đã xóa bản lưu mùa giải", undefined, "info");
    },
    [persistStore, onToast]
  );

  const handleExportSeasonPng = useCallback(
    async (season: SeasonArchiveRecord) => {
      setExportingSeasonId(season.id);
      try {
        const matchedTrophies = saveChronicle.trophies.filter(
          (t) => t.seasonLabel === season.seasonLabel
        );
        const blob = await renderSeasonShareCardPng(
          season,
          matchedTrophies,
          currencySymbol
        );
        downloadPngBlob(
          blob,
          `FM27_Season_${season.clubName}_${season.seasonLabel}.png`
        );
        onToast?.(
          "Đã xuất thẻ PNG mùa giải",
          `${season.clubName} (${season.seasonLabel})`,
          "success"
        );
      } catch (err) {
        onToast?.(
          "Xuất ảnh PNG thất bại",
          err instanceof Error ? err.message : "Lỗi Canvas",
          "error"
        );
      } finally {
        setExportingSeasonId(null);
      }
    },
    [saveChronicle.trophies, currencySymbol, onToast]
  );

  // --- Handlers: Player PNG Share Card ---
  const handleExportPlayerPng = useCallback(async () => {
    if (!selectedPlayer) {
      onToast?.(
        "Chưa có cầu thủ nào để xuất thẻ",
        "Hãy kết nối FM27 để tải danh sách đội hình.",
        "warning"
      );
      return;
    }
    setExportingPlayerCard(true);
    try {
      const wageText =
        formatWageByPeriod(selectedPlayer.wage, currencySymbol, wagePeriod) ??
        (typeof selectedPlayer.wage === "string" ? selectedPlayer.wage : undefined);
      const blob = await renderPlayerShareCardPng({
        name: selectedPlayer.name,
        clubName: clubName || undefined,
        position: selectedPlayer.position || "PLAYER",
        age: selectedPlayer.age,
        nationality: selectedPlayer.nationality,
        ca: selectedPlayer.ca,
        pa: selectedPlayer.pa,
        wageText,
        valueText: selectedPlayer.value,
        isNewgen: selectedPlayer.isNewgen,
        accentColor: playerCardAccent,
      });
      downloadPngBlob(
        blob,
        `FM27_Player_${selectedPlayer.name}_CA${selectedPlayer.ca}.png`
      );
      onToast?.(
        "Đã tải thẻ cầu thủ PNG",
        `${selectedPlayer.name} • CA ${selectedPlayer.ca} / PA ${selectedPlayer.pa}`,
        "success"
      );
    } catch (err) {
      onToast?.(
        "Không thể xuất thẻ cầu thủ",
        err instanceof Error ? err.message : "Lỗi Canvas",
        "error"
      );
    } finally {
      setExportingPlayerCard(false);
    }
  }, [
    selectedPlayer,
    clubName,
    currencySymbol,
    wagePeriod,
    playerCardAccent,
    onToast,
  ]);

  // --- Handlers: Trophies ---
  const handleAddTrophy = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      const comp = trophyComp.trim();
      if (!comp) {
        onToast?.("Vui lòng nhập tên giải đấu", undefined, "warning");
        return;
      }
      const entry: TrophyEntry = {
        id: `trophy_${saveGuid}_${Date.now()}_${Math.random()
          .toString(36)
          .slice(2, 6)}`,
        saveGuid: saveGuid > 0 ? Math.trunc(saveGuid) : 0,
        seasonLabel: trophySeason.trim() || currentSeasonLabel,
        competitionName: comp,
        clubName: trophyClub.trim() || clubName || "CLB của bạn",
        tier: trophyTier,
        wonDate: trophyWonDate.trim() || gameDate || undefined,
        notes: trophyNotes.trim() || undefined,
      };
      persistStore((prev) => ({
        ...prev,
        trophies: [...prev.trophies, entry],
      }));
      setTrophyComp("");
      setTrophyNotes("");
      onToast?.(
        `Đã thêm danh hiệu ${entry.competitionName}`,
        `Mùa ${entry.seasonLabel} • ${entry.clubName}`,
        "success"
      );
    },
    [
      trophyComp,
      trophySeason,
      trophyClub,
      trophyTier,
      trophyWonDate,
      trophyNotes,
      saveGuid,
      currentSeasonLabel,
      clubName,
      gameDate,
      persistStore,
      onToast,
    ]
  );

  const handleDeleteTrophy = useCallback(
    (id: string) => {
      persistStore((prev) => ({
        ...prev,
        trophies: prev.trophies.filter((t) => t.id !== id),
      }));
      onToast?.("Đã xóa danh hiệu", undefined, "info");
    },
    [persistStore, onToast]
  );

  // --- Handlers: Save Diary ---
  const handleAddDiary = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      const title = diaryTitle.trim();
      if (!title) {
        onToast?.("Vui lòng nhập tiêu đề nhật ký", undefined, "warning");
        return;
      }
      const entry: SaveDiaryEntry = {
        id: `diary_${saveGuid}_${Date.now()}_${Math.random()
          .toString(36)
          .slice(2, 6)}`,
        saveGuid: saveGuid > 0 ? Math.trunc(saveGuid) : 0,
        gameDate:
          diaryDate.trim() || gameDate || new Date().toISOString().slice(0, 10),
        createdAt: new Date().toISOString(),
        title,
        category: diaryCategory,
        body: diaryBody.trim(),
      };
      persistStore((prev) => ({
        ...prev,
        diary: [...prev.diary, entry],
      }));
      setDiaryTitle("");
      setDiaryBody("");
      onToast?.("Đã lưu dòng nhật ký Save", entry.title, "success");
    },
    [
      diaryTitle,
      diaryCategory,
      diaryDate,
      diaryBody,
      saveGuid,
      gameDate,
      persistStore,
      onToast,
    ]
  );

  const handleDeleteDiary = useCallback(
    (id: string) => {
      persistStore((prev) => ({
        ...prev,
        diary: prev.diary.filter((d) => d.id !== id),
      }));
      onToast?.("Đã xóa mục nhật ký", undefined, "info");
    },
    [persistStore, onToast]
  );

  // --- Handlers: Challenges ---
  const handleLoadChallengeTemplate = useCallback(
    (template: ChallengeTemplate) => {
      const created = createChallengesFromTemplate(
        template,
        saveGuid,
        store.challenges
      );
      if (created.length === 0) {
        onToast?.(
          "Thử thách này đã có trong danh sách",
          template.title,
          "info"
        );
        return;
      }
      persistStore((prev) => ({
        ...prev,
        challenges: [...prev.challenges, ...created],
      }));
      onToast?.(
        `Đã nạp ${created.length} cột mốc thử thách`,
        template.title,
        "success"
      );
    },
    [saveGuid, store.challenges, persistStore, onToast]
  );

  const handleAddCustomChallenge = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      const title = customChalTitle.trim();
      if (!title) {
        onToast?.("Vui lòng nhập tên mục tiêu thử thách", undefined, "warning");
        return;
      }
      const item: SaveChallengeItem = {
        id: `chal_${saveGuid}_custom_${Date.now()}_${Math.random()
          .toString(36)
          .slice(2, 6)}`,
        saveGuid: saveGuid > 0 ? Math.trunc(saveGuid) : 0,
        templateId: "custom",
        title,
        description: customChalDesc.trim(),
        completed: false,
      };
      persistStore((prev) => ({
        ...prev,
        challenges: [...prev.challenges, item],
      }));
      setCustomChalTitle("");
      setCustomChalDesc("");
      onToast?.("Đã thêm thử thách tùy chỉnh", item.title, "success");
    },
    [customChalTitle, customChalDesc, saveGuid, persistStore, onToast]
  );

  const handleToggleChallenge = useCallback(
    (id: string) => {
      const doneDate = gameDate || new Date().toISOString().slice(0, 10);
      persistStore((prev) => ({
        ...prev,
        challenges: prev.challenges.map((c) => {
          if (c.id !== id) return c;
          const nextDone = !c.completed;
          return {
            ...c,
            completed: nextDone,
            completedDate: nextDone ? doneDate : undefined,
          };
        }),
      }));
    },
    [gameDate, persistStore]
  );

  const handleDeleteChallenge = useCallback(
    (id: string) => {
      persistStore((prev) => ({
        ...prev,
        challenges: prev.challenges.filter((c) => c.id !== id),
      }));
      onToast?.("Đã xóa mục tiêu thử thách", undefined, "info");
    },
    [persistStore, onToast]
  );

  // Filtered lists for rendering
  const displayedSeasons = useMemo(
    () => [...saveChronicle.seasons].reverse(),
    [saveChronicle.seasons]
  );

  const displayedTrophies = useMemo(() => {
    const list =
      trophyTierFilter === "all"
        ? saveChronicle.trophies
        : saveChronicle.trophies.filter((t) => t.tier === trophyTierFilter);
    return [...list].reverse();
  }, [saveChronicle.trophies, trophyTierFilter]);

  const displayedDiary = useMemo(() => {
    return [...saveChronicle.diary]
      .reverse()
      .filter((entry) => {
        if (diaryFilter !== "all" && entry.category !== diaryFilter) {
          return false;
        }
        if (diaryQuery.trim()) {
          return matchesQuery(
            `${entry.title} ${entry.body} ${entry.gameDate}`,
            diaryQuery
          );
        }
        return true;
      });
  }, [saveChronicle.diary, diaryFilter, diaryQuery]);

  const inputCls =
    "w-full surface-well rounded-xl px-3.5 py-2.5 text-[12.5px] ink-primary placeholder:ink-muted focus:outline-none";

  return (
    <div className="space-y-6 animate-enter pb-10">
      {/* ================================================================= */}
      {/* HERO HEADER & SUMMARY KPIs                                        */}
      {/* ================================================================= */}
      <div className="surface-hero rounded-3xl p-6">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11.5px] font-semibold bg-accent-soft text-accent">
                <ScrollText className="w-3.5 h-3.5" />
                Career Chronicle
              </span>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11.5px] font-semibold surface-elevated ink-secondary tabular-nums">
                <Calendar className="w-3.5 h-3.5" />
                Mùa {currentSeasonLabel}
              </span>
              {!connected && (
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11.5px] font-semibold ${
                    dark
                      ? "bg-amber-400/16 text-amber-300"
                      : "bg-amber-500/15 text-amber-700"
                  }`}
                >
                  <WifiOff className="w-3.5 h-3.5" />
                  Chế độ ngoại tuyến (vẫn xem & ghi lưu trữ)
                </span>
              )}
            </div>
            <h1 className="text-[15.5px] font-bold tracking-tight ink-primary">
              Biên Niên Sử Sự Nghiệp & Phòng Truyền Thống
            </h1>
            <p className="text-[12.5px] ink-secondary">
              {clubName ? (
                <>
                  CLB hiện tại:{" "}
                  <span className="font-semibold ink-primary">{clubName}</span>
                  {managerName && (
                    <>
                      {" "}
                      • HLV{" "}
                      <span className="font-semibold ink-primary">
                        {managerName}
                      </span>
                    </>
                  )}
                  {saveGuid > 0 && (
                    <span className="ink-muted tabular-nums">
                      {" "}
                      • Save #{saveGuid}
                    </span>
                  )}
                </>
              ) : (
                "Lưu giữ hành trình các mùa giải, cúp vô địch, nhật ký save, thử thách FM và xuất thẻ PNG chia sẻ."
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => setShowPlayerCardStudio((v) => !v)}
              className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-[12.5px] font-semibold cursor-pointer ${
                showPlayerCardStudio ? "btn-primary" : "btn-tonal"
              }`}
            >
              <ImageIcon className="w-4 h-4" />
              Xuất thẻ cầu thủ PNG
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab("seasons");
                handleCaptureSeason();
              }}
              className="btn-primary inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-[12.5px] cursor-pointer"
            >
              <Camera className="w-4 h-4" />
              Chụp tổng kết mùa hiện tại
            </button>
          </div>
        </div>

        {/* 4 Summary KPI Tiles */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mt-5">
          <div className="surface-well rounded-2xl p-3.5">
            <div className="flex items-center justify-between text-[11.5px] ink-muted font-medium">
              <span>Mùa giải đã lưu</span>
              <TrendingUp className="w-3.5 h-3.5 text-accent" />
            </div>
            <div className="mt-1.5 flex items-baseline gap-2">
              <span className="text-[19px] font-bold ink-primary tabular-nums">
                {metrics.seasonCount}
              </span>
              {metrics.seasonCount >= 2 && (
                <span
                  className={`text-[11.5px] font-semibold tabular-nums ${
                    metrics.deltaCa >= 0
                      ? dark
                        ? "text-emerald-300"
                        : "text-emerald-700"
                      : dark
                      ? "text-rose-300"
                      : "text-rose-700"
                  }`}
                >
                  {metrics.deltaCa >= 0 ? "+" : ""}
                  {metrics.deltaCa.toFixed(1)} CA
                </span>
              )}
            </div>
          </div>

          <div className="surface-well rounded-2xl p-3.5">
            <div className="flex items-center justify-between text-[11.5px] ink-muted font-medium">
              <span>Tổng danh hiệu</span>
              <Trophy className="w-3.5 h-3.5 text-amber-400" />
            </div>
            <div className="mt-1.5 flex items-baseline gap-2">
              <span className="text-[19px] font-bold ink-primary tabular-nums">
                {metrics.trophyCount}
              </span>
              {metrics.trophyTotalsByTier.continental > 0 && (
                <span className="text-[11.5px] font-semibold text-amber-400 tabular-nums">
                  {metrics.trophyTotalsByTier.continental} Châu lục
                </span>
              )}
            </div>
          </div>

          <div className="surface-well rounded-2xl p-3.5">
            <div className="flex items-center justify-between text-[11.5px] ink-muted font-medium">
              <span>Nhật ký Save</span>
              <BookOpen className="w-3.5 h-3.5 text-sky-400" />
            </div>
            <div className="mt-1.5 flex items-baseline gap-2">
              <span className="text-[19px] font-bold ink-primary tabular-nums">
                {saveChronicle.diary.length}
              </span>
              <span className="text-[11.5px] ink-muted">câu chuyện</span>
            </div>
          </div>

          <div className="surface-well rounded-2xl p-3.5">
            <div className="flex items-center justify-between text-[11.5px] ink-muted font-medium">
              <span>Tiến độ Thử thách</span>
              <Target className="w-3.5 h-3.5 text-violet-400" />
            </div>
            <div className="mt-1.5 flex items-baseline gap-2">
              <span className="text-[19px] font-bold ink-primary tabular-nums">
                {metrics.challengesCompleted}/{metrics.challengesTotal}
              </span>
              <span className="text-[11.5px] font-semibold text-accent tabular-nums">
                {metrics.challengeCompletionPct}%
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* ================================================================= */}
      {/* QUICK PLAYER SHARE CARD PNG STUDIO (Collapsible Drawer Card)      */}
      {/* ================================================================= */}
      {showPlayerCardStudio && (
        <div className="surface-card rounded-3xl p-5 animate-enter space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-accent-soft text-accent flex items-center justify-center">
                <ImageIcon className="w-4.5 h-4.5" />
              </div>
              <div>
                <h2 className="text-[13.5px] font-bold ink-primary">
                  Studio Xuất Thẻ Cầu Thủ PNG (2x Retina)
                </h2>
                <p className="text-[11.5px] ink-secondary">
                  Chọn cầu thủ từ đội hình hiện tại, xem trước thông số và tải thẻ đồ họa sắc nét.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowPlayerCardStudio(false)}
              className="btn-ghost p-2 rounded-xl cursor-pointer"
              aria-label="Đóng Studio thẻ cầu thủ"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {sortedSquad.length === 0 ? (
            <div className="surface-well rounded-2xl p-6 text-center space-y-1.5">
              <Users className="w-7 h-7 ink-muted mx-auto" />
              <p className="text-[12.5px] font-semibold ink-primary">
                Chưa có dữ liệu đội hình trực tiếp
              </p>
              <p className="text-[11.5px] ink-secondary">
                Hãy kết nối FM27 đang chạy để chọn cầu thủ và xuất thẻ chia sẻ PNG.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
              {/* Picker & Options */}
              <div className="lg:col-span-5 space-y-3">
                <div>
                  <label className="block text-[11.5px] font-semibold ink-secondary mb-1.5">
                    Chọn cầu thủ trong đội hình ({sortedSquad.length})
                  </label>
                  <select
                    value={selectedPlayerKey}
                    onChange={(e) => setSelectedPlayerKey(e.target.value)}
                    className={inputCls}
                  >
                    {sortedSquad.map((p) => {
                      const key = p.refKey || String(p.uid);
                      return (
                        <option key={key} value={key}>
                          {p.name} — {p.position || "?"} (CA {p.ca} / PA {p.pa})
                        </option>
                      );
                    })}
                  </select>
                </div>

                <div>
                  <label className="block text-[11.5px] font-semibold ink-secondary mb-1.5">
                    Màu viền phát sáng (Accent)
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {CARD_ACCENT_SWATCHES.map((sw) => {
                      const active = playerCardAccent === sw.hex;
                      return (
                        <button
                          key={sw.id}
                          type="button"
                          onClick={() => setPlayerCardAccent(sw.hex)}
                          className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl text-[11.5px] font-semibold cursor-pointer transition-all ${
                            active
                              ? "surface-elevated ink-primary ring-2 ring-offset-0"
                              : "surface-well ink-secondary hover:ink-primary"
                          }`}
                          style={
                            active
                              ? { boxShadow: `0 0 0 2px ${sw.hex}` }
                              : undefined
                          }
                        >
                          <span
                            className="w-3 h-3 rounded-full"
                            style={{ backgroundColor: sw.hex }}
                          />
                          {sw.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <button
                  type="button"
                  disabled={!selectedPlayer || exportingPlayerCard}
                  onClick={handleExportPlayerPng}
                  className="btn-primary w-full inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl text-[12.5px] cursor-pointer disabled:opacity-50"
                >
                  <Download className="w-4 h-4" />
                  {exportingPlayerCard
                    ? "Đang dựng ảnh PNG 2x..."
                    : "Tải thẻ cầu thủ PNG"}
                </button>
              </div>

              {/* Live Preview Card */}
              {selectedPlayer && (
                <div
                  className="lg:col-span-7 rounded-2xl p-5 text-slate-100 relative overflow-hidden flex flex-col justify-between"
                  style={{
                    background:
                      "linear-gradient(135deg, #090c12 0%, #121826 55%, #0a0e17 100%)",
                    boxShadow: `inset 0 0 0 1.5px ${playerCardAccent}88, 0 14px 36px -14px rgba(0,0,0,0.65)`,
                  }}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5 mb-2">
                        <span
                          className="px-2.5 py-0.5 rounded-lg text-[11px] font-extrabold uppercase tracking-wide"
                          style={{
                            backgroundColor: `${playerCardAccent}2a`,
                            color: playerCardAccent,
                          }}
                        >
                          {selectedPlayer.position || "PLAYER"}
                        </span>
                        {selectedPlayer.isNewgen && (
                          <span className="px-2 py-0.5 rounded-lg text-[11px] font-bold bg-amber-400/20 text-amber-300">
                            ★ NEWGEN
                          </span>
                        )}
                      </div>
                      <h3 className="text-[17px] font-extrabold tracking-tight text-white">
                        {selectedPlayer.name}
                      </h3>
                      <p className="text-[11.5px] text-slate-400 mt-0.5">
                        {[
                          clubName,
                          selectedPlayer.age
                            ? `${selectedPlayer.age} tuổi`
                            : null,
                          selectedPlayer.nationality,
                        ]
                          .filter(Boolean)
                          .join("  •  ")}
                      </p>
                    </div>
                    <div className="rounded-xl px-3.5 py-2 bg-white/5 text-center shrink-0">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        Headroom
                      </div>
                      <div
                        className="text-[17px] font-extrabold tabular-nums"
                        style={{ color: playerCardAccent }}
                      >
                        +{Math.max(0, selectedPlayer.pa - selectedPlayer.ca)}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 mt-4">
                    <div className="rounded-xl bg-white/5 px-3 py-2">
                      <div className="text-[10px] font-semibold uppercase text-slate-400">
                        CA
                      </div>
                      <div
                        className="text-[15px] font-extrabold tabular-nums"
                        style={{ color: playerCardAccent }}
                      >
                        {selectedPlayer.ca}
                      </div>
                    </div>
                    <div className="rounded-xl bg-white/5 px-3 py-2">
                      <div className="text-[10px] font-semibold uppercase text-slate-400">
                        PA
                      </div>
                      <div className="text-[15px] font-extrabold tabular-nums text-amber-300">
                        {selectedPlayer.pa}
                      </div>
                    </div>
                    <div className="rounded-xl bg-white/5 px-3 py-2">
                      <div className="text-[10px] font-semibold uppercase text-slate-400">
                        Giá trị
                      </div>
                      <div className="text-[11.5px] font-bold text-slate-100 truncate mt-1">
                        {selectedPlayer.value || "—"}
                      </div>
                    </div>
                    <div className="rounded-xl bg-white/5 px-3 py-2">
                      <div className="text-[10px] font-semibold uppercase text-slate-400">
                        Mức lương
                      </div>
                      <div className="text-[11.5px] font-bold text-slate-100 truncate mt-1 tabular-nums">
                        {formatWageByPeriod(
                          selectedPlayer.wage,
                          currencySymbol,
                          wagePeriod
                        ) ??
                          (typeof selectedPlayer.wage === "string"
                            ? selectedPlayer.wage
                            : "—")}
                      </div>
                    </div>
                  </div>

                  <div className="mt-3 pt-2.5 flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    <span style={{ color: playerCardAccent }}>
                      FM27 STUDIO • SHARE CARD PREVIEW
                    </span>
                    <span>1840 × 1120 PNG</span>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* 4 SUB-TABS SEGMENTED BAR                                          */}
      {/* ================================================================= */}
      <div className="surface-card rounded-2xl p-1.5 inline-flex flex-wrap gap-1">
        {(
          [
            {
              id: "seasons" as const,
              label: "Lưu trữ Mùa giải",
              count: saveChronicle.seasons.length,
              icon: TrendingUp,
            },
            {
              id: "trophies" as const,
              label: "Phòng Truyền thống",
              count: saveChronicle.trophies.length,
              icon: Trophy,
            },
            {
              id: "diary" as const,
              label: "Nhật ký Save",
              count: saveChronicle.diary.length,
              icon: BookOpen,
            },
            {
              id: "challenges" as const,
              label: "Thử thách",
              count: saveChronicle.challenges.length,
              icon: Target,
            },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-[12.5px] font-semibold cursor-pointer transition-all ${
                active
                  ? "bg-accent text-[var(--accent-fg)]"
                  : "btn-ghost ink-secondary"
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{tab.label}</span>
              <span
                className={`px-1.5 py-0.5 rounded-md text-[11px] font-bold tabular-nums ${
                  active
                    ? "bg-black/15"
                    : "surface-elevated ink-secondary"
                }`}
              >
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* ================================================================= */}
      {/* TAB 1: LƯU TRỮ MÙA GIẢI (SEASON ARCHIVE)                          */}
      {/* ================================================================= */}
      {activeTab === "seasons" && (
        <div className="space-y-5 animate-enter">
          {/* Quick Live Snapshot Capture Panel */}
          <div className="surface-card rounded-3xl p-5 space-y-4">
            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
              <div>
                <h2 className="text-[13.5px] font-bold ink-primary flex items-center gap-2">
                  <Camera className="w-4.5 h-4.5 text-accent" />
                  Chụp Tổng Kết Mùa Hiện Tại ({currentSeasonLabel})
                </h2>
                <p className="text-[11.5px] ink-secondary mt-0.5">
                  Tự động ghi nhận Avg CA, Avg PA, tuổi trung bình, quỹ lương, số dư CLB và Top 5 ngôi sao đội hình.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[11.5px] font-semibold tabular-nums">
                <span className="surface-well px-2.5 py-1 rounded-lg ink-secondary">
                  Đội hình: <strong className="ink-primary">{liveSquadPreview.count}</strong>
                </span>
                <span className="surface-well px-2.5 py-1 rounded-lg ink-secondary">
                  Avg CA: <strong className="text-accent">{liveSquadPreview.avgCa.toFixed(1)}</strong>
                </span>
                <span className="surface-well px-2.5 py-1 rounded-lg ink-secondary">
                  Avg PA: <strong className="ink-primary">{liveSquadPreview.avgPa.toFixed(1)}</strong>
                </span>
                {typeof clubBalance === "number" && (
                  <span className="surface-well px-2.5 py-1 rounded-lg ink-secondary">
                    Số dư:{" "}
                    <strong className="ink-primary">
                      {formatMoney(clubBalance, currencySymbol)}
                    </strong>
                  </span>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
              <div className="md:col-span-3">
                <input
                  type="text"
                  value={captureLeaguePos}
                  onChange={(e) => setCaptureLeaguePos(e.target.value)}
                  placeholder="Thứ hạng (VD: #1 Vô địch, Top 4)"
                  className={inputCls}
                />
              </div>
              <div className="md:col-span-6">
                <input
                  type="text"
                  value={captureNotes}
                  onChange={(e) => setCaptureNotes(e.target.value)}
                  placeholder="Ghi chú dấu ấn mùa giải (VD: Lên ngôi bằng đội hình U23...)"
                  className={inputCls}
                />
              </div>
              <div className="md:col-span-3">
                <button
                  type="button"
                  onClick={handleCaptureSeason}
                  className="btn-primary w-full h-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-[12.5px] cursor-pointer"
                >
                  <Camera className="w-4 h-4" />
                  Chụp tổng kết mùa
                </button>
              </div>
            </div>
          </div>

          {/* Multi-Season Evolution SVG Chart */}
          {metrics.seasonPoints.length > 0 && (
            <div className="surface-card rounded-3xl p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div>
                  <h3 className="text-[12.5px] font-bold ink-primary flex items-center gap-2">
                    <TrendingUp className="w-4 h-4 text-accent" />
                    Biểu đồ Tiến hóa Đa Mùa Giải (Avg CA & Số dư CLB)
                  </h3>
                  <p className="text-[11.5px] ink-secondary mt-0.5">
                    Theo dõi sức mạnh đội hình và quy mô tài chính từ{" "}
                    <span className="font-semibold ink-primary">
                      {metrics.firstSeasonLabel}
                    </span>{" "}
                    đến{" "}
                    <span className="font-semibold ink-primary">
                      {metrics.latestSeasonLabel}
                    </span>
                    .
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-3 text-[11.5px] font-semibold">
                  <span className="inline-flex items-center gap-1.5 ink-secondary">
                    <span className="w-3 h-1 rounded-full bg-emerald-400" />
                    Avg CA (Đỉnh {metrics.peakAvgCa.toFixed(1)})
                  </span>
                  <span className="inline-flex items-center gap-1.5 ink-secondary">
                    <span className="w-3 h-0.5 border-t-2 border-dashed border-amber-400" />
                    Số dư CLB
                    {metrics.deltaBalance !== null && metrics.seasonCount >= 2 && (
                      <span
                        className={`tabular-nums ${
                          metrics.deltaBalance >= 0
                            ? "text-amber-400"
                            : "text-rose-400"
                        }`}
                      >
                        ({metrics.deltaBalance >= 0 ? "+" : ""}
                        {formatMoney(metrics.deltaBalance, currencySymbol)})
                      </span>
                    )}
                  </span>
                </div>
              </div>

              <MultiSeasonEvolutionChart
                points={metrics.seasonPoints}
                currencySymbol={currencySymbol}
                dark={dark}
              />
            </div>
          )}

          {/* Archived Season Cards */}
          {displayedSeasons.length === 0 ? (
            <div className="surface-card rounded-3xl p-10 text-center space-y-2">
              <Camera className="w-8 h-8 ink-muted mx-auto" />
              <h3 className="text-[13.5px] font-bold ink-primary">
                {loaded
                  ? "Chưa có mùa giải nào được lưu trữ"
                  : "Đang tải dữ liệu Biên niên sử..."}
              </h3>
              <p className="text-[12.5px] ink-secondary max-w-md mx-auto">
                Nhấn{" "}
                <strong className="ink-primary">
                  Chụp tổng kết mùa hiện tại
                </strong>{" "}
                ở cuối mỗi mùa giải để xây dựng biểu đồ tiến hóa sự nghiệp và xuất poster PNG.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
              {displayedSeasons.map((season) => {
                const seasonTrophies = saveChronicle.trophies.filter(
                  (t) => t.seasonLabel === season.seasonLabel
                );
                const wageFormatted =
                  typeof season.totalWeeklyWage === "number" &&
                  season.totalWeeklyWage > 0
                    ? formatWageByPeriod(
                        season.totalWeeklyWage,
                        currencySymbol,
                        wagePeriod
                      )
                    : null;

                return (
                  <div
                    key={season.id}
                    className="surface-card rounded-3xl p-5 flex flex-col justify-between gap-4"
                  >
                    <div className="space-y-3.5">
                      {/* Card Top */}
                      <div className="flex items-start justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="px-2.5 py-0.5 rounded-lg text-[11.5px] font-extrabold bg-accent-soft text-accent tabular-nums">
                              Mùa {season.seasonLabel}
                            </span>
                            {season.leaguePosition && (
                              <span
                                className={`px-2.5 py-0.5 rounded-lg text-[11.5px] font-bold ${
                                  dark
                                    ? "bg-amber-400/18 text-amber-300"
                                    : "bg-amber-500/15 text-amber-700"
                                }`}
                              >
                                {season.leaguePosition}
                              </span>
                            )}
                            {season.capturedDate && (
                              <span className="text-[11.5px] ink-muted tabular-nums">
                                {season.capturedDate}
                              </span>
                            )}
                          </div>
                          <h3 className="text-[15px] font-bold ink-primary">
                            {season.clubName}
                          </h3>
                          <p className="text-[11.5px] ink-secondary">
                            {season.managerName
                              ? `HLV ${season.managerName} • `
                              : ""}
                            {season.squadCount} cầu thủ
                            {wageFormatted ? ` • Quỹ lương ${wageFormatted}` : ""}
                          </p>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            disabled={exportingSeasonId === season.id}
                            onClick={() => handleExportSeasonPng(season)}
                            className="btn-tonal inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11.5px] font-semibold cursor-pointer"
                            title="Xuất thẻ tổng kết mùa giải PNG"
                          >
                            <Download className="w-3.5 h-3.5 text-accent" />
                            {exportingSeasonId === season.id
                              ? "Đang xuất..."
                              : "Xuất thẻ PNG mùa giải"}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteSeason(season.id)}
                            className="btn-ghost p-1.5 rounded-xl hover:text-rose-400 cursor-pointer"
                            title="Xóa bản lưu mùa giải"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      {/* 4 Mini Metrics */}
                      <div className="grid grid-cols-4 gap-2">
                        <div className="surface-well rounded-xl p-2.5 text-center">
                          <div className="text-[10px] font-semibold uppercase ink-muted">
                            Avg CA
                          </div>
                          <div className="text-[13.5px] font-extrabold text-accent tabular-nums mt-0.5">
                            {season.avgCa.toFixed(1)}
                          </div>
                        </div>
                        <div className="surface-well rounded-xl p-2.5 text-center">
                          <div className="text-[10px] font-semibold uppercase ink-muted">
                            Avg PA
                          </div>
                          <div className="text-[13.5px] font-extrabold ink-primary tabular-nums mt-0.5">
                            {season.avgPa.toFixed(1)}
                          </div>
                        </div>
                        <div className="surface-well rounded-xl p-2.5 text-center">
                          <div className="text-[10px] font-semibold uppercase ink-muted">
                            Avg Tuổi
                          </div>
                          <div className="text-[13.5px] font-extrabold ink-primary tabular-nums mt-0.5">
                            {season.avgAge.toFixed(1)}
                          </div>
                        </div>
                        <div className="surface-well rounded-xl p-2.5 text-center">
                          <div className="text-[10px] font-semibold uppercase ink-muted">
                            Số dư
                          </div>
                          <div className="text-[12.5px] font-extrabold ink-primary tabular-nums mt-1 truncate">
                            {typeof season.clubBalance === "number"
                              ? formatMoney(season.clubBalance, currencySymbol)
                              : "—"}
                          </div>
                        </div>
                      </div>

                      {/* Matched Trophies Pills */}
                      {seasonTrophies.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {seasonTrophies.map((t) => {
                            const meta = getTierMeta(t.tier);
                            return (
                              <span
                                key={t.id}
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11.5px] font-semibold ${
                                  dark ? meta.darkCls : meta.lightCls
                                }`}
                              >
                                <Trophy className="w-3 h-3" />
                                {t.competitionName}
                              </span>
                            );
                          })}
                        </div>
                      )}

                      {/* Top 5 Squad Stars */}
                      <div className="space-y-1.5">
                        <div className="text-[11px] font-bold uppercase tracking-wider ink-muted flex items-center gap-1.5">
                          <Star className="w-3.5 h-3.5 text-amber-400" />
                          Top 5 Ngôi sao đội hình
                        </div>
                        {season.topPlayers.length === 0 ? (
                          <p className="text-[11.5px] ink-muted surface-well rounded-xl px-3 py-2">
                            Không có danh sách cầu thủ trong bản chụp này.
                          </p>
                        ) : (
                          <div className="rounded-2xl overflow-hidden surface-well">
                            {season.topPlayers.slice(0, 5).map((p, idx) => (
                              <div
                                key={`${season.id}_${p.uid}_${idx}`}
                                className="flex items-center justify-between gap-2 px-3 py-2 text-[11.5px] row-zebra"
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  <span
                                    className={`w-5 text-center font-extrabold tabular-nums ${
                                      idx === 0
                                        ? "text-amber-400"
                                        : "ink-muted"
                                    }`}
                                  >
                                    #{idx + 1}
                                  </span>
                                  <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-accent-soft text-accent shrink-0">
                                    {p.position}
                                  </span>
                                  <span className="font-semibold ink-primary truncate">
                                    {p.name}
                                  </span>
                                  {p.age && (
                                    <span className="ink-muted tabular-nums shrink-0">
                                      ({p.age})
                                    </span>
                                  )}
                                </div>
                                <div className="flex items-center gap-2 shrink-0 tabular-nums font-mono-code">
                                  <span className="font-bold text-accent">
                                    CA {p.ca}
                                  </span>
                                  <span className="ink-secondary">
                                    PA {p.pa}
                                  </span>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      {season.notes && (
                        <div className="surface-well rounded-xl px-3.5 py-2.5 text-[11.5px] ink-secondary italic">
                          “{season.notes}”
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 2: PHÒNG TRUYỀN THỐNG (TROPHY CABINET)                        */}
      {/* ================================================================= */}
      {activeTab === "trophies" && (
        <div className="space-y-5 animate-enter">
          {/* KPI Trophy Shelf Grouped by Tier */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            {TROPHY_TIERS.map((meta) => {
              const Icon = meta.icon;
              const count = metrics.trophyTotalsByTier[meta.tier] ?? 0;
              const active = trophyTierFilter === meta.tier;
              return (
                <button
                  key={meta.tier}
                  type="button"
                  onClick={() =>
                    setTrophyTierFilter((prev) =>
                      prev === meta.tier ? "all" : meta.tier
                    )
                  }
                  className={`rounded-2xl p-4 text-left cursor-pointer transition-all ${
                    active
                      ? "bg-accent text-[var(--accent-fg)]"
                      : "surface-card-interactive"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className={`w-8 h-8 rounded-xl flex items-center justify-center ${
                        active
                          ? "bg-black/15"
                          : dark
                          ? meta.darkCls
                          : meta.lightCls
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                    </span>
                    <span className="text-[19px] font-extrabold tabular-nums">
                      {count}
                    </span>
                  </div>
                  <div
                    className={`mt-2.5 text-[11.5px] font-semibold truncate ${
                      active ? "" : "ink-secondary"
                    }`}
                  >
                    {meta.shortLabel}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Add New Trophy Form */}
          <form
            onSubmit={handleAddTrophy}
            className="surface-card rounded-3xl p-5 space-y-4"
          >
            <h2 className="text-[13.5px] font-bold ink-primary flex items-center gap-2">
              <Plus className="w-4.5 h-4.5 text-accent" />
              Ghi danh Danh hiệu Mới vào Phòng Truyền thống
            </h2>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
              <div className="md:col-span-4">
                <label className="block text-[11.5px] font-semibold ink-secondary mb-1">
                  Tên giải đấu *
                </label>
                <input
                  type="text"
                  value={trophyComp}
                  onChange={(e) => setTrophyComp(e.target.value)}
                  placeholder="VD: UEFA Champions League, Premier League"
                  className={inputCls}
                />
              </div>

              <div className="md:col-span-2">
                <label className="block text-[11.5px] font-semibold ink-secondary mb-1">
                  Mùa giải
                </label>
                <input
                  type="text"
                  value={trophySeason}
                  onChange={(e) => setTrophySeason(e.target.value)}
                  placeholder={currentSeasonLabel}
                  className={inputCls}
                />
              </div>

              <div className="md:col-span-3">
                <label className="block text-[11.5px] font-semibold ink-secondary mb-1">
                  Hạng mục cúp
                </label>
                <select
                  value={trophyTier}
                  onChange={(e) =>
                    setTrophyTier(e.target.value as TrophyEntry["tier"])
                  }
                  className={inputCls}
                >
                  {TROPHY_TIERS.map((t) => (
                    <option key={t.tier} value={t.tier}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-3">
                <label className="block text-[11.5px] font-semibold ink-secondary mb-1">
                  CLB / ĐTQG
                </label>
                <input
                  type="text"
                  value={trophyClub}
                  onChange={(e) => setTrophyClub(e.target.value)}
                  placeholder={clubName || "Tên CLB"}
                  className={inputCls}
                />
              </div>

              <div className="md:col-span-3">
                <label className="block text-[11.5px] font-semibold ink-secondary mb-1">
                  Ngày đăng quang
                </label>
                <input
                  type="text"
                  value={trophyWonDate}
                  onChange={(e) => setTrophyWonDate(e.target.value)}
                  placeholder="YYYY-MM-DD"
                  className={inputCls}
                />
              </div>

              <div className="md:col-span-6">
                <label className="block text-[11.5px] font-semibold ink-secondary mb-1">
                  Ghi chú trận chung kết / dấu ấn
                </label>
                <input
                  type="text"
                  value={trophyNotes}
                  onChange={(e) => setTrophyNotes(e.target.value)}
                  placeholder="VD: Thắng 3-1 trên sân Wembley, bàn quyết định phút 89"
                  className={inputCls}
                />
              </div>

              <div className="md:col-span-3 flex items-end">
                <button
                  type="submit"
                  className="btn-primary w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-[12.5px] cursor-pointer"
                >
                  <Trophy className="w-4 h-4" />
                  Thêm danh hiệu
                </button>
              </div>
            </div>
          </form>

          {/* Trophy Shelf List */}
          <div className="space-y-3">
            {trophyTierFilter !== "all" && (
              <div className="flex items-center justify-between surface-well rounded-2xl px-4 py-2.5 text-[11.5px]">
                <span className="ink-secondary">
                  Đang lọc theo hạng mục:{" "}
                  <strong className="ink-primary">
                    {getTierMeta(trophyTierFilter).label}
                  </strong>
                </span>
                <button
                  type="button"
                  onClick={() => setTrophyTierFilter("all")}
                  className="text-accent font-semibold cursor-pointer"
                >
                  Hiện tất cả
                </button>
              </div>
            )}

            {displayedTrophies.length === 0 ? (
              <div className="surface-card rounded-3xl p-10 text-center space-y-2">
                <Trophy className="w-8 h-8 ink-muted mx-auto" />
                <h3 className="text-[13.5px] font-bold ink-primary">
                  Tủ cúp đang chờ chiếc cúp đầu tiên
                </h3>
                <p className="text-[12.5px] ink-secondary">
                  Ghi lại mọi danh hiệu từ Cúp Quốc gia, VĐQG đến Champions League và World Cup.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
                {displayedTrophies.map((t) => {
                  const meta = getTierMeta(t.tier);
                  const Icon = meta.icon;
                  return (
                    <div
                      key={t.id}
                      className="surface-card rounded-2xl p-4 flex items-start justify-between gap-3"
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <div
                          className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                            dark ? meta.darkCls : meta.lightCls
                          }`}
                        >
                          <Icon className="w-5 h-5" />
                        </div>
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                                dark ? meta.darkCls : meta.lightCls
                              }`}
                            >
                              {meta.shortLabel}
                            </span>
                            <span className="text-[11.5px] font-bold ink-secondary tabular-nums">
                              {t.seasonLabel}
                            </span>
                          </div>
                          <h4 className="text-[12.5px] font-bold ink-primary truncate">
                            {t.competitionName}
                          </h4>
                          <p className="text-[11.5px] ink-secondary">
                            {t.clubName}
                            {t.wonDate ? ` • ${t.wonDate}` : ""}
                          </p>
                          {t.notes && (
                            <p className="text-[11.5px] ink-muted italic pt-0.5">
                              {t.notes}
                            </p>
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteTrophy(t.id)}
                        className="btn-ghost p-1.5 rounded-xl hover:text-rose-400 shrink-0 cursor-pointer"
                        title="Xóa danh hiệu"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 3: NHẬT KÝ SAVE (SAVE DIARY)                                  */}
      {/* ================================================================= */}
      {activeTab === "diary" && (
        <div className="space-y-5 animate-enter">
          {/* Add Diary Entry Form */}
          <form
            onSubmit={handleAddDiary}
            className="surface-card rounded-3xl p-5 space-y-4"
          >
            <h2 className="text-[13.5px] font-bold ink-primary flex items-center gap-2">
              <BookOpen className="w-4.5 h-4.5 text-accent" />
              Viết Dòng Nhật Ký Save Mới
            </h2>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
              <div className="md:col-span-5">
                <label className="block text-[11.5px] font-semibold ink-secondary mb-1">
                  Tiêu đề câu chuyện *
                </label>
                <input
                  type="text"
                  value={diaryTitle}
                  onChange={(e) => setDiaryTitle(e.target.value)}
                  placeholder="VD: Chiêu mộ Wonderkid Brazil PA 192 với giá £12M"
                  className={inputCls}
                />
              </div>

              <div className="md:col-span-4">
                <label className="block text-[11.5px] font-semibold ink-secondary mb-1">
                  Chuyên mục
                </label>
                <select
                  value={diaryCategory}
                  onChange={(e) =>
                    setDiaryCategory(e.target.value as SaveDiaryEntry["category"])
                  }
                  className={inputCls}
                >
                  {DIARY_CATEGORIES.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-3">
                <label className="block text-[11.5px] font-semibold ink-secondary mb-1">
                  Ngày trong game
                </label>
                <input
                  type="text"
                  value={diaryDate}
                  onChange={(e) => setDiaryDate(e.target.value)}
                  placeholder={gameDate || "YYYY-MM-DD"}
                  className={inputCls}
                />
              </div>

              <div className="md:col-span-9">
                <textarea
                  rows={2}
                  value={diaryBody}
                  onChange={(e) => setDiaryBody(e.target.value)}
                  placeholder="Ghi lại diễn biến trận đấu, điều chỉnh chiến thuật, lứa cầu thủ trẻ mới hoặc lý do chuyển nhượng..."
                  className={`${inputCls} resize-none`}
                />
              </div>

              <div className="md:col-span-3 flex items-end">
                <button
                  type="submit"
                  className="btn-primary w-full inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl text-[12.5px] cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  Lưu nhật ký
                </button>
              </div>
            </div>
          </form>

          {/* Filter & Search Bar */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setDiaryFilter("all")}
                className={`px-3 py-1.5 rounded-xl text-[11.5px] font-semibold cursor-pointer ${
                  diaryFilter === "all"
                    ? "bg-accent text-[var(--accent-fg)]"
                    : "surface-card ink-secondary hover:ink-primary"
                }`}
              >
                Tất cả ({saveChronicle.diary.length})
              </button>
              {DIARY_CATEGORIES.map((cat) => {
                const active = diaryFilter === cat.id;
                const count = saveChronicle.diary.filter(
                  (d) => d.category === cat.id
                ).length;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setDiaryFilter(cat.id)}
                    className={`px-3 py-1.5 rounded-xl text-[11.5px] font-semibold cursor-pointer ${
                      active
                        ? "bg-accent text-[var(--accent-fg)]"
                        : "surface-card ink-secondary hover:ink-primary"
                    }`}
                  >
                    {cat.label} ({count})
                  </button>
                );
              })}
            </div>

            <div className="relative w-full md:w-64">
              <Search className="w-4 h-4 ink-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={diaryQuery}
                onChange={(e) => setDiaryQuery(e.target.value)}
                placeholder="Tìm trong nhật ký..."
                className="w-full surface-card rounded-xl pl-9 pr-3 py-2 text-[11.5px] ink-primary placeholder:ink-muted focus:outline-none"
              />
            </div>
          </div>

          {/* Vertical Story Timeline */}
          {displayedDiary.length === 0 ? (
            <div className="surface-card rounded-3xl p-10 text-center space-y-2">
              <ScrollText className="w-8 h-8 ink-muted mx-auto" />
              <h3 className="text-[13.5px] font-bold ink-primary">
                Chưa có dòng nhật ký nào phù hợp
              </h3>
              <p className="text-[12.5px] ink-secondary">
                Lưu lại những trận ngược dòng kinh điển, thương vụ bom tấn và thế hệ vàng từ học viện.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {displayedDiary.map((entry) => {
                const meta = getDiaryCategoryMeta(entry.category);
                const Icon = meta.icon;
                return (
                  <div
                    key={entry.id}
                    className="surface-card rounded-2xl p-4 flex items-start justify-between gap-4"
                  >
                    <div className="flex items-start gap-3.5 min-w-0">
                      <div
                        className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${
                          dark ? meta.darkCls : meta.lightCls
                        }`}
                      >
                        <Icon className="w-4.5 h-4.5" />
                      </div>
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`px-2 py-0.5 rounded-md text-[11px] font-bold ${
                              dark ? meta.darkCls : meta.lightCls
                            }`}
                          >
                            {meta.label}
                          </span>
                          <span className="text-[11.5px] font-semibold ink-muted tabular-nums">
                            {entry.gameDate || "Chưa rõ ngày"}
                          </span>
                        </div>
                        <h4 className="text-[12.5px] font-bold ink-primary">
                          {entry.title}
                        </h4>
                        {entry.body && (
                          <p className="text-[12.5px] ink-secondary whitespace-pre-line leading-relaxed">
                            {entry.body}
                          </p>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteDiary(entry.id)}
                      className="btn-ghost p-1.5 rounded-xl hover:text-rose-400 shrink-0 cursor-pointer"
                      title="Xóa dòng nhật ký"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 4: THỬ THÁCH (CHALLENGE TRACKER)                              */}
      {/* ================================================================= */}
      {activeTab === "challenges" && (
        <div className="space-y-5 animate-enter">
          {/* Progress Overview Card */}
          <div className="surface-card rounded-3xl p-5 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-[13.5px] font-bold ink-primary flex items-center gap-2">
                  <Flame className="w-4.5 h-4.5 text-amber-400" />
                  Tiến độ Chinh phục Thử thách Save
                </h2>
                <p className="text-[11.5px] ink-secondary mt-0.5">
                  Hoàn thành{" "}
                  <strong className="ink-primary tabular-nums">
                    {metrics.challengesCompleted}/{metrics.challengesTotal}
                  </strong>{" "}
                  cột mốc mục tiêu.
                </p>
              </div>
              <span className="text-[19px] font-extrabold text-accent tabular-nums">
                {metrics.challengeCompletionPct}%
              </span>
            </div>
            <div className="w-full h-3 rounded-full surface-well overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-500"
                style={{
                  width: `${metrics.challengeCompletionPct}%`,
                  background:
                    metrics.challengeCompletionPct === 100
                      ? "linear-gradient(90deg, #22d36b, #f4b731)"
                      : "var(--accent)",
                }}
              />
            </div>
          </div>

          {/* 1-Click Famous FM Challenge Templates */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-[12.5px] font-bold ink-primary flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-accent" />
                Bộ Mẫu Thử Thách FM Kinh Điển (1-Click Nạp)
              </h3>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
              {CHALLENGE_TEMPLATES.map((tpl) => {
                const alreadyLoaded = saveChronicle.challenges.some(
                  (c) => c.templateId === tpl.id
                );
                return (
                  <div
                    key={tpl.id}
                    className="surface-card rounded-2xl p-4 flex flex-col justify-between gap-3"
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase ${
                            tpl.difficulty === "legendary"
                              ? dark
                                ? "bg-amber-400/18 text-amber-300"
                                : "bg-amber-500/15 text-amber-700"
                              : tpl.difficulty === "iconic"
                              ? dark
                                ? "bg-violet-400/18 text-violet-300"
                                : "bg-violet-500/15 text-violet-700"
                              : dark
                              ? "bg-emerald-400/18 text-emerald-300"
                              : "bg-emerald-500/14 text-emerald-700"
                          }`}
                        >
                          {tpl.milestones.length} cột mốc
                        </span>
                        {alreadyLoaded && (
                          <span className="text-[11px] font-semibold text-accent">
                            Đã nạp
                          </span>
                        )}
                      </div>
                      <h4 className="text-[12.5px] font-bold ink-primary">
                        {tpl.title}
                      </h4>
                      <p className="text-[11.5px] ink-secondary leading-relaxed">
                        {tpl.description}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleLoadChallengeTemplate(tpl)}
                      className={`${
                        alreadyLoaded ? "btn-tonal" : "btn-primary"
                      } w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-[11.5px] font-semibold cursor-pointer`}
                    >
                      <Plus className="w-3.5 h-3.5" />
                      {alreadyLoaded ? "Bổ sung cột mốc còn thiếu" : "Nạp thử thách"}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Add Custom Milestone Form */}
          <form
            onSubmit={handleAddCustomChallenge}
            className="surface-card rounded-3xl p-5 space-y-3"
          >
            <h3 className="text-[12.5px] font-bold ink-primary flex items-center gap-2">
              <Target className="w-4 h-4 text-accent" />
              Thêm Cột Mốc Thử Thách Tùy Chỉnh
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
              <div className="md:col-span-4">
                <input
                  type="text"
                  value={customChalTitle}
                  onChange={(e) => setCustomChalTitle(e.target.value)}
                  placeholder="Tên mục tiêu (VD: Bán cầu thủ giá kỷ lục £150M)"
                  className={inputCls}
                />
              </div>
              <div className="md:col-span-5">
                <input
                  type="text"
                  value={customChalDesc}
                  onChange={(e) => setCustomChalDesc(e.target.value)}
                  placeholder="Mô tả điều kiện hoàn thành..."
                  className={inputCls}
                />
              </div>
              <div className="md:col-span-3">
                <button
                  type="submit"
                  className="btn-primary w-full h-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-[12.5px] cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  Thêm mục tiêu
                </button>
              </div>
            </div>
          </form>

          {/* Active Challenge Checklist */}
          {saveChronicle.challenges.length === 0 ? (
            <div className="surface-card rounded-3xl p-8 text-center space-y-2">
              <Target className="w-8 h-8 ink-muted mx-auto" />
              <h3 className="text-[13.5px] font-bold ink-primary">
                Chưa có mục tiêu thử thách nào
              </h3>
              <p className="text-[12.5px] ink-secondary">
                Chọn 1-click nạp một thử thách FM kinh điển ở trên hoặc tự tạo mục tiêu riêng cho save này.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {saveChronicle.challenges.map((item) => (
                <div
                  key={item.id}
                  className={`rounded-2xl p-4 flex items-start justify-between gap-3 transition-all ${
                    item.completed
                      ? "bg-accent-soft"
                      : "surface-card"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handleToggleChallenge(item.id)}
                    className="flex items-start gap-3 text-left min-w-0 flex-1 cursor-pointer"
                  >
                    <span className="mt-0.5 shrink-0">
                      {item.completed ? (
                        <CheckCircle2 className="w-5 h-5 text-accent" />
                      ) : (
                        <Circle className="w-5 h-5 ink-muted" />
                      )}
                    </span>
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`text-[12.5px] font-bold ${
                            item.completed
                              ? "line-through ink-secondary"
                              : "ink-primary"
                          }`}
                        >
                          {item.title}
                        </span>
                        {item.completed && item.completedDate && (
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-accent text-[var(--accent-fg)] tabular-nums">
                            Hoàn thành {item.completedDate}
                          </span>
                        )}
                      </div>
                      {item.description && (
                        <p className="text-[11.5px] ink-secondary">
                          {item.description}
                        </p>
                      )}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteChallenge(item.id)}
                    className="btn-ghost p-1.5 rounded-xl hover:text-rose-400 shrink-0 cursor-pointer"
                    title="Xóa thử thách"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Subtle footer note for offline/live context */}
      {(clubBalance !== undefined || transferBudget !== undefined) && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] ink-muted">
          <span className="inline-flex items-center gap-1.5">
            <Wallet className="w-3.5 h-3.5" />
            Tự động lưu trữ bền vững vào <code className="font-mono-code">chronicle.json</code>
          </span>
          {managerName && (
            <span className="inline-flex items-center gap-1.5">
              <User className="w-3.5 h-3.5" />
              Hồ sơ HLV: {managerName}
            </span>
          )}
        </div>
      )}
    </div>
  );
};

export default CareerChronicleView;
