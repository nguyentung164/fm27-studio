import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Globe2,
  Languages,
  Loader2,
  Lock,
  Search,
  SlidersHorizontal,
  Sparkles,
  Users,
  WifiOff,
  X,
  Zap,
} from "lucide-react";
import { bridgeApi } from "../../api";
import type {
  EntityResponse,
  SpokenLanguageItem,
  SquadPlayer,
} from "../../types";
import { isGoalkeeperEntity } from "../../utils/fieldMeta";
import {
  CLONE_CATEGORIES,
  buildCloneBatchEdits,
  countSourceFieldsByCategory,
  type CloneCategoryId,
} from "../../utils/playerCloner";
import { matchesQuery } from "../../utils/text";

export interface ClonePlayerModalProps {
  open: boolean;
  onClose: () => void;
  sourceEntity: EntityResponse;
  sourceLanguages?: SpokenLanguageItem[];
  squad: SquadPlayer[];
  dark: boolean;
  connected: boolean;
  readOnlyMode?: boolean;
  onComplete?: (summary: {
    targets: number;
    applied: number;
    failed: number;
  }) => void;
}

interface TargetCandidate {
  refKey: string;
  uid: number;
  name: string;
  position?: string;
  age?: number;
  ca?: number;
  pa?: number;
  source: "squad" | "global";
}

interface ExecutionResult {
  targets: number;
  applied: number;
  skipped: number;
  failed: number;
  langAdded: number;
  langSkipped: number;
  langFailed: number;
  elapsedMs: number;
  errors: string[];
}

const SCALE_PRESETS = [80, 90, 100, 110] as const;

export const ClonePlayerModal: React.FC<ClonePlayerModalProps> = ({
  open,
  onClose,
  sourceEntity,
  sourceLanguages,
  squad,
  dark,
  connected,
  readOnlyMode = false,
  onComplete,
}) => {
  const [selectedCategories, setSelectedCategories] = useState<
    Set<CloneCategoryId>
  >(() => new Set(["technical", "mental", "physical", "positions"]));
  const [cloneMode, setCloneMode] = useState<"overwrite" | "boost_only">(
    "overwrite"
  );
  const [scalePct, setScalePct] = useState<number>(100);

  const [targetTab, setTargetTab] = useState<"squad" | "global">("squad");
  const [squadFilter, setSquadFilter] = useState("");
  const [globalQuery, setGlobalQuery] = useState("");
  const [globalResults, setGlobalResults] = useState<TargetCandidate[]>([]);
  const [globalSearching, setGlobalSearching] = useState(false);

  const [selectedTargetsMap, setSelectedTargetsMap] = useState<
    Map<string, TargetCandidate>
  >(() => new Map());

  const [running, setRunning] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const [progressLabel, setProgressLabel] = useState("");
  const [execResult, setExecResult] = useState<ExecutionResult | null>(null);

  const globalSearchSeqRef = useRef(0);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const isSourceGk = useMemo(
    () => isGoalkeeperEntity(sourceEntity),
    [sourceEntity]
  );

  const categoryCounts = useMemo(
    () => countSourceFieldsByCategory(sourceEntity.fields ?? [], sourceLanguages),
    [sourceEntity.fields, sourceLanguages]
  );

  const speakableSourceLanguages = useMemo(
    () =>
      (sourceLanguages ?? []).filter(
        (lang) =>
          lang && !lang.cannotSpeak && (Boolean(lang.refKey) || lang.dbIndex >= 0)
      ),
    [sourceLanguages]
  );

  // Initialize cleanly whenever modal opens
  useEffect(() => {
    if (!open) return;

    const initialCats = new Set<CloneCategoryId>();
    if (isSourceGk && categoryCounts.goalkeeping > 0) {
      initialCats.add("goalkeeping");
    } else if (categoryCounts.technical > 0) {
      initialCats.add("technical");
    }
    if (categoryCounts.mental > 0) initialCats.add("mental");
    if (categoryCounts.physical > 0) initialCats.add("physical");
    if (categoryCounts.positions > 0) initialCats.add("positions");

    setSelectedCategories(initialCats);
    setCloneMode("overwrite");
    setScalePct(100);
    setTargetTab("squad");
    setSquadFilter("");
    setGlobalQuery("");
    setGlobalResults([]);
    setSelectedTargetsMap(new Map());
    setRunning(false);
    setProgressPct(0);
    setProgressLabel("");
    setExecResult(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, sourceEntity.refKey, sourceEntity.uid]);

  // Escape to close (blocked while executing)
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === "Escape" && !running) {
        e.preventDefault();
        e.stopPropagation();
        onCloseRef.current();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [open, running]);

  // Eligible squad targets (excluding source player)
  const eligibleSquad = useMemo<TargetCandidate[]>(() => {
    const srcRef = (sourceEntity.refKey ?? "").trim();
    const srcUid = sourceEntity.uid;
    return (squad ?? [])
      .filter((p) => {
        if (!p || !p.refKey) return false;
        if (srcRef && p.refKey === srcRef) return false;
        if (srcUid > 0 && p.uid === srcUid) return false;
        return true;
      })
      .map((p) => ({
        refKey: p.refKey,
        uid: p.uid,
        name: p.name,
        position: p.position,
        age: p.age,
        ca: p.ca,
        pa: p.pa,
        source: "squad" as const,
      }));
  }, [squad, sourceEntity.refKey, sourceEntity.uid]);

  const filteredSquad = useMemo(() => {
    const q = squadFilter.trim();
    if (!q) return eligibleSquad;
    return eligibleSquad.filter((p) =>
      matchesQuery(`${p.name} ${p.position ?? ""} ${p.uid}`, q)
    );
  }, [eligibleSquad, squadFilter]);

  // Debounced global player search (globalSearch -> dbSearch(1, q) fallback)
  useEffect(() => {
    if (!open || targetTab !== "global") return;
    const q = globalQuery.trim();
    if (!connected || q.length < 2) {
      globalSearchSeqRef.current += 1;
      setGlobalResults([]);
      setGlobalSearching(false);
      return;
    }

    const seq = ++globalSearchSeqRef.current;
    const timer = window.setTimeout(async () => {
      setGlobalSearching(true);
      try {
        const srcRef = (sourceEntity.refKey ?? "").trim();
        const srcUid = sourceEntity.uid;
        const found: TargetCandidate[] = [];
        const seen = new Set<string>();

        const pushCandidate = (item: {
          refKey: string;
          uid: number;
          name: string;
        }) => {
          if (!item.refKey || seen.has(item.refKey)) return;
          if (srcRef && item.refKey === srcRef) return;
          if (srcUid > 0 && item.uid === srcUid) return;
          seen.add(item.refKey);
          found.push({
            refKey: item.refKey,
            uid: item.uid,
            name: item.name,
            source: "global",
          });
        };

        try {
          const gRes = await bridgeApi.globalSearch(
            q,
            25,
            () => globalSearchSeqRef.current !== seq
          );
          if (globalSearchSeqRef.current !== seq) return;
          if (gRes.ok && Array.isArray(gRes.results)) {
            for (const r of gRes.results) {
              if (r && r.kind === "person") {
                pushCandidate({
                  refKey: r.refKey,
                  uid: r.uid,
                  name: r.name,
                });
              }
            }
          }
        } catch {
          // Fall through to searchDbRecords(1, q)
        }

        if (found.length === 0) {
          try {
            const dbRes = await bridgeApi.searchDbRecords(
              1,
              q,
              25,
              () => globalSearchSeqRef.current !== seq
            );
            if (globalSearchSeqRef.current !== seq) return;
            if (dbRes.ok && Array.isArray(dbRes.results)) {
              for (const r of dbRes.results) {
                if (r) {
                  pushCandidate({
                    refKey: r.refKey,
                    uid: r.uid,
                    name: r.name,
                  });
                }
              }
            }
          } catch {
            // Ignore fallback error
          }
        }

        if (globalSearchSeqRef.current === seq) {
          setGlobalResults(found);
        }
      } finally {
        if (globalSearchSeqRef.current === seq) {
          setGlobalSearching(false);
        }
      }
    }, 250);

    return () => window.clearTimeout(timer);
  }, [open, targetTab, connected, globalQuery, sourceEntity.refKey, sourceEntity.uid]);

  const selectedTargets = useMemo(
    () => Array.from(selectedTargetsMap.values()),
    [selectedTargetsMap]
  );

  // Preview count of numeric attribute edits & languages
  const selectedAttrCountPerTarget = useMemo(() => {
    let sum = 0;
    for (const cat of CLONE_CATEGORIES) {
      if (cat.isNumericAttribute && selectedCategories.has(cat.id)) {
        sum += categoryCounts[cat.id];
      }
    }
    return sum;
  }, [selectedCategories, categoryCounts]);

  const includeLanguages =
    selectedCategories.has("languages") && speakableSourceLanguages.length > 0;

  const totalRamEditsPreview =
    selectedAttrCountPerTarget * selectedTargets.length;
  const totalLangOpsPreview = includeLanguages
    ? speakableSourceLanguages.length * selectedTargets.length
    : 0;

  const canExecute =
    connected &&
    !readOnlyMode &&
    !running &&
    selectedTargets.length > 0 &&
    (totalRamEditsPreview > 0 || totalLangOpsPreview > 0);

  const toggleCategory = (id: CloneCategoryId) => {
    if (running) return;
    setSelectedCategories((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleTarget = (candidate: TargetCandidate) => {
    if (running) return;
    setSelectedTargetsMap((prev) => {
      const next = new Map(prev);
      if (next.has(candidate.refKey)) {
        next.delete(candidate.refKey);
      } else {
        next.set(candidate.refKey, candidate);
      }
      return next;
    });
  };

  const selectAllFilteredSquad = () => {
    if (running) return;
    setSelectedTargetsMap((prev) => {
      const next = new Map(prev);
      for (const p of filteredSquad) {
        next.set(p.refKey, p);
      }
      return next;
    });
  };

  const clearSelectedTargets = () => {
    if (running) return;
    setSelectedTargetsMap(new Map());
  };

  const handleExecuteClone = async () => {
    if (!canExecute) return;
    setRunning(true);
    setExecResult(null);
    setProgressPct(5);
    setProgressLabel("Đang chuẩn bị gói ghi RAM trực tiếp...");

    const startedAt = performance.now();
    let totalApplied = 0;
    let totalSkipped = 0;
    let totalFailed = 0;
    let langAdded = 0;
    let langSkipped = 0;
    let langFailed = 0;
    const errors: string[] = [];

    try {
      const hasAttrWork = selectedAttrCountPerTarget > 0;
      const langCount = includeLanguages ? speakableSourceLanguages.length : 0;
      const TARGET_WAVE = 5;
      const attrWaves = hasAttrWork
        ? Math.ceil(selectedTargets.length / TARGET_WAVE)
        : 0;
      const totalSteps = Math.max(1, attrWaves + langCount);
      let completedSteps = 0;

      // 1. Direct RAM attribute/position/hidden batch writes (wave by wave for smooth progress)
      if (hasAttrWork) {
        for (let i = 0; i < selectedTargets.length; i += TARGET_WAVE) {
          const slice = selectedTargets.slice(i, i + TARGET_WAVE);
          const endIdx = Math.min(selectedTargets.length, i + slice.length);
          setProgressLabel(
            `Đang ghi RAM chỉ số cho cầu thủ ${i + 1}–${endIdx} / ${
              selectedTargets.length
            }...`
          );

          const waveEdits = buildCloneBatchEdits(
            sourceEntity.fields ?? [],
            slice.map((t) => ({ refKey: t.refKey, uid: t.uid, name: t.name })),
            selectedCategories,
            { mode: cloneMode, scalePct }
          );

          if (waveEdits.length > 0) {
            try {
              const res = await bridgeApi.ramDirectBatch(waveEdits);
              totalApplied += res.applied ?? 0;
              totalSkipped += res.skipped ?? 0;
              const waveFailed = Math.max(
                0,
                (res.total ?? waveEdits.length) -
                  (res.applied ?? 0) -
                  (res.skipped ?? 0)
              );
              totalFailed += waveFailed;
              if (!res.ok && res.error) {
                errors.push(res.error);
              }
            } catch (err) {
              totalFailed += waveEdits.length;
              errors.push(
                err instanceof Error ? err.message : "Lỗi gọi ramDirectBatch."
              );
            }
          }

          completedSteps += 1;
          setProgressPct(
            Math.min(98, Math.round((completedSteps / totalSteps) * 100))
          );
        }
      }

      // 2. Spoken languages synchronization (if checked)
      if (includeLanguages) {
        const refKeys = selectedTargets.map((t) => t.refKey);
        for (let li = 0; li < speakableSourceLanguages.length; li += 1) {
          const lang = speakableSourceLanguages[li];
          setProgressLabel(
            `Đang đồng bộ ngôn ngữ ${li + 1}/${
              speakableSourceLanguages.length
            }: ${lang.name}...`
          );
          try {
            const langRes = await bridgeApi.bulkAddLanguage({
              refKeys,
              ...(lang.refKey ? { languageRefKey: lang.refKey } : {}),
              ...(lang.dbIndex >= 0 ? { languageDbIndex: lang.dbIndex } : {}),
              proficiency:
                Number.isFinite(lang.proficiency) && lang.proficiency > 0
                  ? Math.min(10, Math.max(1, Math.round(lang.proficiency)))
                  : 10,
            });
            langAdded += langRes.added ?? 0;
            langSkipped += langRes.skipped ?? 0;
            langFailed += langRes.failed ?? 0;
            if (!langRes.ok && langRes.error) {
              errors.push(`${lang.name}: ${langRes.error}`);
            }
          } catch (err) {
            langFailed += refKeys.length;
            errors.push(
              `${lang.name}: ${
                err instanceof Error ? err.message : "Lỗi thêm ngôn ngữ."
              }`
            );
          }

          completedSteps += 1;
          setProgressPct(
            Math.min(98, Math.round((completedSteps / totalSteps) * 100))
          );
        }
      }

      const elapsedMs = Math.max(1, Math.round(performance.now() - startedAt));
      const summaryApplied = totalApplied + langAdded;
      const summaryFailed = totalFailed + langFailed;

      setProgressPct(100);
      setProgressLabel("Hoàn tất!");
      setExecResult({
        targets: selectedTargets.length,
        applied: totalApplied,
        skipped: totalSkipped,
        failed: totalFailed,
        langAdded,
        langSkipped,
        langFailed,
        elapsedMs,
        errors: Array.from(new Set(errors)).slice(0, 5),
      });

      onComplete?.({
        targets: selectedTargets.length,
        applied: summaryApplied,
        failed: summaryFailed,
      });
    } finally {
      setRunning(false);
    }
  };

  if (!open) return null;

  const modalContent = (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-sm animate-enter"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !running) {
          onClose();
        }
      }}
    >
      <div className="surface-modal rounded-2xl w-full max-w-4xl max-h-[88vh] flex flex-col overflow-hidden">
        {/* Top Header */}
        <div className="px-5 py-4 flex items-center justify-between gap-3 surface-elevated shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <span className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-accent-soft text-accent shrink-0">
              <Copy className="w-4.5 h-4.5" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-bold ink-primary truncate">
                  Nhân Bản Cầu Thủ Trực Tiếp (RAM)
                </h2>
                <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-accent-soft text-accent truncate max-w-[200px]">
                  Nguồn: {sourceEntity.name}
                </span>
                {typeof sourceEntity.ca === "number" && sourceEntity.ca > 0 && (
                  <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold tabular-nums surface-well ink-secondary">
                    CA {sourceEntity.ca}
                    {typeof sourceEntity.pa === "number" && sourceEntity.pa > 0
                      ? ` / PA ${sourceEntity.pa}`
                      : ""}
                  </span>
                )}
              </div>
              <p className="text-[11px] ink-muted">
                Sao chép chọn lọc nhóm chỉ số, vị trí, chỉ số ẩn & ngôn ngữ sang
                1 hoặc nhiều cầu thủ tức thì
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={running}
            className="btn-ghost p-1.5 rounded-lg cursor-pointer disabled:opacity-40 shrink-0"
          >
            <X className="w-4.5 h-4.5" />
          </button>
        </div>

        {/* Status Warnings */}
        {(!connected || readOnlyMode) && (
          <div
            className={`mx-5 mt-3 px-3 py-2 rounded-xl flex items-center gap-2 text-xs ${
              dark
                ? "bg-amber-500/16 text-amber-300"
                : "bg-amber-500/15 text-amber-800"
            }`}
          >
            {!connected ? (
              <>
                <WifiOff className="w-4 h-4 shrink-0" />
                <span>
                  Chưa kết nối FM27 Bridge — kết nối game để thực hiện sao chép.
                </span>
              </>
            ) : (
              <>
                <Lock className="w-4 h-4 shrink-0" />
                <span>
                  Chế độ Chỉ Đọc đang bật — mọi thao tác ghi RAM đã được khóa an
                  toàn.
                </span>
              </>
            )}
          </div>
        )}

        {/* Main 2-Column Body */}
        <div className="flex-1 overflow-y-auto p-5 grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* LEFT: Categories + Mode + Scale */}
          <div className="space-y-4">
            {/* Categories */}
            <div className="surface-card rounded-xl p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold ink-primary flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-accent" />
                  1. Chọn nhóm dữ liệu sao chép
                </span>
                <div className="flex items-center gap-2 text-[11px]">
                  <button
                    type="button"
                    disabled={running}
                    onClick={() => {
                      const all = new Set<CloneCategoryId>();
                      for (const cat of CLONE_CATEGORIES) {
                        if (categoryCounts[cat.id] > 0) all.add(cat.id);
                      }
                      setSelectedCategories(all);
                    }}
                    className="text-accent font-medium hover:underline cursor-pointer disabled:opacity-50"
                  >
                    Chọn tất cả
                  </button>
                  <span className="ink-muted">·</span>
                  <button
                    type="button"
                    disabled={running}
                    onClick={() => setSelectedCategories(new Set())}
                    className="ink-secondary hover:ink-primary cursor-pointer disabled:opacity-50"
                  >
                    Bỏ chọn
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                {CLONE_CATEGORIES.map((cat) => {
                  const count = categoryCounts[cat.id];
                  const checked = selectedCategories.has(cat.id);
                  const disabled = running || count === 0;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      disabled={disabled}
                      onClick={() => toggleCategory(cat.id)}
                      className={`w-full text-left px-3 py-2 rounded-xl flex items-start justify-between gap-2.5 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                        checked && count > 0
                          ? "bg-accent-soft"
                          : "surface-well hover:surface-elevated"
                      }`}
                    >
                      <div className="flex items-start gap-2.5 min-w-0">
                        <span
                          className={`mt-0.5 w-4 h-4 rounded-md flex items-center justify-center shrink-0 transition-colors ${
                            checked && count > 0
                              ? "bg-accent"
                              : "surface-elevated"
                          }`}
                        >
                          {checked && count > 0 && (
                            <Check className="w-3 h-3 stroke-[3]" />
                          )}
                        </span>
                        <div className="min-w-0">
                          <div className="text-xs font-semibold ink-primary flex items-center gap-1.5">
                            {cat.id === "languages" && (
                              <Languages className="w-3 h-3 text-accent shrink-0" />
                            )}
                            {cat.label}
                          </div>
                          <div className="text-[10px] ink-muted leading-snug">
                            {cat.description}
                          </div>
                        </div>
                      </div>

                      <span
                        className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold tabular-nums shrink-0 ${
                          count > 0
                            ? checked
                              ? "bg-black/10 dark:bg-white/10 text-accent"
                              : "surface-elevated ink-secondary"
                            : "surface-elevated ink-muted"
                        }`}
                      >
                        {count}{" "}
                        {cat.id === "languages" ? "ngôn ngữ" : "chỉ số"}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Mode & Scale */}
            <div className="surface-card rounded-xl p-3.5 space-y-3">
              <div className="text-xs font-bold ink-primary flex items-center gap-1.5">
                <SlidersHorizontal className="w-3.5 h-3.5 text-accent" />
                2. Chế độ ghi & Tỷ lệ chỉ số
              </div>

              {/* Mode toggle */}
              <div className="surface-well rounded-xl p-1 grid grid-cols-2 gap-1">
                <button
                  type="button"
                  disabled={running}
                  onClick={() => setCloneMode("overwrite")}
                  className={`py-1.5 px-2.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    cloneMode === "overwrite"
                      ? "bg-accent"
                      : "ink-secondary hover:ink-primary"
                  }`}
                >
                  Ghi đè toàn bộ
                </button>
                <button
                  type="button"
                  disabled={running}
                  onClick={() => setCloneMode("boost_only")}
                  className={`py-1.5 px-2.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    cloneMode === "boost_only"
                      ? "bg-accent"
                      : "ink-secondary hover:ink-primary"
                  }`}
                >
                  Chỉ nâng nếu cao hơn
                </button>
              </div>
              <p className="text-[11px] ink-muted">
                {cloneMode === "overwrite"
                  ? "Mọi chỉ số đã chọn sẽ được ghi đè chính xác theo cầu thủ nguồn."
                  : "Chỉ nâng những chỉ số của cầu thủ đích đang thấp hơn giá trị sau khi nhân tỷ lệ (enforce_min)."}
              </p>

              {/* Scale Presets + Slider */}
              <div className="space-y-2 pt-1">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium ink-secondary">
                    Tỷ lệ nhân chỉ số (1–20)
                  </span>
                  <span className="px-2 py-0.5 rounded-md text-xs font-bold tabular-nums bg-accent-soft text-accent">
                    {scalePct}%
                  </span>
                </div>

                <div className="flex items-center gap-1.5">
                  {SCALE_PRESETS.map((pct) => (
                    <button
                      key={pct}
                      type="button"
                      disabled={running}
                      onClick={() => setScalePct(pct)}
                      className={`flex-1 py-1 rounded-lg text-[11px] font-semibold tabular-nums transition-colors cursor-pointer ${
                        scalePct === pct
                          ? "bg-accent"
                          : "surface-elevated ink-secondary hover:ink-primary"
                      }`}
                    >
                      {pct}%
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2.5 pt-0.5">
                  <span className="text-[10px] ink-muted tabular-nums">50%</span>
                  <input
                    type="range"
                    min={50}
                    max={120}
                    step={1}
                    disabled={running}
                    value={scalePct}
                    onChange={(e) => setScalePct(Number(e.target.value))}
                    className="studio-slider flex-1"
                  />
                  <span className="text-[10px] ink-muted tabular-nums">
                    120%
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* RIGHT: Target Players Multi-Select */}
          <div className="surface-card rounded-xl p-3.5 flex flex-col gap-3 min-h-[380px]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold ink-primary flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-accent" />
                3. Chọn cầu thủ đích
                <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold tabular-nums bg-accent-soft text-accent">
                  {selectedTargets.length}
                </span>
              </span>

              {selectedTargets.length > 0 && (
                <button
                  type="button"
                  disabled={running}
                  onClick={clearSelectedTargets}
                  className="text-[11px] ink-secondary hover:ink-primary cursor-pointer disabled:opacity-50"
                >
                  Xóa hết
                </button>
              )}
            </div>

            {/* Selected Targets Chips Tray */}
            {selectedTargets.length > 0 && (
              <div className="surface-well rounded-xl p-2 flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                {selectedTargets.map((t) => (
                  <span
                    key={t.refKey}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-medium bg-accent-soft text-accent"
                  >
                    <span className="truncate max-w-[140px]">{t.name}</span>
                    <button
                      type="button"
                      disabled={running}
                      onClick={() => toggleTarget(t)}
                      className="hover:brightness-125 cursor-pointer disabled:opacity-40"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}

            {/* Squad vs Global Tabs */}
            <div className="surface-well rounded-xl p-1 grid grid-cols-2 gap-1">
              <button
                type="button"
                onClick={() => setTargetTab("squad")}
                className={`py-1.5 px-2.5 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
                  targetTab === "squad"
                    ? "surface-card ink-primary"
                    : "ink-secondary hover:ink-primary"
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                Đội hình ({eligibleSquad.length})
              </button>
              <button
                type="button"
                onClick={() => setTargetTab("global")}
                className={`py-1.5 px-2.5 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
                  targetTab === "global"
                    ? "surface-card ink-primary"
                    : "ink-secondary hover:ink-primary"
                }`}
              >
                <Globe2 className="w-3.5 h-3.5" />
                Tìm toàn cầu
              </button>
            </div>

            {/* Tab 1: Squad Multi-Select */}
            {targetTab === "squad" && (
              <div className="flex-1 flex flex-col gap-2 min-h-0">
                <div className="flex items-center gap-2">
                  <div className="surface-well rounded-xl px-2.5 h-8.5 flex items-center gap-2 flex-1">
                    <Search className="w-3.5 h-3.5 ink-muted shrink-0" />
                    <input
                      type="text"
                      value={squadFilter}
                      onChange={(e) => setSquadFilter(e.target.value)}
                      placeholder="Lọc nhanh tên, vị trí, UID trong đội..."
                      className="w-full bg-transparent text-xs ink-primary placeholder:ink-muted outline-none"
                    />
                    {squadFilter && (
                      <button
                        type="button"
                        onClick={() => setSquadFilter("")}
                        className="ink-muted hover:ink-primary cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={running || filteredSquad.length === 0}
                    onClick={selectAllFilteredSquad}
                    className="btn-tonal px-2.5 h-8.5 rounded-xl text-[11px] shrink-0 cursor-pointer disabled:opacity-40"
                  >
                    Chọn tất cả
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto space-y-1 max-h-[260px] pr-0.5">
                  {filteredSquad.length === 0 ? (
                    <div className="py-8 text-center text-xs ink-muted">
                      Không có cầu thủ phù hợp trong đội hình hiện tại.
                    </div>
                  ) : (
                    filteredSquad.map((p) => {
                      const isPicked = selectedTargetsMap.has(p.refKey);
                      return (
                        <button
                          key={p.refKey}
                          type="button"
                          disabled={running}
                          onClick={() => toggleTarget(p)}
                          className={`w-full text-left px-2.5 py-2 rounded-xl flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                            isPicked
                              ? "bg-accent-soft"
                              : "surface-well hover:surface-elevated"
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className={`w-4 h-4 rounded-md flex items-center justify-center shrink-0 ${
                                isPicked ? "bg-accent" : "surface-elevated"
                              }`}
                            >
                              {isPicked && (
                                <Check className="w-3 h-3 stroke-[3]" />
                              )}
                            </span>
                            <div className="min-w-0">
                              <div className="text-xs font-semibold ink-primary truncate">
                                {p.name}
                              </div>
                              <div className="text-[10px] ink-muted tabular-nums">
                                {p.position || "—"}
                                {p.age ? ` · ${p.age}t` : ""}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 text-[10px] font-bold tabular-nums shrink-0">
                            {typeof p.ca === "number" && p.ca > 0 && (
                              <span className="px-1.5 py-0.5 rounded surface-elevated ink-primary">
                                {p.ca}/{p.pa ?? "—"}
                              </span>
                            )}
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            )}

            {/* Tab 2: Global Player Search */}
            {targetTab === "global" && (
              <div className="flex-1 flex flex-col gap-2 min-h-0">
                <div className="surface-well rounded-xl px-2.5 h-8.5 flex items-center gap-2">
                  {globalSearching ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-accent shrink-0" />
                  ) : (
                    <Search className="w-3.5 h-3.5 ink-muted shrink-0" />
                  )}
                  <input
                    type="text"
                    disabled={!connected}
                    value={globalQuery}
                    onChange={(e) => setGlobalQuery(e.target.value)}
                    placeholder={
                      connected
                        ? "Nhập tối thiểu 2 ký tự để tìm cầu thủ toàn cầu..."
                        : "Cần kết nối FM27 để tìm kiếm toàn cầu..."
                    }
                    className="w-full bg-transparent text-xs ink-primary placeholder:ink-muted outline-none"
                  />
                  {globalQuery && (
                    <button
                      type="button"
                      onClick={() => {
                        setGlobalQuery("");
                        setGlobalResults([]);
                      }}
                      className="ink-muted hover:ink-primary cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className="flex-1 overflow-y-auto space-y-1 max-h-[260px] pr-0.5">
                  {globalQuery.trim().length < 2 ? (
                    <div className="py-8 text-center text-xs ink-muted">
                      Tìm bất kỳ cầu thủ nào trong database FM27 để thêm vào
                      danh sách nhận sao chép.
                    </div>
                  ) : globalSearching && globalResults.length === 0 ? (
                    <div className="py-8 flex items-center justify-center gap-2 text-xs ink-muted">
                      <Loader2 className="w-4 h-4 animate-spin text-accent" />
                      Đang tìm kiếm cầu thủ...
                    </div>
                  ) : globalResults.length === 0 ? (
                    <div className="py-8 text-center text-xs ink-muted">
                      Không tìm thấy cầu thủ nào cho "{globalQuery.trim()}".
                    </div>
                  ) : (
                    globalResults.map((p) => {
                      const isPicked = selectedTargetsMap.has(p.refKey);
                      return (
                        <button
                          key={p.refKey}
                          type="button"
                          disabled={running}
                          onClick={() => toggleTarget(p)}
                          className={`w-full text-left px-2.5 py-2 rounded-xl flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                            isPicked
                              ? "bg-accent-soft"
                              : "surface-well hover:surface-elevated"
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className={`w-4 h-4 rounded-md flex items-center justify-center shrink-0 ${
                                isPicked ? "bg-accent" : "surface-elevated"
                              }`}
                            >
                              {isPicked && (
                                <Check className="w-3 h-3 stroke-[3]" />
                              )}
                            </span>
                            <span className="text-xs font-semibold ink-primary truncate">
                              {p.name}
                            </span>
                          </div>
                          <span className="text-[10px] font-mono-code ink-muted tabular-nums shrink-0">
                            UID #{p.uid}
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Live Progress OR Result Banner */}
        {(running || execResult) && (
          <div className="px-5 pb-2 shrink-0">
            {running && (
              <div className="surface-elevated rounded-xl p-3 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="flex items-center gap-2 ink-primary font-medium">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-accent" />
                    {progressLabel}
                  </span>
                  <span className="font-bold tabular-nums text-accent">
                    {progressPct}%
                  </span>
                </div>
                <div className="h-1.5 rounded-full overflow-hidden surface-well">
                  <div
                    className="h-full rounded-full bg-accent transition-all duration-200"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
              </div>
            )}

            {!running && execResult && (
              <div
                className={`rounded-xl p-3 space-y-1.5 ${
                  execResult.failed + execResult.langFailed === 0
                    ? dark
                      ? "bg-emerald-500/15 text-emerald-200"
                      : "bg-emerald-500/13 text-emerald-800"
                    : dark
                    ? "bg-amber-500/16 text-amber-200"
                    : "bg-amber-500/14 text-amber-900"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold">
                  <span className="flex items-center gap-1.5">
                    {execResult.failed + execResult.langFailed === 0 ? (
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                    ) : (
                      <AlertCircle className="w-4 h-4 shrink-0" />
                    )}
                    Đã sao chép xong cho {execResult.targets} cầu thủ (
                    {execResult.elapsedMs}ms)
                  </span>

                  <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold tabular-nums">
                    <span>RAM ghi: {execResult.applied}</span>
                    {execResult.skipped > 0 && (
                      <span>Giữ nguyên: {execResult.skipped}</span>
                    )}
                    {execResult.langAdded > 0 && (
                      <span>Ngôn ngữ thêm: {execResult.langAdded}</span>
                    )}
                    {execResult.failed + execResult.langFailed > 0 && (
                      <span className="text-rose-400">
                        Lỗi: {execResult.failed + execResult.langFailed}
                      </span>
                    )}
                  </div>
                </div>

                {execResult.errors.length > 0 && (
                  <div className="text-[11px] opacity-90 space-y-0.5">
                    {execResult.errors.map((err, i) => (
                      <div key={i}>• {err}</div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Footer Preview & Execute */}
        <div className="px-5 py-3.5 surface-elevated flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="text-xs ink-secondary tabular-nums">
            <strong className="ink-primary">
              {selectedAttrCountPerTarget} chỉ số × {selectedTargets.length} cầu
              thủ
            </strong>{" "}
            ={" "}
            <span className="font-bold text-accent">
              {totalRamEditsPreview.toLocaleString("en-US")} ghi RAM
            </span>
            {totalLangOpsPreview > 0 && (
              <span className="ml-2 ink-muted">
                + {speakableSourceLanguages.length} ngôn ngữ ×{" "}
                {selectedTargets.length}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={running}
              className="btn-tonal px-3.5 py-2 rounded-xl text-xs cursor-pointer disabled:opacity-40"
            >
              Đóng
            </button>
            <button
              type="button"
              onClick={() => void handleExecuteClone()}
              disabled={!canExecute}
              className="btn-primary px-4 py-2 rounded-xl text-xs inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {running ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Đang sao chép...
                </>
              ) : (
                <>
                  <Zap className="w-3.5 h-3.5" />
                  Sao chép ngay
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return createPortal(modalContent, document.body);
};
