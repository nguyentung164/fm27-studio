import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Building2,
  Camera,
  Check,
  CheckSquare,
  ChevronDown,
  ExternalLink,
  Flag,
  Globe2,
  GraduationCap,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  Search,
  Shield,
  Sparkles,
  Square,
  Target,
  Trash2,
  TrendingDown,
  TrendingUp,
  Users,
  Wallet,
  WifiOff,
  X,
  Zap,
} from "lucide-react";
import { bridgeApi, desktopApi } from "../api";
import type {
  BuildANationSnapshot,
  EntityKind,
  ExtendedRamBatchItem,
  NationEntry,
  ScenarioStore,
  ToastMsg,
} from "../types";
import {
  BUILD_A_NATION_PRESETS,
  EMPTY_SCENARIO_STORE,
  buildNationFacilityBatchEdits,
  buildScenarioSnapshot,
  computeLiveVsBaselineDelta,
  computeNationInfraSummary,
  computeNationProgressDelta,
  getSnapshotsForNation,
  matchNationForPreset,
  runWithConcurrency,
  sanitizeScenarioStore,
  type BuildANationClubRow,
  type BuildANationPreset,
  type FacilityBoostTargets,
} from "../utils/buildANation";
import { formatMoney, matchesQuery } from "../utils/text";

export interface BuildANationPanelProps {
  dark: boolean;
  connected: boolean;
  readOnlyMode?: boolean;
  saveGuid: number;
  currentGameDate?: string;
  currencySymbol: string;
  onOpenEntity: (refKey: string, name: string, kind?: EntityKind) => void;
  onToast?: (
    title: string,
    detail?: string,
    tone?: ToastMsg["tone"]
  ) => void;
}

const RAM_ENRICH_LIMIT = 30;
const RAM_ENRICH_CONCURRENCY = 4;
const RAM_BATCH_CHUNK_SIZE = 120;

const BALANCE_FLOOR_OPTIONS: ReadonlyArray<{ label: string; value: number }> = [
  { label: "Bỏ qua", value: 0 },
  { label: "5M", value: 5_000_000 },
  { label: "15M", value: 15_000_000 },
  { label: "35M", value: 35_000_000 },
  { label: "75M", value: 75_000_000 },
  { label: "150M", value: 150_000_000 },
];

const REP_BOOST_OPTIONS: ReadonlyArray<{ label: string; value: number }> = [
  { label: "Bỏ qua", value: 0 },
  { label: "+500", value: 500 },
  { label: "+1,000", value: 1000 },
  { label: "+2,000", value: 2000 },
];

function facilityToneClass(value: number | undefined, dark: boolean): string {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    return dark ? "bg-slate-600/40" : "bg-slate-300/70";
  }
  if (value >= 16) return "bg-emerald-500";
  if (value >= 12) return "bg-sky-500";
  if (value >= 8) return "bg-amber-500";
  return "bg-rose-500";
}

function facilityTextClass(value: number | undefined, dark: boolean): string {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    return "ink-muted";
  }
  if (value >= 16) return dark ? "text-emerald-300" : "text-emerald-700";
  if (value >= 12) return dark ? "text-sky-300" : "text-sky-700";
  if (value >= 8) return dark ? "text-amber-300" : "text-amber-700";
  return dark ? "text-rose-300" : "text-rose-700";
}

function DeltaPill({
  delta,
  dark,
  suffix = "",
}: {
  delta: number | null;
  dark: boolean;
  suffix?: string;
}) {
  if (delta === null) {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-semibold surface-elevated ink-muted">
        Chưa có mốc
      </span>
    );
  }
  if (Math.abs(delta) < 0.05) {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-semibold surface-elevated ink-secondary tabular-nums">
        0{suffix} vs mốc đầu
      </span>
    );
  }
  const positive = delta > 0;
  const cls = positive
    ? dark
      ? "bg-emerald-500/18 text-emerald-300"
      : "bg-emerald-500/14 text-emerald-700"
    : dark
    ? "bg-rose-500/18 text-rose-300"
    : "bg-rose-500/14 text-rose-700";

  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-semibold tabular-nums ${cls}`}
    >
      {positive ? (
        <TrendingUp className="w-3 h-3" />
      ) : (
        <TrendingDown className="w-3 h-3" />
      )}
      {positive ? `+${delta}` : `${delta}`}
      {suffix}
    </span>
  );
}

function FacilityCellBar({
  value,
  dark,
}: {
  value: number | undefined;
  dark: boolean;
}) {
  const valid = typeof value === "number" && Number.isFinite(value) && value > 0;
  const pct = valid ? Math.max(5, Math.min(100, (value / 20) * 100)) : 0;

  return (
    <div className="flex items-center gap-2 min-w-[78px]">
      <div className="flex-1 h-1.5 rounded-full surface-well overflow-hidden">
        <div
          className={`h-full rounded-full transition-all duration-300 ${facilityToneClass(
            value,
            dark
          )}`}
          style={{ width: `${pct}%` }}
        />
      </div>
      <span
        className={`w-6 text-right text-[11.5px] font-bold tabular-nums ${facilityTextClass(
          value,
          dark
        )}`}
      >
        {valid ? value : "—"}
      </span>
    </div>
  );
}

export const BuildANationPanel: React.FC<BuildANationPanelProps> = ({
  dark,
  connected,
  readOnlyMode = false,
  saveGuid,
  currentGameDate,
  currencySymbol,
  onOpenEntity,
  onToast,
}) => {
  const [scenarioStore, setScenarioStore] = useState<ScenarioStore>(
    EMPTY_SCENARIO_STORE
  );
  const [storeLoaded, setStoreLoaded] = useState(false);

  // Nations state
  const [nations, setNations] = useState<NationEntry[]>([]);
  const [loadingNations, setLoadingNations] = useState(false);
  const [selectedNation, setSelectedNation] = useState<NationEntry | null>(null);
  const [nationQuery, setNationQuery] = useState("");
  const [nationDropdownOpen, setNationDropdownOpen] = useState(false);
  const [activePresetId, setActivePresetId] = useState<string | null>(null);

  // Domestic clubs & RAM enrichment state
  const [clubs, setClubs] = useState<BuildANationClubRow[]>([]);
  const [loadingClubs, setLoadingClubs] = useState(false);
  const [clubGenderFilter, setClubGenderFilter] = useState<"all" | "male" | "female">("male");
  const [clubScanMeta, setClubScanMeta] = useState<{
    maleCount: number;
    femaleCount: number;
    totalMatched: number;
    elapsedMs: number | null;
  }>({ maleCount: 0, femaleCount: 0, totalMatched: 0, elapsedMs: null });
  const [enrichProgress, setEnrichProgress] = useState<{
    done: number;
    total: number;
  } | null>(null);
  const [clubTableFilter, setClubTableFilter] = useState("");
  const [selectedUids, setSelectedUids] = useState<Set<number>>(new Set());

  // Quick add club by name search (for specific domestic clubs outside top scan slice)
  const [addClubQuery, setAddClubQuery] = useState("");
  const [searchingExtraClubs, setSearchingExtraClubs] = useState(false);
  const [extraClubHits, setExtraClubHits] = useState<
    Array<{ refKey: string; uid: number; name: string }>
  >([]);

  // Optional domestic newgen radar state for richer snapshots
  const [newgenStats, setNewgenStats] = useState<{
    count: number;
    avgTopPa: number;
  } | null>(null);
  const [scanningNewgens, setScanningNewgens] = useState(false);

  // Batch booster targets
  const [targetTraining, setTargetTraining] = useState<number>(16);
  const [targetYouth, setTargetYouth] = useState<number>(16);
  const [targetJuniorCoaching, setTargetJuniorCoaching] = useState<number>(16);
  const [targetYouthRecruitment, setTargetYouthRecruitment] =
    useState<number>(16);
  const [balanceFloor, setBalanceFloor] = useState<number>(0);
  const [reputationBoost, setReputationBoost] = useState<number>(0);

  // 2-step batch apply confirmation + execution state
  const [confirmBoostArmed, setConfirmBoostArmed] = useState(false);
  const [applyingBoost, setApplyingBoost] = useState(false);

  // Snapshot note & saving state
  const [snapshotNote, setSnapshotNote] = useState("");
  const [savingSnapshot, setSavingSnapshot] = useState(false);

  const loadRunIdRef = useRef(0);
  const pickerContainerRef = useRef<HTMLDivElement | null>(null);

  // Close nation dropdown on outside click
  useEffect(() => {
    if (!nationDropdownOpen) return;
    const handleOutside = (ev: MouseEvent) => {
      if (
        pickerContainerRef.current &&
        !pickerContainerRef.current.contains(ev.target as Node)
      ) {
        setNationDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [nationDropdownOpen]);

  // Hydrate persisted scenario.json
  useEffect(() => {
    let active = true;
    desktopApi
      .loadStudioStore<unknown>("scenario.json", EMPTY_SCENARIO_STORE)
      .then((raw) => {
        if (!active) return;
        setScenarioStore(sanitizeScenarioStore(raw));
        setStoreLoaded(true);
      })
      .catch(() => {
        if (!active) return;
        setScenarioStore(EMPTY_SCENARIO_STORE);
        setStoreLoaded(true);
      });
    return () => {
      active = false;
    };
  }, []);

  const persistStore = useCallback(async (next: ScenarioStore) => {
    const clean = sanitizeScenarioStore(next);
    setScenarioStore(clean);
    await desktopApi.saveStudioStore("scenario.json", clean);
  }, []);

  // Hydrate nations list from FM27 Bridge
  const loadNations = useCallback(async () => {
    if (!connected) return;
    setLoadingNations(true);
    try {
      const res = await bridgeApi.getNations();
      if (res.ok && Array.isArray(res.nations)) {
        const sorted = res.nations
          .slice()
          .sort((a, b) => (b.reputation ?? 0) - (a.reputation ?? 0));
        setNations(sorted);
      } else if (res.error) {
        onToast?.("Không tải được danh sách Quốc gia", res.error, "error");
      }
    } catch (err) {
      onToast?.(
        "Lỗi tải danh sách Quốc gia",
        err instanceof Error ? err.message : String(err),
        "error"
      );
    } finally {
      setLoadingNations(false);
    }
  }, [connected, onToast]);

  useEffect(() => {
    if (connected) {
      loadNations();
    }
  }, [connected, loadNations]);

  // Enrich clubs via RAM finances with strict concurrency cap of 4
  const enrichClubsRam = useCallback(
    async (rows: BuildANationClubRow[], runId: number) => {
      const toEnrich = rows.slice(0, RAM_ENRICH_LIMIT);
      if (toEnrich.length === 0) {
        setEnrichProgress(null);
        return;
      }

      setEnrichProgress({ done: 0, total: toEnrich.length });
      let completed = 0;

      await runWithConcurrency(toEnrich, RAM_ENRICH_CONCURRENCY, async (club) => {
        if (loadRunIdRef.current !== runId) return;
        try {
          const fin = await bridgeApi.getRamClubFinances({
            uid: club.uid,
            clubRefKey: club.refKey,
          });
          if (loadRunIdRef.current !== runId) return;
          if (fin && fin.ok) {
            setClubs((prev) =>
              prev.map((row) =>
                row.uid === club.uid
                  ? {
                      ...row,
                      dbIndex:
                        typeof fin.clubDbIndex === "number" && fin.clubDbIndex >= 0
                          ? fin.clubDbIndex
                          : row.dbIndex,
                      reputation:
                        typeof fin.reputation === "number" && fin.reputation > 0
                          ? fin.reputation
                          : row.reputation,
                      balance:
                        typeof fin.balance === "number"
                          ? fin.balance
                          : row.balance,
                      transferBudget:
                        typeof fin.transferBudget === "number"
                          ? fin.transferBudget
                          : row.transferBudget,
                      trainingFacilities: fin.trainingFacilities,
                      youthFacilities: fin.youthFacilities,
                      juniorCoaching: fin.juniorCoaching,
                      youthRecruitment: fin.youthRecruitment,
                      loadedRam: true,
                    }
                  : row
              )
            );
          }
        } catch {
          // Non-fatal: single club RAM miss should not break the batch
        } finally {
          if (loadRunIdRef.current === runId) {
            completed += 1;
            setEnrichProgress({ done: completed, total: toEnrich.length });
          }
        }
      });

      if (loadRunIdRef.current === runId) {
        setEnrichProgress(null);
      }
    },
    []
  );

  // Load domestic clubs for a chosen nation directly via <5ms RAM scan ([CLUB + 0xD8] -> db::NATION*)
  const loadDomesticClubs = useCallback(
    async (
      nation: NationEntry,
      genderOverride?: "all" | "male" | "female"
    ) => {
      if (!connected) return;
      const runId = loadRunIdRef.current + 1;
      loadRunIdRef.current = runId;
      const requestedGender = genderOverride ?? clubGenderFilter;

      setLoadingClubs(true);
      setEnrichProgress(null);
      setConfirmBoostArmed(false);
      setNewgenStats(null);

      try {
        let res = await bridgeApi.getRamNationClubs({
          nationUid: nation.uid,
          gender: requestedGender,
          limit: 60,
        });
        if (loadRunIdRef.current !== runId) return;

        // If default "male" has 0 clubs but nation has women's clubs, auto-switch to "all"
        if (
          res.ok &&
          requestedGender === "male" &&
          (res.clubs?.length ?? 0) === 0 &&
          (res.femaleCount ?? 0) > 0
        ) {
          setClubGenderFilter("all");
          res = await bridgeApi.getRamNationClubs({
            nationUid: nation.uid,
            gender: "all",
            limit: 60,
          });
          if (loadRunIdRef.current !== runId) return;
        }

        if (!res.ok) {
          throw new Error(res.error || "Không thể quét danh sách CLB quốc nội từ RAM");
        }

        const seen = new Set<number>();
        const mapped: BuildANationClubRow[] = [];
        for (const item of res.clubs ?? []) {
          if (!item || !item.uid || seen.has(item.uid)) continue;
          seen.add(item.uid);
          mapped.push({
            refKey: item.refKey,
            uid: item.uid,
            dbIndex: item.dbIndex,
            name: item.name,
            isFemale: Boolean(item.isFemale),
            reputation: item.reputation > 0 ? item.reputation : undefined,
            balance: typeof item.balance === "number" ? item.balance : undefined,
            transferBudget:
              typeof item.transferBudget === "number"
                ? item.transferBudget
                : undefined,
            trainingFacilities:
              typeof item.trainingFacilities === "number" &&
              item.trainingFacilities > 0
                ? item.trainingFacilities
                : undefined,
            youthFacilities:
              typeof item.youthFacilities === "number" &&
              item.youthFacilities > 0
                ? item.youthFacilities
                : undefined,
            juniorCoaching:
              typeof item.juniorCoaching === "number" && item.juniorCoaching > 0
                ? item.juniorCoaching
                : undefined,
            youthRecruitment:
              typeof item.youthRecruitment === "number" &&
              item.youthRecruitment > 0
                ? item.youthRecruitment
                : undefined,
            loadedRam: true,
          });
        }

        mapped.sort((a, b) => (b.reputation ?? 0) - (a.reputation ?? 0));
        setClubScanMeta({
          maleCount: res.maleCount ?? mapped.filter((c) => !c.isFemale).length,
          femaleCount: res.femaleCount ?? mapped.filter((c) => c.isFemale).length,
          totalMatched: res.totalMatched ?? mapped.length,
          elapsedMs: typeof res.elapsedMs === "number" ? res.elapsedMs : null,
        });
        setClubs(mapped);
        setSelectedUids(new Set(mapped.map((c) => c.uid)));
        setLoadingClubs(false);
      } catch (err) {
        if (loadRunIdRef.current !== runId) return;
        setLoadingClubs(false);
        onToast?.(
          "Không tải được danh sách CLB quốc nội",
          err instanceof Error ? err.message : String(err),
          "error"
        );
      }
    },
    [clubGenderFilter, connected, onToast]
  );

  const handleSelectNation = useCallback(
    (nation: NationEntry, presetId?: string | null) => {
      setSelectedNation(nation);
      setNationDropdownOpen(false);
      setNationQuery("");
      setClubTableFilter("");
      setExtraClubHits([]);
      setAddClubQuery("");
      if (presetId !== undefined) {
        setActivePresetId(presetId);
      } else {
        setActivePresetId(null);
      }

      persistStore({
        ...scenarioStore,
        targetNationRefKey: nation.refKey,
        targetNationName: nation.name,
        targetNationUid: nation.uid,
      }).catch(() => {
        // Non-fatal persistence error
      });

      loadDomesticClubs(nation);
    },
    [loadDomesticClubs, persistStore, scenarioStore]
  );

  // Auto-restore last selected nation once both nations and scenario.json have loaded
  useEffect(() => {
    if (!storeLoaded || nations.length === 0 || selectedNation) return;

    let restored: NationEntry | undefined;
    if (scenarioStore.targetNationUid) {
      restored = nations.find((n) => n.uid === scenarioStore.targetNationUid);
    }
    if (!restored && scenarioStore.targetNationRefKey) {
      restored = nations.find(
        (n) => n.refKey === scenarioStore.targetNationRefKey
      );
    }
    if (!restored) {
      restored = matchNationForPreset(nations, BUILD_A_NATION_PRESETS[0]) ?? undefined;
      if (restored) {
        setActivePresetId(BUILD_A_NATION_PRESETS[0].id);
      }
    }

    if (restored) {
      setSelectedNation(restored);
      loadDomesticClubs(restored);
    }
  }, [
    loadDomesticClubs,
    nations,
    scenarioStore.targetNationRefKey,
    scenarioStore.targetNationUid,
    selectedNation,
    storeLoaded,
  ]);

  const handleApplyPreset = useCallback(
    (preset: BuildANationPreset) => {
      setActivePresetId(preset.id);
      setTargetTraining(preset.targets.trainingFacilities);
      setTargetYouth(preset.targets.youthFacilities);
      setTargetJuniorCoaching(preset.targets.juniorCoaching);
      setTargetYouthRecruitment(preset.targets.youthRecruitment);
      setConfirmBoostArmed(false);

      const matched = matchNationForPreset(nations, preset);
      if (matched) {
        handleSelectNation(matched, preset.id);
        onToast?.(
          `Đã chọn kịch bản ${preset.shortLabel}`,
          `Mục tiêu hạ tầng ${preset.targets.trainingFacilities}/${preset.targets.youthFacilities}/${preset.targets.juniorCoaching}/${preset.targets.youthRecruitment}`,
          "info"
        );
      } else {
        onToast?.(
          `Đã nạp mục tiêu ${preset.shortLabel}`,
          connected
            ? "Không khớp tự động quốc gia — hãy chọn thủ công trong ô tìm kiếm bên dưới."
            : "Kết nối FM27 để nạp danh sách quốc gia và CLB quốc nội.",
          "warning"
        );
      }
    },
    [connected, handleSelectNation, nations, onToast]
  );

  // Search and append specific domestic club into the workspace
  const handleSearchExtraClubs = useCallback(async () => {
    const q = addClubQuery.trim();
    if (!connected || q.length < 2) {
      setExtraClubHits([]);
      return;
    }
    setSearchingExtraClubs(true);
    try {
      const res = await bridgeApi.globalSearch(q, 18);
      const clubHits = (res.results ?? [])
        .filter((r) => r.kind === "club" && r.uid > 0)
        .map((r) => ({ refKey: r.refKey, uid: r.uid, name: r.name }));
      setExtraClubHits(clubHits);
    } catch {
      setExtraClubHits([]);
    } finally {
      setSearchingExtraClubs(false);
    }
  }, [addClubQuery, connected]);

  const handlePinExtraClub = useCallback(
    async (hit: { refKey: string; uid: number; name: string }) => {
      if (clubs.some((c) => c.uid === hit.uid)) {
        onToast?.("CLB đã có trong danh sách", hit.name, "info");
        return;
      }
      const baseRow: BuildANationClubRow = {
        refKey: hit.refKey,
        uid: hit.uid,
        name: hit.name,
        loadedRam: false,
      };
      setClubs((prev) => [baseRow, ...prev]);
      setSelectedUids((prev) => new Set([...prev, hit.uid]));
      setExtraClubHits((prev) => prev.filter((x) => x.uid !== hit.uid));

      try {
        const fin = await bridgeApi.getRamClubFinances({
          uid: hit.uid,
          clubRefKey: hit.refKey,
        });
        if (fin && fin.ok) {
          setClubs((prev) =>
            prev.map((row) =>
              row.uid === hit.uid
                ? {
                    ...row,
                    dbIndex:
                      typeof fin.clubDbIndex === "number" && fin.clubDbIndex >= 0
                        ? fin.clubDbIndex
                        : row.dbIndex,
                    reputation: fin.reputation ?? row.reputation,
                    balance: fin.balance ?? row.balance,
                    transferBudget: fin.transferBudget ?? row.transferBudget,
                    trainingFacilities: fin.trainingFacilities,
                    youthFacilities: fin.youthFacilities,
                    juniorCoaching: fin.juniorCoaching,
                    youthRecruitment: fin.youthRecruitment,
                    loadedRam: true,
                  }
                : row
            )
          );
        }
      } catch {
        // Ignore single club RAM enrichment failure
      }
    },
    [clubs, onToast]
  );

  // Optional domestic newgen pulse via Smart Scout
  const handleScanDomesticNewgens = useCallback(async () => {
    if (!connected || !selectedNation) return;
    setScanningNewgens(true);
    try {
      const res = await bridgeApi.scoutSmart({
        nationality: selectedNation.name,
        newgen: "only",
        limit: 30,
      });
      const items = res.items ?? [];
      const topPas = items
        .map((p) => p.pa ?? 0)
        .filter((pa) => pa > 0)
        .sort((a, b) => b - a)
        .slice(0, 10);
      const avgTopPa =
        topPas.length > 0
          ? Math.round(
              (topPas.reduce((sum, v) => sum + v, 0) / topPas.length) * 10
            ) / 10
          : 0;
      setNewgenStats({ count: items.length, avgTopPa });
      onToast?.(
        `Đã quét Newgen ${selectedNation.name}`,
        `${items.length} cầu thủ trẻ (Top 10 PA TB: ${avgTopPa || "—"})`,
        "success"
      );
    } catch (err) {
      onToast?.(
        "Không quét được Newgen quốc nội",
        err instanceof Error ? err.message : String(err),
        "error"
      );
    } finally {
      setScanningNewgens(false);
    }
  }, [connected, onToast, selectedNation]);

  // Filtered nations for searchable dropdown
  const filteredNations = useMemo(() => {
    if (!nationQuery.trim()) return nations.slice(0, 40);
    return nations
      .filter((n) =>
        matchesQuery(
          `${n.name} ${n.shortName} ${n.threeLetter} ${n.uid}`,
          nationQuery
        )
      )
      .slice(0, 40);
  }, [nationQuery, nations]);

  // Filtered club rows for table search
  const visibleClubs = useMemo(() => {
    if (!clubTableFilter.trim()) return clubs;
    return clubs.filter((c) =>
      matchesQuery(`${c.name} ${c.uid}`, clubTableFilter)
    );
  }, [clubTableFilter, clubs]);

  const selectedClubs = useMemo(
    () => clubs.filter((c) => selectedUids.has(c.uid)),
    [clubs, selectedUids]
  );

  // Aggregate infrastructure summary across loaded clubs
  const infraSummary = useMemo(() => computeNationInfraSummary(clubs), [clubs]);

  // Snapshots scoped to active saveGuid + selectedNation
  const nationSnapshots = useMemo(() => {
    if (!selectedNation) return [];
    return getSnapshotsForNation(
      scenarioStore.snapshots,
      saveGuid,
      selectedNation.uid
    );
  }, [saveGuid, scenarioStore.snapshots, selectedNation]);

  const earliestSnapshot = nationSnapshots[0] ?? null;

  const liveDeltas = useMemo(
    () => computeLiveVsBaselineDelta(infraSummary, earliestSnapshot),
    [earliestSnapshot, infraSummary]
  );

  const progressDelta = useMemo(
    () =>
      selectedNation
        ? computeNationProgressDelta(scenarioStore.snapshots, {
            saveGuid,
            nationUid: selectedNation.uid,
          })
        : null,
    [saveGuid, scenarioStore.snapshots, selectedNation]
  );

  // Targets & pending RAM edits preview
  const boostTargets: FacilityBoostTargets = useMemo(
    () => ({
      trainingFacilities: targetTraining,
      youthFacilities: targetYouth,
      juniorCoaching: targetJuniorCoaching,
      youthRecruitment: targetYouthRecruitment,
      balanceFloor: balanceFloor > 0 ? balanceFloor : undefined,
      reputationBoost: reputationBoost > 0 ? reputationBoost : undefined,
    }),
    [
      balanceFloor,
      reputationBoost,
      targetJuniorCoaching,
      targetTraining,
      targetYouth,
      targetYouthRecruitment,
    ]
  );

  const plannedEdits = useMemo(
    () => buildNationFacilityBatchEdits(selectedClubs, boostTargets),
    [boostTargets, selectedClubs]
  );

  // Reset confirmation whenever selection or targets change
  useEffect(() => {
    setConfirmBoostArmed(false);
  }, [
    targetTraining,
    targetYouth,
    targetJuniorCoaching,
    targetYouthRecruitment,
    balanceFloor,
    reputationBoost,
    selectedUids,
  ]);

  const affectedClubCount = useMemo(() => {
    const uids = new Set<number>();
    for (const edit of plannedEdits) uids.add(edit.uid);
    return uids.size;
  }, [plannedEdits]);

  // Toggle selection helpers
  const allVisibleSelected =
    visibleClubs.length > 0 &&
    visibleClubs.every((c) => selectedUids.has(c.uid));

  const toggleSelectAllVisible = () => {
    setSelectedUids((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        for (const c of visibleClubs) next.delete(c.uid);
      } else {
        for (const c of visibleClubs) next.add(c.uid);
      }
      return next;
    });
  };

  const toggleClubSelection = (uid: number) => {
    setSelectedUids((prev) => {
      const next = new Set(prev);
      if (next.has(uid)) next.delete(uid);
      else next.add(uid);
      return next;
    });
  };

  // Execute 2-step confirmed RAM batch boost
  const handleConfirmBatchBoost = async () => {
    if (readOnlyMode) {
      onToast?.(
        "Chế độ Chỉ Đọc đang bật",
        "Tắt Chỉ Đọc để ghi nâng cấp hạ tầng CLB vào RAM.",
        "warning"
      );
      return;
    }
    if (!connected || plannedEdits.length === 0) return;

    if (!confirmBoostArmed) {
      setConfirmBoostArmed(true);
      return;
    }

    setApplyingBoost(true);
    setConfirmBoostArmed(false);
    try {
      let totalApplied = 0;
      let totalSkipped = 0;
      let firstError: string | undefined;

      for (let i = 0; i < plannedEdits.length; i += RAM_BATCH_CHUNK_SIZE) {
        const chunk: ExtendedRamBatchItem[] = plannedEdits.slice(
          i,
          i + RAM_BATCH_CHUNK_SIZE
        );
        const res = await bridgeApi.ramEntityBatch({
          entityKind: "club",
          items: chunk,
        });
        if (!res.ok && res.error && !firstError) {
          firstError = res.error;
        }
        totalApplied += res.applied ?? 0;
        totalSkipped += res.skipped ?? 0;
      }

      if (firstError && totalApplied === 0) {
        onToast?.("Ghi RAM thất bại", firstError, "error");
      } else {
        // Optimistically update affected clubs and refresh from RAM
        const touchedUids = new Set(plannedEdits.map((e) => e.uid));
        setClubs((prev) =>
          prev.map((row) => {
            if (!touchedUids.has(row.uid)) return row;
            return {
              ...row,
              trainingFacilities: Math.max(
                row.trainingFacilities ?? 0,
                targetTraining
              ),
              youthFacilities: Math.max(row.youthFacilities ?? 0, targetYouth),
              juniorCoaching: Math.max(
                row.juniorCoaching ?? 0,
                targetJuniorCoaching
              ),
              youthRecruitment: Math.max(
                row.youthRecruitment ?? 0,
                targetYouthRecruitment
              ),
              balance:
                balanceFloor > 0
                  ? Math.max(row.balance ?? -Infinity, balanceFloor)
                  : row.balance,
              reputation:
                reputationBoost > 0 && typeof row.reputation === "number"
                  ? Math.min(10_000, row.reputation + reputationBoost)
                  : row.reputation,
              loadedRam: true,
            };
          })
        );

        onToast?.(
          "Đã nâng cấp hạ tầng CLB Quốc gia (RAM)",
          `Áp dụng ${totalApplied} trường trên ${affectedClubCount} CLB${
            totalSkipped > 0 ? ` (${totalSkipped} trường đã đạt mức)` : ""
          }.`,
          "success"
        );

        // Background RAM verification for touched clubs (cap 4 concurrency)
        const touchedRows = clubs.filter((c) => touchedUids.has(c.uid));
        if (touchedRows.length > 0) {
          const runId = loadRunIdRef.current;
          enrichClubsRam(touchedRows, runId);
        }
      }
    } catch (err) {
      onToast?.(
        "Lỗi ghi nâng cấp hạ tầng RAM",
        err instanceof Error ? err.message : String(err),
        "error"
      );
    } finally {
      setApplyingBoost(false);
    }
  };

  // Capture season milestone snapshot -> scenario.json
  const handleCaptureSnapshot = async () => {
    if (!selectedNation) {
      onToast?.("Chưa chọn quốc gia", "Hãy chọn một quốc gia trước khi chụp mốc.", "warning");
      return;
    }

    setSavingSnapshot(true);
    try {
      const snap = buildScenarioSnapshot({
        saveGuid,
        nationUid: selectedNation.uid,
        nationRefKey: selectedNation.refKey,
        nationName: selectedNation.name,
        capturedDate: currentGameDate,
        clubs,
        domesticNewgenCount: newgenStats?.count ?? 0,
        avgTopNewgenPa: newgenStats?.avgTopPa ?? 0,
        notes: snapshotNote,
      });

      await persistStore({
        ...scenarioStore,
        targetNationRefKey: selectedNation.refKey,
        targetNationName: selectedNation.name,
        targetNationUid: selectedNation.uid,
        snapshots: [...scenarioStore.snapshots, snap],
      });

      setSnapshotNote("");
      onToast?.(
        "Đã chụp mốc Mùa giải Build-a-Nation",
        `${selectedNation.name} (${snap.capturedDate}) — TB ${snap.avgTrainingFacilities}/${snap.avgYouthFacilities}/${snap.avgJuniorCoaching}/${snap.avgYouthRecruitment}`,
        "success"
      );
    } catch (err) {
      onToast?.(
        "Không lưu được mốc mùa giải",
        err instanceof Error ? err.message : String(err),
        "error"
      );
    } finally {
      setSavingSnapshot(false);
    }
  };

  const handleDeleteSnapshot = async (snapshotId: string) => {
    try {
      await persistStore({
        ...scenarioStore,
        snapshots: scenarioStore.snapshots.filter((s) => s.id !== snapshotId),
      });
      onToast?.("Đã xóa mốc mùa giải", undefined, "info");
    } catch (err) {
      onToast?.(
        "Không xóa được mốc",
        err instanceof Error ? err.message : String(err),
        "error"
      );
    }
  };

  const kpiCards = [
    {
      label: "Trung bình Tập luyện",
      short: "TRN",
      value: infraSummary.avgTraining,
      delta: liveDeltas?.deltaTraining ?? null,
      icon: Target,
      accentBg: dark ? "bg-emerald-500/16 text-emerald-300" : "bg-emerald-500/12 text-emerald-700",
    },
    {
      label: "Cơ sở Trẻ",
      short: "YTH",
      value: infraSummary.avgYouth,
      delta: liveDeltas?.deltaYouth ?? null,
      icon: Building2,
      accentBg: dark ? "bg-sky-500/16 text-sky-300" : "bg-sky-500/12 text-sky-700",
    },
    {
      label: "Đào tạo Thiếu niên",
      short: "JC",
      value: infraSummary.avgJuniorCoaching,
      delta: liveDeltas?.deltaJuniorCoaching ?? null,
      icon: GraduationCap,
      accentBg: dark ? "bg-amber-500/16 text-amber-300" : "bg-amber-500/12 text-amber-700",
    },
    {
      label: "Tuyển trạch Trẻ",
      short: "YR",
      value: infraSummary.avgYouthRecruitment,
      delta: liveDeltas?.deltaYouthRecruitment ?? null,
      icon: Sparkles,
      accentBg: dark ? "bg-violet-500/16 text-violet-300" : "bg-violet-500/12 text-violet-700",
    },
  ];

  return (
    <div className="space-y-4 animate-enter">
      {/* Top Scenario Presets + Searchable Nation Picker */}
      <div className="surface-card rounded-2xl p-4 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-accent-soft text-accent flex items-center justify-center">
              <Globe2 className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-[14.5px] font-bold ink-primary leading-tight">
                Kịch bản Build-a-Nation & Hạ tầng Quốc nội
              </h2>
              <p className="text-[11.5px] ink-secondary">
                Chọn thử thách mẫu hoặc tìm bất kỳ quốc gia nào để nâng cấp đồng loạt CLB bằng RAM Turbo
              </p>
            </div>
          </div>

          {!connected && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-rose-500/15 text-rose-400">
              <WifiOff className="w-3.5 h-3.5" />
              Chưa kết nối FM27
            </span>
          )}
        </div>

        {/* 4 Quick Scenario Preset Chips */}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2">
          {BUILD_A_NATION_PRESETS.map((preset) => {
            const isActive = activePresetId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => handleApplyPreset(preset)}
                className={`text-left rounded-xl px-3 py-2.5 transition-all cursor-pointer ${
                  isActive
                    ? "bg-accent-soft ring-1 ring-[var(--accent)]"
                    : "surface-elevated hover:brightness-105"
                }`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span
                    className={`text-[12.5px] font-bold truncate ${
                      isActive ? "text-accent" : "ink-primary"
                    }`}
                  >
                    {preset.shortLabel}
                  </span>
                  <span className="text-[10.5px] font-semibold px-1.5 py-0.5 rounded-md surface-well ink-secondary tabular-nums">
                    {preset.targets.trainingFacilities}/{preset.targets.youthFacilities}/{preset.targets.juniorCoaching}/{preset.targets.youthRecruitment}
                  </span>
                </div>
                <p className="text-[11px] ink-secondary truncate mt-0.5">
                  {preset.title}
                </p>
              </button>
            );
          })}
        </div>

        {/* Searchable Nation Picker + Controls Row */}
        <div className="flex flex-wrap items-center gap-2.5 pt-0.5">
          <div ref={pickerContainerRef} className="relative flex-1 min-w-[240px]">
            <button
              type="button"
              onClick={() => setNationDropdownOpen((v) => !v)}
              disabled={!connected && nations.length === 0}
              className="w-full h-9 px-3 rounded-xl surface-well flex items-center justify-between gap-2 text-left cursor-pointer disabled:opacity-50"
            >
              <div className="flex items-center gap-2 min-w-0">
                <Flag className="w-3.5 h-3.5 text-accent shrink-0" />
                {selectedNation ? (
                  <span className="text-[12.5px] font-semibold ink-primary truncate">
                    {selectedNation.name}{" "}
                    <span className="ink-muted font-normal">
                      ({selectedNation.threeLetter || `#${selectedNation.uid}`})
                    </span>
                  </span>
                ) : (
                  <span className="text-[12.5px] ink-muted truncate">
                    {loadingNations
                      ? "Đang tải danh sách quốc gia..."
                      : "Chọn quốc gia mục tiêu..."}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {selectedNation &&
                  typeof selectedNation.reputation === "number" &&
                  Number.isFinite(selectedNation.reputation) &&
                  selectedNation.reputation > 0 && (
                    <span className="text-[11px] ink-secondary tabular-nums">
                      Rep {selectedNation.reputation.toLocaleString("en-US")}
                    </span>
                  )}
                <ChevronDown className="w-3.5 h-3.5 ink-muted" />
              </div>
            </button>

            {nationDropdownOpen && (
              <div className="absolute left-0 right-0 top-10 z-40 surface-modal rounded-xl p-2 space-y-1.5">
                <div className="flex items-center gap-2 px-2.5 h-8 rounded-lg surface-well">
                  <Search className="w-3.5 h-3.5 ink-muted shrink-0" />
                  <input
                    type="text"
                    value={nationQuery}
                    onChange={(e) => setNationQuery(e.target.value)}
                    placeholder="Tìm quốc gia (Việt Nam, Japan, NOR, UID...)"
                    autoFocus
                    className="w-full bg-transparent text-[12px] ink-primary placeholder:ink-muted outline-none"
                  />
                  {nationQuery && (
                    <button
                      type="button"
                      onClick={() => setNationQuery("")}
                      className="ink-muted hover:ink-primary cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className="max-h-56 overflow-y-auto space-y-0.5">
                  {filteredNations.length === 0 ? (
                    <div className="py-4 text-center text-[11.5px] ink-muted">
                      Không tìm thấy quốc gia phù hợp
                    </div>
                  ) : (
                    filteredNations.map((n) => {
                      const active = selectedNation?.uid === n.uid;
                      return (
                        <button
                          key={n.uid}
                          type="button"
                          onClick={() => handleSelectNation(n)}
                          className={`w-full px-2.5 py-1.5 rounded-lg flex items-center justify-between gap-2 text-left text-[12px] cursor-pointer transition-colors ${
                            active
                              ? "bg-accent-soft text-accent font-semibold"
                              : "row-interactive ink-primary"
                          }`}
                        >
                          <span className="truncate">
                            {n.name}{" "}
                            <span className="ink-muted text-[11px]">
                              {n.threeLetter ? `[${n.threeLetter}]` : ""}
                            </span>
                          </span>
                          {typeof n.reputation === "number" &&
                            Number.isFinite(n.reputation) &&
                            n.reputation > 0 && (
                              <span className="text-[11px] ink-secondary tabular-nums shrink-0">
                                Rep {n.reputation.toLocaleString("en-US")}
                              </span>
                            )}
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </div>

          {selectedNation && (
            <>
              <button
                type="button"
                onClick={() =>
                  onOpenEntity(
                    selectedNation.refKey,
                    selectedNation.name,
                    "nation"
                  )
                }
                className="btn-tonal h-9 px-3 rounded-xl text-[12px] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Mở Quốc gia
              </button>

              <button
                type="button"
                onClick={() => loadDomesticClubs(selectedNation)}
                disabled={!connected || loadingClubs}
                className="btn-tonal h-9 px-3 rounded-xl text-[12px] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${loadingClubs ? "animate-spin" : ""}`}
                />
                Tải lại CLB
              </button>

              <button
                type="button"
                onClick={handleScanDomesticNewgens}
                disabled={!connected || scanningNewgens}
                className="btn-tonal h-9 px-3 rounded-xl text-[12px] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                title="Quét Newgen quốc nội để ghi nhận số lượng & Top PA khi chụp mốc mùa giải"
              >
                {scanningNewgens ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Users className="w-3.5 h-3.5 text-accent" />
                )}
                {newgenStats
                  ? `Newgen: ${newgenStats.count} (PA ${newgenStats.avgTopPa})`
                  : "Quét Newgen"}
              </button>
            </>
          )}
        </div>
      </div>

      {/* 4 Infrastructure KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {kpiCards.map((card) => {
          const Icon = card.icon;
          const pct = Math.max(0, Math.min(100, (card.value / 20) * 100));
          return (
            <div
              key={card.short}
              className="surface-card rounded-2xl p-3.5 flex flex-col justify-between gap-2.5"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[11px] font-semibold ink-secondary truncate">
                    {card.label}
                  </div>
                  <div className="mt-1 flex items-baseline gap-1">
                    <span className="text-[22px] font-extrabold ink-primary tabular-nums leading-none">
                      {infraSummary.clubsLoaded > 0
                        ? card.value.toFixed(1)
                        : "—"}
                    </span>
                    <span className="text-[11.5px] font-semibold ink-muted">
                      /20
                    </span>
                  </div>
                </div>
                <div
                  className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${card.accentBg}`}
                >
                  <Icon className="w-4 h-4" />
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="h-1.5 rounded-full surface-well overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${facilityToneClass(
                      card.value,
                      dark
                    )}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <div className="flex items-center justify-between gap-1">
                  <DeltaPill delta={card.delta} dark={dark} />
                  <span className="text-[10.5px] ink-muted tabular-nums">
                    {infraSummary.clubsLoaded} CLB RAM
                  </span>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Batch Nation Booster Bar */}
      <div className="surface-card rounded-2xl p-4 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Zap className="w-4 h-4 text-accent" />
            <h3 className="text-[13.5px] font-bold ink-primary">
              Thanh Nâng Cấp Hạ Tầng Đồng Loạt (Extended RAM)
            </h3>
            {readOnlyMode && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-amber-500/18 text-amber-400">
                <Lock className="w-3 h-3" />
                Chỉ Đọc — Khóa ghi
              </span>
            )}
          </div>

          <div className="text-[11.5px] ink-secondary tabular-nums">
            Đã chọn{" "}
            <span className="font-bold ink-primary">{selectedClubs.length}</span>
            /{clubs.length} CLB · Chế độ{" "}
            <span className="font-semibold text-accent">enforce_min</span>{" "}
            (không hạ CLB mạnh hơn)
          </div>
        </div>

        {/* 4 Facility Sliders */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {[
            {
              label: "Tập luyện (TRN)",
              value: targetTraining,
              setter: setTargetTraining,
            },
            {
              label: "Cơ sở Trẻ (YTH)",
              value: targetYouth,
              setter: setTargetYouth,
            },
            {
              label: "Đào tạo Thiếu niên (JC)",
              value: targetJuniorCoaching,
              setter: setTargetJuniorCoaching,
            },
            {
              label: "Tuyển trạch Trẻ (YR)",
              value: targetYouthRecruitment,
              setter: setTargetYouthRecruitment,
            },
          ].map((ctrl) => (
            <div
              key={ctrl.label}
              className="surface-elevated rounded-xl px-3 py-2.5 space-y-1.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11.5px] font-semibold ink-secondary">
                  {ctrl.label}
                </span>
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={ctrl.value}
                  onChange={(e) => {
                    const n = parseInt(e.target.value, 10);
                    if (Number.isFinite(n)) {
                      ctrl.setter(Math.max(1, Math.min(20, n)));
                    }
                  }}
                  className="w-12 h-6 px-1.5 rounded-md surface-well text-right text-[12px] font-bold ink-primary tabular-nums outline-none"
                />
              </div>
              <input
                type="range"
                min={1}
                max={20}
                value={ctrl.value}
                onChange={(e) => ctrl.setter(Number(e.target.value))}
                className="w-full studio-slider"
              />
            </div>
          ))}
        </div>

        {/* Optional Balance Floor & Reputation Boost */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          <div className="surface-elevated rounded-xl px-3 py-2.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Wallet className="w-3.5 h-3.5 text-accent" />
              <span className="text-[11.5px] font-semibold ink-secondary">
                Sàn Số dư tối thiểu ({currencySymbol})
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1">
              {BALANCE_FLOOR_OPTIONS.map((opt) => {
                const active = balanceFloor === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setBalanceFloor(opt.value)}
                    className={`px-2 py-1 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors ${
                      active
                        ? "bg-accent text-[var(--accent-fg)]"
                        : "surface-well ink-secondary hover:ink-primary"
                    }`}
                  >
                    {opt.value === 0 ? opt.label : `${currencySymbol}${opt.label}`}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="surface-elevated rounded-xl px-3 py-2.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Shield className="w-3.5 h-3.5 text-accent" />
              <span className="text-[11.5px] font-semibold ink-secondary">
                Cộng thêm Danh tiếng CLB
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1">
              {REP_BOOST_OPTIONS.map((opt) => {
                const active = reputationBoost === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setReputationBoost(opt.value)}
                    className={`px-2 py-1 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors tabular-nums ${
                      active
                        ? "bg-accent text-[var(--accent-fg)]"
                        : "surface-well ink-secondary hover:ink-primary"
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Action Row: 2-Step Confirmed RAM Boost + Season Milestone Snapshot */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleConfirmBatchBoost}
              disabled={
                readOnlyMode ||
                !connected ||
                applyingBoost ||
                plannedEdits.length === 0
              }
              className={`h-9 px-4 rounded-xl text-[12.5px] inline-flex items-center gap-2 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed transition-all ${
                confirmBoostArmed
                  ? "bg-amber-500 text-slate-950 font-bold hover:brightness-105"
                  : "btn-primary"
              }`}
            >
              {applyingBoost ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : confirmBoostArmed ? (
                <Check className="w-4 h-4" />
              ) : (
                <Zap className="w-4 h-4" />
              )}
              {applyingBoost
                ? "Đang ghi RAM..."
                : confirmBoostArmed
                ? `Xác nhận ghi ${plannedEdits.length} trường (${affectedClubCount} CLB)?`
                : "Nâng cấp Hạ tầng CLB Quốc gia (RAM)"}
            </button>

            {confirmBoostArmed && !applyingBoost && (
              <button
                type="button"
                onClick={() => setConfirmBoostArmed(false)}
                className="btn-tonal h-9 px-3 rounded-xl text-[12px] cursor-pointer"
              >
                Hủy
              </button>
            )}

            <span className="text-[11.5px] ink-muted tabular-nums">
              {plannedEdits.length > 0
                ? `${plannedEdits.length} trường cần nâng trên ${affectedClubCount} CLB`
                : "Tất cả CLB đã chọn đều đạt hoặc vượt mục tiêu"}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={snapshotNote}
              onChange={(e) => setSnapshotNote(e.target.value)}
              placeholder="Ghi chú mốc mùa giải (tùy chọn)..."
              className="h-9 px-3 rounded-xl surface-well text-[12px] ink-primary placeholder:ink-muted outline-none w-56"
            />
            <button
              type="button"
              onClick={handleCaptureSnapshot}
              disabled={!selectedNation || savingSnapshot}
              className="btn-tonal h-9 px-3.5 rounded-xl text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
            >
              {savingSnapshot ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Camera className="w-3.5 h-3.5 text-accent" />
              )}
              Chụp mốc Mùa giải
            </button>
          </div>
        </div>
      </div>

      {/* Dense Standard Domestic Clubs Table */}
      <div className="surface-card rounded-2xl overflow-hidden">
        <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h3 className="text-[13.5px] font-bold ink-primary">
              CLB Quốc nội{" "}
              {selectedNation ? `— ${selectedNation.name}` : ""}
            </h3>
            <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold surface-elevated ink-secondary tabular-nums">
              {visibleClubs.length}
              {clubScanMeta.totalMatched > clubs.length
                ? ` / ${clubScanMeta.totalMatched}`
                : ""}{" "}
              CLB
            </span>
            {clubScanMeta.elapsedMs !== null && (
              <span className="px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-emerald-500/14 text-emerald-400 tabular-nums">
                RAM {clubScanMeta.elapsedMs}ms
              </span>
            )}
            {(clubScanMeta.maleCount > 0 || clubScanMeta.femaleCount > 0) && (
              <div className="inline-flex items-center gap-0.5 p-0.5 rounded-lg surface-well">
                {(
                  [
                    { id: "male", label: `Nam (${clubScanMeta.maleCount})` },
                    { id: "female", label: `Nữ (${clubScanMeta.femaleCount})` },
                    {
                      id: "all",
                      label: `Tất cả (${clubScanMeta.maleCount + clubScanMeta.femaleCount})`,
                    },
                  ] as const
                ).map((g) => {
                  const active = clubGenderFilter === g.id;
                  return (
                    <button
                      key={g.id}
                      type="button"
                      disabled={loadingClubs}
                      onClick={() => {
                        setClubGenderFilter(g.id);
                        if (selectedNation) {
                          void loadDomesticClubs(selectedNation, g.id);
                        }
                      }}
                      className={`h-6 px-2 rounded-md text-[10.5px] font-semibold transition-colors cursor-pointer disabled:opacity-50 ${
                        active
                          ? "bg-accent-soft text-accent"
                          : "ink-muted hover:ink-primary"
                      }`}
                    >
                      {g.label}
                    </button>
                  );
                })}
              </div>
            )}
            {infraSummary.totalBalance !== 0 && (
              <span className="text-[11px] ink-muted tabular-nums">
                Tổng quỹ: {formatMoney(infraSummary.totalBalance, currencySymbol)} · Rep TB:{" "}
                {infraSummary.avgReputation.toLocaleString("en-US")}
              </span>
            )}
            {enrichProgress && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-accent-soft text-accent tabular-nums">
                <Loader2 className="w-3 h-3 animate-spin" />
                Nạp RAM {enrichProgress.done}/{enrichProgress.total} (cap 4)
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Filter loaded clubs */}
            <div className="flex items-center gap-1.5 px-2.5 h-8 rounded-lg surface-well">
              <Search className="w-3.5 h-3.5 ink-muted" />
              <input
                type="text"
                value={clubTableFilter}
                onChange={(e) => setClubTableFilter(e.target.value)}
                placeholder="Lọc bảng CLB..."
                className="w-36 bg-transparent text-[11.5px] ink-primary placeholder:ink-muted outline-none"
              />
              {clubTableFilter && (
                <button
                  type="button"
                  onClick={() => setClubTableFilter("")}
                  className="ink-muted hover:ink-primary cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            {/* Quick Add Club by Name */}
            <div className="flex items-center gap-1">
              <input
                type="text"
                value={addClubQuery}
                onChange={(e) => setAddClubQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") handleSearchExtraClubs();
                }}
                placeholder="Tìm thêm CLB theo tên..."
                className="w-40 h-8 px-2.5 rounded-lg surface-well text-[11.5px] ink-primary placeholder:ink-muted outline-none"
              />
              <button
                type="button"
                onClick={handleSearchExtraClubs}
                disabled={!connected || searchingExtraClubs || addClubQuery.trim().length < 2}
                className="btn-tonal h-8 px-2.5 rounded-lg text-[11.5px] inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
              >
                {searchingExtraClubs ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <Plus className="w-3 h-3" />
                )}
                Thêm
              </button>
            </div>
          </div>
        </div>

        {/* Extra Club Search Results Strip */}
        {extraClubHits.length > 0 && (
          <div className="px-4 pb-2.5 flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] ink-muted mr-1">Thêm vào danh sách:</span>
            {extraClubHits.slice(0, 8).map((hit) => (
              <button
                key={hit.uid}
                type="button"
                onClick={() => handlePinExtraClub(hit)}
                className="px-2.5 py-1 rounded-lg surface-elevated hover:bg-accent-soft text-[11.5px] ink-primary inline-flex items-center gap-1 cursor-pointer transition-colors"
              >
                <Plus className="w-3 h-3 text-accent" />
                {hit.name}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setExtraClubHits([])}
              className="btn-ghost px-2 py-1 rounded-lg text-[11px] cursor-pointer"
            >
              Đóng
            </button>
          </div>
        )}

        <div className="overflow-x-auto max-h-[420px] overflow-y-auto">
          <table className="w-full text-left border-collapse">
            <thead className="sticky top-0 z-10 surface-elevated text-[11px] font-semibold uppercase tracking-wide ink-secondary">
              <tr>
                <th className="py-2 pl-4 pr-2 w-9">
                  <button
                    type="button"
                    onClick={toggleSelectAllVisible}
                    className="inline-flex items-center justify-center ink-secondary hover:ink-primary cursor-pointer"
                    title={allVisibleSelected ? "Bỏ chọn tất cả" : "Chọn tất cả"}
                  >
                    {allVisibleSelected ? (
                      <CheckSquare className="w-4 h-4 text-accent" />
                    ) : (
                      <Square className="w-4 h-4" />
                    )}
                  </button>
                </th>
                <th className="py-2 px-2.5">Câu lạc bộ</th>
                <th className="py-2 px-2.5 text-right">Danh tiếng</th>
                <th className="py-2 px-2.5 text-right">Số dư</th>
                <th className="py-2 px-2.5">TRN /20</th>
                <th className="py-2 px-2.5">YTH /20</th>
                <th className="py-2 px-2.5">JC /20</th>
                <th className="py-2 px-2.5">YR /20</th>
                <th className="py-2 pl-2 pr-4 text-right">Mở</th>
              </tr>
            </thead>
            <tbody className="text-[12.5px]">
              {loadingClubs ? (
                <tr>
                  <td colSpan={9} className="py-10 text-center ink-secondary">
                    <div className="inline-flex items-center gap-2">
                      <Loader2 className="w-4 h-4 animate-spin text-accent" />
                      Đang tải danh sách CLB quốc nội...
                    </div>
                  </td>
                </tr>
              ) : visibleClubs.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-10 text-center ink-muted text-[12px]">
                    {connected
                      ? "Chưa có CLB nào được nạp — hãy chọn quốc gia hoặc dùng ô 'Tìm thêm CLB theo tên'."
                      : "Kết nối FM27 Bridge để tải danh sách CLB quốc nội."}
                  </td>
                </tr>
              ) : (
                visibleClubs.map((club) => {
                  const checked = selectedUids.has(club.uid);
                  return (
                    <tr
                      key={club.uid}
                      className="row-zebra row-interactive"
                    >
                      <td className="py-2 pl-4 pr-2">
                        <button
                          type="button"
                          onClick={() => toggleClubSelection(club.uid)}
                          className="inline-flex items-center justify-center cursor-pointer"
                          aria-label={`Chọn ${club.name}`}
                        >
                          {checked ? (
                            <CheckSquare className="w-4 h-4 text-accent" />
                          ) : (
                            <Square className="w-4 h-4 ink-muted" />
                          )}
                        </button>
                      </td>
                      <td className="py-2 px-2.5 max-w-[240px]">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <button
                            type="button"
                            onClick={() =>
                              onOpenEntity(club.refKey, club.name, "club")
                            }
                            className="font-semibold ink-primary hover:text-accent transition-colors text-left truncate min-w-0 cursor-pointer"
                          >
                            {club.name}
                          </button>
                          {club.isFemale && (
                            <span
                              className={`px-1.5 py-0.5 rounded text-[9.5px] font-bold shrink-0 ${
                                dark
                                  ? "bg-pink-500/20 text-pink-300"
                                  : "bg-pink-500/14 text-pink-700"
                              }`}
                            >
                              Nữ
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-2 px-2.5 text-right tabular-nums ink-secondary">
                        {typeof club.reputation === "number" && club.reputation > 0
                          ? club.reputation.toLocaleString("en-US")
                          : "—"}
                      </td>
                      <td className="py-2 px-2.5 text-right tabular-nums ink-secondary">
                        {formatMoney(club.balance, currencySymbol)}
                      </td>
                      <td className="py-2 px-2.5">
                        <FacilityCellBar value={club.trainingFacilities} dark={dark} />
                      </td>
                      <td className="py-2 px-2.5">
                        <FacilityCellBar value={club.youthFacilities} dark={dark} />
                      </td>
                      <td className="py-2 px-2.5">
                        <FacilityCellBar value={club.juniorCoaching} dark={dark} />
                      </td>
                      <td className="py-2 px-2.5">
                        <FacilityCellBar value={club.youthRecruitment} dark={dark} />
                      </td>
                      <td className="py-2 pl-2 pr-4 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            onOpenEntity(club.refKey, club.name, "club")
                          }
                          className="btn-ghost px-2 py-1 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <ExternalLink className="w-3 h-3" />
                          Mở
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Season Timeline Strip */}
      <div className="surface-card rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Camera className="w-4 h-4 text-accent" />
            <h3 className="text-[13.5px] font-bold ink-primary">
              Dòng thời gian Mùa giải{" "}
              {selectedNation ? `— ${selectedNation.name}` : ""}
            </h3>
            <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold surface-elevated ink-secondary tabular-nums">
              {nationSnapshots.length} mốc
            </span>
          </div>

          {progressDelta && progressDelta.hasBaseline && (
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="ink-muted">Tiến trình tổng:</span>
              <span className="px-2 py-0.5 rounded-full surface-elevated ink-primary font-semibold tabular-nums">
                TRN {progressDelta.deltaTraining >= 0 ? "+" : ""}
                {progressDelta.deltaTraining}
              </span>
              <span className="px-2 py-0.5 rounded-full surface-elevated ink-primary font-semibold tabular-nums">
                YTH {progressDelta.deltaYouth >= 0 ? "+" : ""}
                {progressDelta.deltaYouth}
              </span>
              <span className="px-2 py-0.5 rounded-full surface-elevated ink-primary font-semibold tabular-nums">
                JC {progressDelta.deltaJuniorCoaching >= 0 ? "+" : ""}
                {progressDelta.deltaJuniorCoaching}
              </span>
              <span className="px-2 py-0.5 rounded-full surface-elevated ink-primary font-semibold tabular-nums">
                YR {progressDelta.deltaYouthRecruitment >= 0 ? "+" : ""}
                {progressDelta.deltaYouthRecruitment}
              </span>
            </div>
          )}
        </div>

        {nationSnapshots.length === 0 ? (
          <div className="surface-well rounded-xl py-5 px-4 text-center text-[12px] ink-muted">
            Chưa có mốc mùa giải nào cho quốc gia & file save này. Bấm{" "}
            <span className="font-semibold ink-secondary">"Chụp mốc Mùa giải"</span>{" "}
            để bắt đầu theo dõi hành trình Build-a-Nation qua từng mùa!
          </div>
        ) : (
          <div className="flex gap-2.5 overflow-x-auto pb-1">
            {nationSnapshots.map((snap: BuildANationSnapshot, idx: number) => {
              const base = nationSnapshots[0];
              const dTrn =
                idx > 0
                  ? Math.round(
                      (snap.avgTrainingFacilities - base.avgTrainingFacilities) *
                        10
                    ) / 10
                  : null;
              const dYth =
                idx > 0
                  ? Math.round(
                      (snap.avgYouthFacilities - base.avgYouthFacilities) * 10
                    ) / 10
                  : null;

              return (
                <div
                  key={snap.id}
                  className="surface-elevated rounded-xl p-3 min-w-[230px] max-w-[260px] shrink-0 flex flex-col justify-between gap-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-1.5">
                        <span className="text-[12px] font-bold ink-primary tabular-nums">
                          {snap.capturedDate}
                        </span>
                        {idx === 0 && (
                          <span className="px-1.5 py-0.5 rounded text-[9.5px] font-bold bg-accent-soft text-accent uppercase">
                            Mốc gốc
                          </span>
                        )}
                      </div>
                      <div className="text-[10.5px] ink-muted tabular-nums">
                        {snap.clubsTracked} CLB theo dõi
                        {snap.domesticNewgenCount > 0
                          ? ` · ${snap.domesticNewgenCount} Newgen (PA ${snap.avgTopNewgenPa})`
                          : ""}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleDeleteSnapshot(snap.id)}
                      className="btn-ghost p-1 rounded-lg ink-muted hover:text-rose-400 cursor-pointer"
                      title="Xóa mốc này"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="grid grid-cols-4 gap-1 text-center">
                    {[
                      { k: "TRN", v: snap.avgTrainingFacilities },
                      { k: "YTH", v: snap.avgYouthFacilities },
                      { k: "JC", v: snap.avgJuniorCoaching },
                      { k: "YR", v: snap.avgYouthRecruitment },
                    ].map((m) => (
                      <div key={m.k} className="surface-well rounded-lg py-1">
                        <div className="text-[9.5px] ink-muted font-semibold">
                          {m.k}
                        </div>
                        <div className="text-[11.5px] font-bold ink-primary tabular-nums">
                          {m.v.toFixed(1)}
                        </div>
                      </div>
                    ))}
                  </div>

                  {idx > 0 && dTrn !== null && dYth !== null && (
                    <div className="flex items-center gap-1.5 text-[10.5px] tabular-nums">
                      <span
                        className={`font-semibold ${
                          dTrn >= 0 ? "text-emerald-400" : "text-rose-400"
                        }`}
                      >
                        TRN {dTrn >= 0 ? `+${dTrn}` : dTrn}
                      </span>
                      <span className="ink-muted">·</span>
                      <span
                        className={`font-semibold ${
                          dYth >= 0 ? "text-emerald-400" : "text-rose-400"
                        }`}
                      >
                        YTH {dYth >= 0 ? `+${dYth}` : dYth}
                      </span>
                    </div>
                  )}

                  {snap.notes && (
                    <p className="text-[11px] ink-secondary line-clamp-2 italic">
                      “{snap.notes}”
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

export default BuildANationPanel;
