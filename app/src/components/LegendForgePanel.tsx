import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Crown,
  ExternalLink,
  Flame,
  Globe,
  Loader2,
  Lock,
  Search,
  Shield,
  Sliders,
  Sparkles,
  UserCheck,
  Users,
  Zap,
} from "lucide-react";
import type {
  GlobalSearchResult,
  LegendBlueprint,
  RamLanguageEntry,
  SquadPlayer,
} from "../types";
import { bridgeApi, isEntityLoadAbortedError } from "../api";
import {
  buildLegendRamEdits,
  buildLegendRamReadRequests,
  clampScalePct,
  computeDefaultForgeOptions,
  computeLegendForgeDiff,
  computeScaledLegendPreview,
  getLegendPositionGroup,
  LEGEND_BLUEPRINTS,
  LEGEND_SCALE_MAX,
  LEGEND_SCALE_MIN,
  matchRecommendedLanguages,
  normalizeLegendForgeOptions,
  type LegendForgeOptions,
  type LegendPositionGroup,
} from "../utils/legendForge";

export interface LegendForgePanelProps {
  dark: boolean;
  connected: boolean;
  readOnlyMode?: boolean;
  squad: SquadPlayer[];
  onOpenEntity: (refKey: string, name: string) => void;
  onToast?: (
    title: string,
    detail?: string,
    tone?: "success" | "error" | "info" | "warning"
  ) => void;
  onAfterApply?: () => void;
}

interface SelectedTargetPlayer {
  uid: number;
  refKey: string;
  name: string;
  age?: number;
  position?: string;
  ca?: number;
  pa?: number;
  source: "squad" | "search";
}

interface ForgeApplyOutcome {
  ok: boolean;
  targetName: string;
  targetRefKey: string;
  blueprintName: string;
  written: number;
  skipped: number;
  fallbackNeeded: number;
  total: number;
  elapsedMs: number;
  languagesAdded: number;
  languagesAttempted: number;
  error?: string;
}

const POSITION_FILTER_TABS: readonly {
  id: LegendPositionGroup;
  label: string;
}[] = [
  { id: "ALL", label: "Tất cả" },
  { id: "GK", label: "GK" },
  { id: "DEF", label: "DEF" },
  { id: "MID", label: "MID" },
  { id: "ATT", label: "ATT" },
];

const SCALE_PRESETS: readonly {
  pct: number;
  label: string;
  shortTag: string;
}[] = [
  { pct: 80, label: "Thần đồng 80%", shortTag: "Wonderkid" },
  { pct: 90, label: "Ngôi sao 90%", shortTag: "World-Class" },
  { pct: 100, label: "Huyền thoại Đỉnh cao 100%", shortTag: "Prime" },
];

function getAttrToneClass(value: number, dark: boolean, inverse = false): string {
  if (inverse) {
    if (value <= 7) {
      return dark
        ? "bg-emerald-500/18 text-emerald-300"
        : "bg-emerald-500/15 text-emerald-700";
    }
    if (value <= 11) {
      return dark
        ? "bg-amber-500/16 text-amber-300"
        : "bg-amber-500/15 text-amber-700";
    }
    return dark
      ? "bg-rose-500/18 text-rose-300"
      : "bg-rose-500/15 text-rose-700";
  }

  if (value >= 18) {
    return dark
      ? "bg-emerald-500/20 text-emerald-300"
      : "bg-emerald-500/15 text-emerald-700";
  }
  if (value >= 15) {
    return dark
      ? "bg-sky-500/18 text-sky-300"
      : "bg-sky-500/14 text-sky-700";
  }
  if (value >= 12) {
    return dark
      ? "bg-amber-500/15 text-amber-300"
      : "bg-amber-500/14 text-amber-700";
  }
  return "surface-elevated ink-secondary";
}

function getPositionBadgeClass(group: Exclude<LegendPositionGroup, "ALL">, dark: boolean): string {
  switch (group) {
    case "GK":
      return dark
        ? "bg-amber-500/20 text-amber-300"
        : "bg-amber-500/16 text-amber-700";
    case "DEF":
      return dark
        ? "bg-sky-500/20 text-sky-300"
        : "bg-sky-500/15 text-sky-700";
    case "MID":
      return dark
        ? "bg-emerald-500/20 text-emerald-300"
        : "bg-emerald-500/15 text-emerald-700";
    case "ATT":
      return dark
        ? "bg-rose-500/20 text-rose-300"
        : "bg-rose-500/15 text-rose-700";
  }
}

export const LegendForgePanel: React.FC<LegendForgePanelProps> = ({
  dark,
  connected,
  readOnlyMode = false,
  squad,
  onOpenEntity,
  onToast,
  onAfterApply,
}) => {
  const [posFilter, setPosFilter] = useState<LegendPositionGroup>("ALL");
  const [selectedBpId, setSelectedBpId] = useState<string>(
    LEGEND_BLUEPRINTS[0]?.id ?? "messi_2012"
  );

  const selectedBlueprint: LegendBlueprint = useMemo(
    () =>
      LEGEND_BLUEPRINTS.find((bp) => bp.id === selectedBpId) ??
      LEGEND_BLUEPRINTS[0],
    [selectedBpId]
  );

  const [options, setOptions] = useState<LegendForgeOptions>(() =>
    computeDefaultForgeOptions(LEGEND_BLUEPRINTS[0], 100)
  );

  // Target player selection (Squad quick-picker + Global live search)
  const [pickerTab, setPickerTab] = useState<"squad" | "search">("squad");
  const [target, setTarget] = useState<SelectedTargetPlayer | null>(() => {
    const first = squad[0];
    if (!first) return null;
    return {
      uid: first.uid,
      refKey: first.refKey,
      name: first.name,
      age: first.age,
      position: first.position,
      ca: first.ca,
      pa: first.pa,
      source: "squad",
    };
  });

  // Auto-select first squad player when squad finishes loading and nothing is picked yet
  useEffect(() => {
    if (!target && squad.length > 0) {
      const first = squad[0];
      setTarget({
        uid: first.uid,
        refKey: first.refKey,
        name: first.name,
        age: first.age,
        position: first.position,
        ca: first.ca,
        pa: first.pa,
        source: "squad",
      });
    }
  }, [squad, target]);

  // Global search state
  const [searchQuery, setSearchQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchResults, setSearchResults] = useState<GlobalSearchResult[]>([]);
  const searchSeqRef = useRef(0);

  // Live current RAM stats for diff badges
  const [liveSnapshot, setLiveSnapshot] = useState<{
    ca?: number;
    pa?: number;
    attributes: Record<string, number>;
  } | null>(null);
  const [readingSnapshot, setReadingSnapshot] = useState(false);

  // Execution & 2-step safety confirmation state
  const [confirmArmed, setConfirmArmed] = useState(false);
  const [applying, setApplying] = useState(false);
  const [lastOutcome, setLastOutcome] = useState<ForgeApplyOutcome | null>(null);
  const ramLangsCacheRef = useRef<RamLanguageEntry[] | null>(null);

  // Sync CA/PA defaults when blueprint changes (preserve applyHidden/applyLanguages & scalePct)
  const handleSelectBlueprint = (bp: LegendBlueprint) => {
    setSelectedBpId(bp.id);
    setOptions((prev) =>
      computeDefaultForgeOptions(bp, prev.scalePct, {
        applyHidden: prev.applyHidden,
        applyLanguages: prev.applyLanguages,
      })
    );
    setConfirmArmed(false);
  };

  // Sync CA/PA cleanly whenever scale changes
  const handleScaleChange = (nextPct: number) => {
    const clamped = clampScalePct(nextPct);
    setOptions((prev) =>
      computeDefaultForgeOptions(selectedBlueprint, clamped, {
        applyHidden: prev.applyHidden,
        applyLanguages: prev.applyLanguages,
      })
    );
    setConfirmArmed(false);
  };

  const handleCaChange = (raw: string) => {
    const num = parseInt(raw, 10);
    setOptions((prev) => {
      const nextCa = Number.isFinite(num) ? Math.max(1, Math.min(200, num)) : 1;
      return {
        ...prev,
        targetCa: nextCa,
        targetPa: Math.max(nextCa, prev.targetPa),
      };
    });
    setConfirmArmed(false);
  };

  const handlePaChange = (raw: string) => {
    const num = parseInt(raw, 10);
    setOptions((prev) => {
      const nextPa = Number.isFinite(num)
        ? Math.max(prev.targetCa, Math.min(200, num))
        : prev.targetCa;
      return {
        ...prev,
        targetPa: nextPa,
      };
    });
    setConfirmArmed(false);
  };

  // Debounced live global search when user types in search mode
  useEffect(() => {
    if (pickerTab !== "search") return;
    const q = searchQuery.trim();
    if (q.length < 2) {
      setSearchResults([]);
      setSearchError(null);
      setSearching(false);
      return;
    }
    if (!connected) {
      setSearchError("Cần kết nối FM27 Bridge để tìm cầu thủ toàn cầu.");
      setSearching(false);
      return;
    }

    const seq = ++searchSeqRef.current;
    setSearching(true);
    setSearchError(null);

    const timer = window.setTimeout(async () => {
      try {
        const res = await bridgeApi.globalSearch(
          q,
          18,
          () => searchSeqRef.current !== seq
        );
        if (searchSeqRef.current !== seq) return;
        const persons = (res.results ?? []).filter((r) => r.kind === "person");
        setSearchResults(persons);
        if (!res.ok && res.error) {
          setSearchError(res.error);
        }
      } catch (err) {
        if (searchSeqRef.current !== seq || isEntityLoadAbortedError(err)) return;
        setSearchError(err instanceof Error ? err.message : String(err));
      } finally {
        if (searchSeqRef.current === seq) {
          setSearching(false);
        }
      }
    }, 280);

    return () => {
      window.clearTimeout(timer);
    };
  }, [pickerTab, searchQuery, connected]);

  // Read live RAM attribute snapshot for the selected target player (best-effort for diff preview)
  useEffect(() => {
    if (!connected || !target || target.uid <= 0) {
      setLiveSnapshot(null);
      setReadingSnapshot(false);
      return;
    }

    let cancelled = false;
    setReadingSnapshot(true);

    const reqs = buildLegendRamReadRequests(
      { uid: target.uid, refKey: target.refKey },
      selectedBlueprint
    );

    bridgeApi
      .ramDirectBatch(reqs)
      .then((res) => {
        if (cancelled) return;
        const attrs: Record<string, number> = {};
        let caVal: number | undefined = target.ca;
        let paVal: number | undefined = target.pa;

        for (const item of res.results ?? []) {
          if (!item?.ok || !item.key || item.value === undefined) continue;
          const num = parseInt(item.value, 10);
          if (!Number.isFinite(num)) continue;
          if (item.key === "ca") caVal = num;
          else if (item.key === "pa") paVal = num;
          else attrs[item.key] = num;
        }
        setLiveSnapshot({ ca: caVal, pa: paVal, attributes: attrs });
      })
      .catch(() => {
        if (!cancelled) setLiveSnapshot(null);
      })
      .finally(() => {
        if (!cancelled) setReadingSnapshot(false);
      });

    return () => {
      cancelled = true;
    };
  }, [connected, target?.uid, target?.refKey, selectedBlueprint]);

  // Position filter counts & filtered blueprints
  const groupCounts = useMemo(() => {
    const counts: Record<LegendPositionGroup, number> = {
      ALL: LEGEND_BLUEPRINTS.length,
      GK: 0,
      DEF: 0,
      MID: 0,
      ATT: 0,
    };
    for (const bp of LEGEND_BLUEPRINTS) {
      counts[getLegendPositionGroup(bp)] += 1;
    }
    return counts;
  }, []);

  const filteredBlueprints = useMemo(() => {
    if (posFilter === "ALL") return LEGEND_BLUEPRINTS;
    return LEGEND_BLUEPRINTS.filter(
      (bp) => getLegendPositionGroup(bp) === posFilter
    );
  }, [posFilter]);

  const normalizedOptions = useMemo(
    () => normalizeLegendForgeOptions(options),
    [options]
  );

  const preview = useMemo(
    () => computeScaledLegendPreview(selectedBlueprint, normalizedOptions),
    [selectedBlueprint, normalizedOptions]
  );

  const diffSummary = useMemo(
    () =>
      computeLegendForgeDiff(preview, {
        ca: liveSnapshot?.ca ?? target?.ca,
        pa: liveSnapshot?.pa ?? target?.pa,
        attributes: liveSnapshot?.attributes,
      }),
    [preview, liveSnapshot, target?.ca, target?.pa]
  );

  const canExecute = Boolean(
    connected && !readOnlyMode && target && target.uid > 0 && !applying
  );

  const handleSelectSquadPlayer = (refKey: string) => {
    const found = squad.find((p) => p.refKey === refKey);
    if (!found) return;
    setTarget({
      uid: found.uid,
      refKey: found.refKey,
      name: found.name,
      age: found.age,
      position: found.position,
      ca: found.ca,
      pa: found.pa,
      source: "squad",
    });
    setConfirmArmed(false);
    setLastOutcome(null);
  };

  const handleSelectSearchResult = (hit: GlobalSearchResult) => {
    const squadMatch = squad.find((p) => p.uid === hit.uid || p.refKey === hit.refKey);
    setTarget({
      uid: hit.uid,
      refKey: hit.refKey,
      name: hit.name,
      age: squadMatch?.age,
      position: squadMatch?.position ?? hit.category,
      ca: squadMatch?.ca,
      pa: squadMatch?.pa,
      source: "search",
    });
    setConfirmArmed(false);
    setLastOutcome(null);
  };

  const handleExecuteForge = async () => {
    if (!canExecute || !target) return;
    setApplying(true);
    setLastOutcome(null);

    try {
      const edits = buildLegendRamEdits(
        { uid: target.uid, refKey: target.refKey },
        selectedBlueprint,
        normalizedOptions
      );

      if (edits.length === 0) {
        throw new Error("Không tạo được danh sách chỉ số RAM hợp lệ cho mục tiêu này.");
      }

      const batchRes = await bridgeApi.ramDirectBatch(edits);
      let languagesAdded = 0;
      let languagesAttempted = 0;

      if (
        normalizedOptions.applyLanguages &&
        selectedBlueprint.recommendedLanguages.length > 0 &&
        target.refKey
      ) {
        try {
          if (!ramLangsCacheRef.current) {
            const langRes = await bridgeApi.getRamLanguages();
            if (langRes.ok && Array.isArray(langRes.languages)) {
              ramLangsCacheRef.current = langRes.languages;
            }
          }
          const matchedLangs = matchRecommendedLanguages(
            selectedBlueprint.recommendedLanguages,
            ramLangsCacheRef.current ?? []
          );
          languagesAttempted = matchedLangs.length;
          for (const lang of matchedLangs) {
            const addRes = await bridgeApi.bulkAddLanguage({
              refKeys: [target.refKey],
              languageRefKey: lang.refKey,
              languageDbIndex: lang.dbIndex,
              proficiency: 20,
            });
            if (addRes.ok && addRes.added > 0) {
              languagesAdded += addRes.added;
            }
          }
        } catch {
          // Language addition is optional enhancement; never fail the primary RAM forge
        }
      }

      const outcome: ForgeApplyOutcome = {
        ok: batchRes.ok || batchRes.applied + batchRes.skipped > 0,
        targetName: target.name,
        targetRefKey: target.refKey,
        blueprintName: selectedBlueprint.name,
        written: batchRes.applied,
        skipped: batchRes.skipped,
        fallbackNeeded: batchRes.fallbackNeeded,
        total: batchRes.total,
        elapsedMs: batchRes.elapsedMs,
        languagesAdded,
        languagesAttempted,
        error: batchRes.error,
      };

      setLastOutcome(outcome);
      setConfirmArmed(false);

      // Update local target & snapshot immediately so UI reflects new stats
      setTarget((prev) =>
        prev
          ? {
              ...prev,
              ca: preview.targetCa,
              pa: preview.targetPa,
            }
          : prev
      );
      setLiveSnapshot({
        ca: preview.targetCa,
        pa: preview.targetPa,
        attributes: {
          ...preview.attributes,
          ...(preview.applyHidden ? preview.hidden : {}),
        },
      });

      if (outcome.ok) {
        onToast?.(
          `Đã đúc ${selectedBlueprint.name}`,
          `Ghi ${outcome.written}/${outcome.total} chỉ số RAM lên ${target.name} (${outcome.elapsedMs}ms)${
            languagesAdded > 0 ? ` · +${languagesAdded} ngôn ngữ` : ""
          }`,
          outcome.fallbackNeeded > 0 ? "warning" : "success"
        );
        onAfterApply?.();
      } else {
        onToast?.(
          "Đúc Huyền thoại thất bại",
          outcome.error || "FM27 Bridge từ chối ghi batch RAM.",
          "error"
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setLastOutcome({
        ok: false,
        targetName: target.name,
        targetRefKey: target.refKey,
        blueprintName: selectedBlueprint.name,
        written: 0,
        skipped: 0,
        fallbackNeeded: preview.totalRamEdits,
        total: preview.totalRamEdits,
        elapsedMs: 0,
        languagesAdded: 0,
        languagesAttempted: 0,
        error: msg,
      });
      onToast?.("Lỗi ghi RAM Xưởng Đúc", msg, "error");
    } finally {
      setApplying(false);
    }
  };

  const displayTargetCa = liveSnapshot?.ca ?? target?.ca;
  const displayTargetPa = liveSnapshot?.pa ?? target?.pa;

  return (
    <div className="space-y-4 animate-enter">
      {/* Header strip */}
      <div className="surface-card rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-accent-soft text-accent flex items-center justify-center shrink-0">
            <Crown className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-[16px] font-bold ink-primary tracking-tight">
                Xưởng Đúc Huyền thoại &amp; Thần đồng
              </h2>
              <span className="px-2 py-0.5 rounded-full bg-accent-soft text-accent text-[10.5px] font-bold">
                10 Bản thiết kế · RAM Trực tiếp
              </span>
            </div>
            <p className="text-[12px] ink-secondary mt-0.5">
              Chọn mẫu huyền thoại bóng đá, tinh chỉnh tỷ lệ 60%–100% và ghi thẳng chỉ số vào RAM cho bất kỳ cầu thủ nào trong save.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 text-[11.5px]">
          <span
            className={`px-2.5 py-1 rounded-full font-semibold inline-flex items-center gap-1.5 ${
              connected
                ? dark
                  ? "bg-emerald-500/15 text-emerald-300"
                  : "bg-emerald-500/12 text-emerald-700"
                : dark
                  ? "bg-rose-500/15 text-rose-300"
                  : "bg-rose-500/12 text-rose-700"
            }`}
          >
            <Zap className="w-3.5 h-3.5" />
            {connected ? "RAM Bridge Sẵn sàng" : "Chưa kết nối Bridge"}
          </span>
          {readOnlyMode && (
            <span
              className={`px-2.5 py-1 rounded-full font-semibold inline-flex items-center gap-1.5 ${
                dark
                  ? "bg-amber-500/18 text-amber-300"
                  : "bg-amber-500/15 text-amber-700"
              }`}
            >
              <Lock className="w-3.5 h-3.5" />
              Chỉ đọc
            </span>
          )}
        </div>
      </div>

      {/* Main 2-Column Borderless Tonal Layout */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        {/* LEFT COLUMN: Blueprint Gallery */}
        <section className="xl:col-span-5 surface-card rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-accent" />
              <h3 className="text-[13.5px] font-bold ink-primary">
                Thư viện Bản thiết kế
              </h3>
            </div>
            <span className="text-[11px] ink-muted tabular-nums">
              {filteredBlueprints.length}/{LEGEND_BLUEPRINTS.length} mẫu
            </span>
          </div>

          {/* Position Filter Pills */}
          <div className="surface-well rounded-xl p-1 flex items-center gap-1 overflow-x-auto no-scrollbar">
            {POSITION_FILTER_TABS.map((tab) => {
              const active = posFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setPosFilter(tab.id)}
                  className={`flex-1 min-w-[54px] h-7.5 px-2.5 rounded-lg text-[11.5px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer transition-colors ${
                    active
                      ? "bg-accent-soft text-accent"
                      : "ink-secondary hover:ink-primary"
                  }`}
                >
                  <span>{tab.label}</span>
                  <span className="text-[10px] opacity-75 tabular-nums">
                    {groupCounts[tab.id]}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Blueprint Cards List */}
          <div className="space-y-2 max-h-[720px] overflow-y-auto pr-1">
            {filteredBlueprints.map((bp) => {
              const isSelected = bp.id === selectedBlueprint.id;
              const group = getLegendPositionGroup(bp);
              return (
                <button
                  key={bp.id}
                  type="button"
                  onClick={() => handleSelectBlueprint(bp)}
                  className={`w-full text-left rounded-xl p-3 cursor-pointer transition-all ${
                    isSelected
                      ? "bg-accent-soft"
                      : "surface-elevated hover:opacity-95"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span
                          className={`text-[13px] font-bold truncate ${
                            isSelected ? "text-accent" : "ink-primary"
                          }`}
                        >
                          {bp.name}
                        </span>
                      </div>
                      <p className="text-[11px] ink-muted mt-0.5 truncate">
                        {bp.era}
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${getPositionBadgeClass(
                          group,
                          dark
                        )}`}
                      >
                        {bp.primaryPosition}
                      </span>
                      <span className="px-2 py-0.5 rounded-md surface-well text-[10.5px] font-bold ink-primary tabular-nums">
                        {bp.ca}/{bp.pa}
                      </span>
                    </div>
                  </div>

                  <p className="text-[11.5px] ink-secondary mt-1.5 font-medium">
                    {bp.archetype}
                  </p>

                  <div className="flex flex-wrap gap-1 mt-2">
                    {bp.highlights.map((hl) => (
                      <span
                        key={hl}
                        className={`px-2 py-0.5 rounded-md text-[10px] font-semibold ${
                          isSelected
                            ? dark
                              ? "bg-black/25 ink-primary"
                              : "bg-white/75 ink-primary"
                            : "surface-well ink-secondary"
                        }`}
                      >
                        {hl}
                      </span>
                    ))}
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* RIGHT COLUMN: Target Picker + Customizer + Live Preview + Execute */}
        <section className="xl:col-span-7 space-y-4">
          {/* 1. Target Player Picker */}
          <div className="surface-card rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <UserCheck className="w-4 h-4 text-accent" />
                <h3 className="text-[13.5px] font-bold ink-primary">
                  1. Chọn cầu thủ mục tiêu
                </h3>
              </div>

              <div className="surface-well rounded-xl p-1 inline-flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setPickerTab("squad")}
                  className={`h-7 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                    pickerTab === "squad"
                      ? "bg-accent-soft text-accent"
                      : "ink-secondary hover:ink-primary"
                  }`}
                >
                  <Users className="w-3.5 h-3.5" />
                  Đội hình ({squad.length})
                </button>
                <button
                  type="button"
                  onClick={() => setPickerTab("search")}
                  className={`h-7 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                    pickerTab === "search"
                      ? "bg-accent-soft text-accent"
                      : "ink-secondary hover:ink-primary"
                  }`}
                >
                  <Search className="w-3.5 h-3.5" />
                  Tìm toàn cầu
                </button>
              </div>
            </div>

            {pickerTab === "squad" ? (
              <div className="space-y-2">
                <select
                  aria-label="Chọn cầu thủ trong đội hình"
                  value={
                    target && squad.some((p) => p.refKey === target.refKey)
                      ? target.refKey
                      : ""
                  }
                  onChange={(e) => handleSelectSquadPlayer(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl surface-well ink-primary text-[12.5px] font-medium outline-none cursor-pointer"
                >
                  <option value="" disabled>
                    {squad.length > 0
                      ? "— Chọn cầu thủ từ đội hình hiện tại —"
                      : "— Chưa tải danh sách đội hình —"}
                  </option>
                  {squad.map((p) => (
                    <option key={p.refKey} value={p.refKey}>
                      {p.name} · {p.position || "?"} · {p.age ? `${p.age}t · ` : ""}
                      CA {p.ca} / PA {p.pa}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="surface-well rounded-xl px-3 h-10 flex items-center gap-2">
                  {searching ? (
                    <Loader2 className="w-4 h-4 text-accent animate-spin shrink-0" />
                  ) : (
                    <Search className="w-4 h-4 ink-muted shrink-0" />
                  )}
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Nhập tên bất kỳ cầu thủ nào trong save (VD: Yamal, Endrick, Quang Hai...)"
                    className="w-full bg-transparent ink-primary text-[12.5px] outline-none placeholder:ink-muted"
                  />
                </div>

                {searchError && (
                  <p className="text-[11.5px] text-rose-400">{searchError}</p>
                )}

                {searchResults.length > 0 && (
                  <div className="surface-well rounded-xl p-1.5 max-h-44 overflow-y-auto space-y-1">
                    {searchResults.map((hit) => {
                      const active = target?.refKey === hit.refKey;
                      return (
                        <button
                          key={hit.refKey}
                          type="button"
                          onClick={() => handleSelectSearchResult(hit)}
                          className={`w-full px-2.5 py-2 rounded-lg text-left flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                            active
                              ? "bg-accent-soft text-accent"
                              : "row-interactive ink-primary"
                          }`}
                        >
                          <div className="min-w-0">
                            <span className="text-[12.5px] font-semibold block truncate">
                              {hit.name}
                            </span>
                            <span className="text-[10.5px] ink-muted">
                              UID #{hit.uid}
                              {hit.category ? ` · ${hit.category}` : ""}
                            </span>
                          </div>
                          <span className="text-[10.5px] font-semibold px-2 py-0.5 rounded-md surface-elevated ink-secondary shrink-0">
                            {active ? "Đang chọn" : "Chọn"}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}

                {!searching &&
                  searchQuery.trim().length >= 2 &&
                  searchResults.length === 0 &&
                  !searchError && (
                    <p className="text-[11.5px] ink-muted">
                      Không tìm thấy cầu thủ phù hợp với “{searchQuery.trim()}”.
                    </p>
                  )}
              </div>
            )}

            {/* Selected Target Player Summary Strip */}
            {target ? (
              <div className="surface-elevated rounded-xl p-3 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[13.5px] font-bold ink-primary truncate">
                      {target.name}
                    </span>
                    {target.position && (
                      <span className="px-2 py-0.5 rounded-md surface-well text-[10.5px] font-bold ink-secondary">
                        {target.position}
                      </span>
                    )}
                    {target.age !== undefined && (
                      <span className="text-[11.5px] ink-muted tabular-nums">
                        {target.age} tuổi
                      </span>
                    )}
                    <span className="text-[10.5px] ink-muted font-mono-code">
                      UID #{target.uid}
                    </span>
                  </div>
                  <div className="flex items-center gap-3 mt-1 text-[11.5px] ink-secondary tabular-nums">
                    <span>
                      CA hiện tại:{" "}
                      <strong className="ink-primary">
                        {displayTargetCa ?? "—"}
                      </strong>
                    </span>
                    <span>
                      PA hiện tại:{" "}
                      <strong className="ink-primary">
                        {displayTargetPa ?? "—"}
                      </strong>
                    </span>
                    {readingSnapshot && (
                      <span className="inline-flex items-center gap-1 text-[10.5px] text-accent">
                        <Loader2 className="w-3 h-3 animate-spin" />
                        Đang đọc RAM...
                      </span>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => onOpenEntity(target.refKey, target.name)}
                  className="btn-tonal h-8 px-3 rounded-xl text-[11.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Hồ sơ
                </button>
              </div>
            ) : (
              <div className="surface-well rounded-xl p-3 text-[12px] ink-muted">
                Hãy chọn một cầu thủ từ đội hình hoặc tìm kiếm toàn cầu để bắt đầu đúc.
              </div>
            )}
          </div>

          {/* 2. Forge Customizer */}
          <div className="surface-card rounded-2xl p-4 space-y-4">
            <div className="flex items-start justify-between gap-2 flex-wrap">
              <div>
                <div className="flex items-center gap-2">
                  <Sliders className="w-4 h-4 text-accent" />
                  <h3 className="text-[13.5px] font-bold ink-primary">
                    2. Tinh chỉnh Xưởng Đúc — {selectedBlueprint.name}
                  </h3>
                </div>
                <p className="text-[11.5px] ink-secondary mt-1 leading-relaxed">
                  {selectedBlueprint.description}
                </p>
              </div>
              <span className="px-2.5 py-1 rounded-lg surface-well text-[11px] font-semibold ink-secondary shrink-0">
                Tuổi gợi ý: {selectedBlueprint.recommendedAge}
              </span>
            </div>

            {/* Scale Presets + Tactile Slider */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-[11.5px] font-semibold ink-secondary">
                  Mức độ sức mạnh (Tỷ lệ chỉ số)
                </span>
                <span className="px-2.5 py-0.5 rounded-full bg-accent-soft text-accent text-[12px] font-bold tabular-nums">
                  {normalizedOptions.scalePct}%
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {SCALE_PRESETS.map((preset) => {
                  const active = normalizedOptions.scalePct === preset.pct;
                  return (
                    <button
                      key={preset.pct}
                      type="button"
                      onClick={() => handleScaleChange(preset.pct)}
                      className={`h-9 px-3 rounded-xl text-[11.5px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
                        active
                          ? "bg-accent-soft text-accent"
                          : "btn-tonal ink-secondary"
                      }`}
                    >
                      <Flame className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{preset.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-3 pt-0.5">
                <span className="text-[11px] ink-muted tabular-nums w-8">
                  {LEGEND_SCALE_MIN}%
                </span>
                <input
                  type="range"
                  aria-label="Tỷ lệ đúc chỉ số"
                  min={LEGEND_SCALE_MIN}
                  max={LEGEND_SCALE_MAX}
                  step={1}
                  value={normalizedOptions.scalePct}
                  onChange={(e) => handleScaleChange(Number(e.target.value))}
                  className="studio-slider flex-1"
                />
                <span className="text-[11px] ink-muted tabular-nums w-9 text-right">
                  {LEGEND_SCALE_MAX}%
                </span>
              </div>
            </div>

            {/* Target CA / PA numeric inputs */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="surface-well rounded-xl p-3 flex items-center justify-between gap-3">
                <div>
                  <span className="text-[11.5px] font-semibold ink-secondary block">
                    Target CA (1–200)
                  </span>
                  <span className="text-[10.5px] ink-muted">
                    Gốc bản thiết kế: {selectedBlueprint.ca}
                    {diffSummary.caDelta !== undefined && (
                      <span
                        className={`ml-1.5 font-semibold ${
                          diffSummary.caDelta >= 0
                            ? "text-emerald-400"
                            : "text-amber-400"
                        }`}
                      >
                        ({diffSummary.caDelta >= 0 ? "+" : ""}
                        {diffSummary.caDelta})
                      </span>
                    )}
                  </span>
                </div>
                <input
                  type="number"
                  min={1}
                  max={200}
                  value={normalizedOptions.targetCa}
                  onChange={(e) => handleCaChange(e.target.value)}
                  className="w-20 h-9 px-2.5 rounded-lg surface-elevated ink-primary text-center text-[14px] font-bold tabular-nums outline-none"
                />
              </label>

              <label className="surface-well rounded-xl p-3 flex items-center justify-between gap-3">
                <div>
                  <span className="text-[11.5px] font-semibold ink-secondary block">
                    Target PA (≥ CA)
                  </span>
                  <span className="text-[10.5px] ink-muted">
                    Gốc bản thiết kế: {selectedBlueprint.pa}
                    {diffSummary.paDelta !== undefined && (
                      <span
                        className={`ml-1.5 font-semibold ${
                          diffSummary.paDelta >= 0
                            ? "text-emerald-400"
                            : "text-amber-400"
                        }`}
                      >
                        ({diffSummary.paDelta >= 0 ? "+" : ""}
                        {diffSummary.paDelta})
                      </span>
                    )}
                  </span>
                </div>
                <input
                  type="number"
                  min={normalizedOptions.targetCa}
                  max={200}
                  value={normalizedOptions.targetPa}
                  onChange={(e) => handlePaChange(e.target.value)}
                  className="w-20 h-9 px-2.5 rounded-lg surface-elevated ink-primary text-center text-[14px] font-bold tabular-nums outline-none"
                />
              </label>
            </div>

            {/* Checkboxes */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <label className="surface-elevated rounded-xl p-3 flex items-start gap-2.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={normalizedOptions.applyHidden}
                  onChange={(e) => {
                    setOptions((prev) => ({
                      ...prev,
                      applyHidden: e.target.checked,
                    }));
                    setConfirmArmed(false);
                  }}
                  className="mt-0.5 accent-emerald-500 w-4 h-4 cursor-pointer shrink-0"
                />
                <div className="min-w-0">
                  <span className="text-[12px] font-semibold ink-primary block">
                    Ghi luôn chỉ số ẩn đỉnh cao (Pro/Con/ImpM/InjP thấp)
                  </span>
                  <span className="text-[10.5px] ink-muted">
                    +{preview.hiddenCount} chỉ số tính cách &amp; ẩn trực tiếp vào RAM
                  </span>
                </div>
              </label>

              <label className="surface-elevated rounded-xl p-3 flex items-start gap-2.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={normalizedOptions.applyLanguages}
                  onChange={(e) => {
                    setOptions((prev) => ({
                      ...prev,
                      applyLanguages: e.target.checked,
                    }));
                    setConfirmArmed(false);
                  }}
                  className="mt-0.5 accent-emerald-500 w-4 h-4 cursor-pointer shrink-0"
                />
                <div className="min-w-0">
                  <span className="text-[12px] font-semibold ink-primary flex items-center gap-1.5">
                    <Globe className="w-3.5 h-3.5 text-accent shrink-0" />
                    Thêm ngôn ngữ gợi ý (RAM)
                  </span>
                  <span className="text-[10.5px] ink-muted block mt-0.5 truncate">
                    {selectedBlueprint.recommendedLanguages.join(", ")}
                  </span>
                </div>
              </label>
            </div>
          </div>

          {/* 3. Live Attribute Preview Grid */}
          <div className="surface-card rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <Shield className="w-4 h-4 text-accent" />
                <h3 className="text-[13.5px] font-bold ink-primary">
                  3. Xem trước chỉ số sẽ ghi ({preview.attributeCount} chỉ số chính)
                </h3>
              </div>

              <span className="px-2.5 py-1 rounded-full bg-accent-soft text-accent text-[11px] font-bold tabular-nums">
                Tổng {preview.totalRamEdits} lần ghi RAM
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-1.5">
              {diffSummary.attributes.map((item) => (
                <div
                  key={item.key}
                  className="surface-well rounded-xl px-2.5 py-2 flex items-center justify-between gap-1.5"
                >
                  <span className="text-[11px] ink-secondary truncate">
                    {item.label}
                  </span>
                  <div className="flex items-center gap-1 shrink-0">
                    {item.delta !== undefined && item.delta !== 0 && (
                      <span
                        className={`text-[9.5px] font-bold tabular-nums ${
                          item.delta > 0 ? "text-emerald-400" : "text-amber-400"
                        }`}
                      >
                        {item.delta > 0 ? `+${item.delta}` : item.delta}
                      </span>
                    )}
                    <span
                      className={`min-w-[26px] px-1.5 py-0.5 rounded-md text-center text-[11.5px] font-extrabold tabular-nums ${getAttrToneClass(
                        item.after,
                        dark
                      )}`}
                    >
                      {item.after}
                    </span>
                  </div>
                </div>
              ))}
            </div>

            {/* Hidden Stats Strip */}
            <div
              className={`surface-elevated rounded-xl p-3 space-y-2 transition-opacity ${
                normalizedOptions.applyHidden ? "opacity-100" : "opacity-45"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold ink-secondary uppercase tracking-wider">
                  Chỉ số ẩn &amp; Tính cách{" "}
                  {normalizedOptions.applyHidden ? "(Sẽ ghi)" : "(Bỏ qua)"}
                </span>
                <span className="text-[10.5px] ink-muted">
                  InjP thấp = ít chấn thương
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                {diffSummary.hidden.map((h) => {
                  const isInverse = h.key === "injury_proneness";
                  return (
                    <div
                      key={h.key}
                      className="surface-well rounded-lg px-2 py-1.5 flex items-center justify-between gap-1"
                    >
                      <span className="text-[10.5px] ink-secondary truncate">
                        {h.label}
                      </span>
                      <span
                        className={`min-w-[24px] px-1.5 py-0.5 rounded-md text-center text-[11px] font-bold tabular-nums ${getAttrToneClass(
                          h.after,
                          dark,
                          isInverse
                        )}`}
                      >
                        {h.after}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* 4. Safety & 2-Step Execute Bar */}
          <div className="surface-card rounded-2xl p-4 space-y-3">
            {readOnlyMode && (
              <div
                className={`rounded-xl p-3 flex items-start gap-2.5 text-[12px] ${
                  dark
                    ? "bg-amber-500/15 text-amber-200"
                    : "bg-amber-500/12 text-amber-800"
                }`}
              >
                <Lock className="w-4 h-4 mt-0.5 shrink-0" />
                <div>
                  <strong className="font-bold">Chế độ Chỉ Đọc đang bật.</strong>{" "}
                  Mọi thao tác ghi RAM của Xưởng Đúc đã bị khóa an toàn. Hãy tắt Chỉ Đọc trong Cài đặt nếu bạn muốn áp dụng.
                </div>
              </div>
            )}

            {!connected && (
              <div
                className={`rounded-xl p-3 flex items-start gap-2.5 text-[12px] ${
                  dark
                    ? "bg-rose-500/15 text-rose-200"
                    : "bg-rose-500/12 text-rose-800"
                }`}
              >
                <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
                <div>
                  <strong className="font-bold">Chưa kết nối FM27 Bridge.</strong>{" "}
                  Hãy mở game FM27 và đợi trạng thái kết nối xanh để thực hiện ghi trực tiếp vào RAM.
                </div>
              </div>
            )}

            {/* 2-Step Confirmation Action Bar */}
            {!confirmArmed ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="text-[12px] ink-secondary">
                  {target ? (
                    <>
                      Sẵn sàng đúc{" "}
                      <strong className="ink-primary">
                        {selectedBlueprint.name}
                      </strong>{" "}
                      ({normalizedOptions.scalePct}%) lên{" "}
                      <strong className="text-accent">{target.name}</strong> ·{" "}
                      <span className="tabular-nums font-semibold ink-primary">
                        {preview.totalRamEdits} chỉ số RAM
                      </span>
                    </>
                  ) : (
                    "Chọn cầu thủ mục tiêu ở bước 1 để kích hoạt nút Đúc."
                  )}
                </div>

                <button
                  type="button"
                  disabled={!canExecute}
                  onClick={() => setConfirmArmed(true)}
                  className="btn-primary h-10 px-4 rounded-xl text-[12.5px] inline-flex items-center gap-2 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed shrink-0"
                >
                  <Crown className="w-4 h-4" />
                  Đúc Huyền thoại (Ghi RAM)
                </button>
              </div>
            ) : (
              <div
                className={`rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3 ${
                  dark ? "bg-amber-500/14" : "bg-amber-500/12"
                }`}
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  <AlertTriangle className="w-4 h-4 text-amber-400 mt-0.5 shrink-0" />
                  <div className="text-[12px] ink-primary">
                    <div className="font-bold">
                      Xác nhận ghi {preview.totalRamEdits} chỉ số lên{" "}
                      {target?.name}
                    </div>
                    <p className="text-[11px] ink-secondary mt-0.5">
                      CA → {preview.targetCa}, PA → {preview.targetPa}
                      {normalizedOptions.applyHidden
                        ? " + 8 chỉ số ẩn đỉnh cao"
                        : ""}
                      {normalizedOptions.applyLanguages
                        ? ` + Ngôn ngữ (${selectedBlueprint.recommendedLanguages.join(", ")})`
                        : ""}
                      . Thao tác ghi trực tiếp vào RAM FM27.
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={applying}
                    onClick={() => setConfirmArmed(false)}
                    className="btn-tonal h-9 px-3.5 rounded-xl text-[12px] font-semibold cursor-pointer disabled:opacity-45"
                  >
                    Hủy
                  </button>
                  <button
                    type="button"
                    disabled={!canExecute}
                    onClick={handleExecuteForge}
                    className="btn-primary h-9 px-4 rounded-xl text-[12px] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
                  >
                    {applying ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        Đang ghi RAM...
                      </>
                    ) : (
                      <>
                        <Zap className="w-3.5 h-3.5" />
                        Xác nhận ghi {preview.totalRamEdits} chỉ số lên{" "}
                        {target?.name}
                      </>
                    )}
                  </button>
                </div>
              </div>
            )}

            {/* Exact Result Banner */}
            {lastOutcome && (
              <div
                className={`rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3 ${
                  lastOutcome.ok
                    ? dark
                      ? "bg-emerald-500/14"
                      : "bg-emerald-500/12"
                    : dark
                      ? "bg-rose-500/15"
                      : "bg-rose-500/12"
                }`}
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  {lastOutcome.ok ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 mt-0.5 shrink-0" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-rose-400 mt-0.5 shrink-0" />
                  )}
                  <div className="text-[12px]">
                    <div className="font-bold ink-primary">
                      {lastOutcome.ok
                        ? `Đúc thành công ${lastOutcome.blueprintName} lên ${lastOutcome.targetName}`
                        : `Đúc thất bại lên ${lastOutcome.targetName}`}
                    </div>
                    <div className="text-[11px] ink-secondary mt-0.5 tabular-nums">
                      Đã ghi: <strong>{lastOutcome.written}</strong> · Đã khớp sẵn (bỏ qua):{" "}
                      <strong>{lastOutcome.skipped}</strong>
                      {lastOutcome.fallbackNeeded > 0 && (
                        <>
                          {" "}
                          · Không ghi được:{" "}
                          <strong className="text-amber-400">
                            {lastOutcome.fallbackNeeded}
                          </strong>
                        </>
                      )}{" "}
                      · Thời gian: <strong>{lastOutcome.elapsedMs}ms</strong>
                      {lastOutcome.languagesAttempted > 0 && (
                        <>
                          {" "}
                          · Ngôn ngữ thêm mới:{" "}
                          <strong>
                            {lastOutcome.languagesAdded}/{lastOutcome.languagesAttempted}
                          </strong>
                        </>
                      )}
                    </div>
                    {lastOutcome.error && (
                      <div className="text-[11px] text-rose-400 mt-1">
                        {lastOutcome.error}
                      </div>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    onOpenEntity(lastOutcome.targetRefKey, lastOutcome.targetName)
                  }
                  className="btn-tonal h-8.5 px-3.5 rounded-xl text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Mở hồ sơ cầu thủ
                </button>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};

export default LegendForgePanel;
