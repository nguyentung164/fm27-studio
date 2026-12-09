import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Copy,
  Eraser,
  Layers,
  Loader2,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  UserCheck,
  Users,
  X,
  Zap,
} from "lucide-react";
import type {
  EntityResponse,
  GlobalSearchResult,
  RamDirectBatchEdit,
} from "../types";
import { getWomenBadgeClass, inferIsWomenEntity } from "../utils/gender";
import {
  BUILT_IN_PLAYER_TEMPLATES,
  TEMPLATE_ATTR_GROUPS,
  TEMPLATE_POSITIONS,
  buildClonePlanFromEntity,
  buildRamEditsFromClonePlan,
  buildRamEditsFromSelectiveAttrs,
  computeRecommendedCa,
  deletePlayerTemplate,
  extractTemplateFromEntity,
  loadPlayerTemplates,
  savePlayerTemplates,
  upsertPlayerTemplate,
  type CloneSections,
  type PlayerTemplate,
  type TemplateAttrSpec,
} from "../utils/playerTemplates";
import { matchesQuery } from "../utils/text";
import { TemplateEditorModal } from "./TemplateEditorModal";

export interface BulkEditTargetPlayer {
  refKey: string;
  uid: number;
  name: string;
  position?: string;
  ca?: number;
  pa?: number;
  isFemale?: boolean;
}

export interface BulkEditApplyResult {
  ok?: boolean;
  applied?: number;
  skipped?: number;
  fallbackNeeded?: number;
  total?: number;
  elapsedMs?: number;
  error?: string;
}

export interface BulkEditStudioModalProps {
  open: boolean;
  dark: boolean;
  targets: BulkEditTargetPlayer[];
  onClose: () => void;
  onSearchPlayers: (query: string) => Promise<GlobalSearchResult[]>;
  onLoadPlayerEntity: (
    refKey: string,
    uid?: number,
    name?: string
  ) => Promise<EntityResponse | null>;
  onApplyRamEdits: (
    edits: RamDirectBatchEdit[],
    summaryLabel: string
  ) => Promise<BulkEditApplyResult | number | void>;
  onApplyTraits?: (
    targets: BulkEditTargetPlayer[],
    traits: Array<{ name: string; value: string }>
  ) => Promise<{ applied?: number; ok?: boolean; error?: string } | number | void>;
  /** Optional persistent basket callbacks (used when opened from Selected Basket) */
  onRemoveTarget?: (refKey: string) => void;
  onClearTargets?: () => void;
}

type OperationMode = "selective" | "clone" | "template";

interface ApplyFeedback {
  tone: "success" | "error";
  title: string;
  detail: string;
}

function clampAttr0To20(raw: string): number {
  const trimmed = raw.trim();
  if (!trimmed) return 0;
  const n = parseInt(trimmed, 10);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(20, n);
}

function clampAbility0To200(raw: string): number {
  const trimmed = raw.trim();
  if (!trimmed) return 0;
  const n = parseInt(trimmed, 10);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(200, n);
}

function topPositionBadges(
  positions: Record<string, number>,
  limit = 4
): Array<{ code: string; value: number }> {
  const list: Array<{ code: string; value: number }> = [];
  for (const pos of TEMPLATE_POSITIONS) {
    const val = positions[pos.ramKey] ?? 0;
    if (val >= 12) {
      list.push({ code: pos.code, value: val });
    }
  }
  list.sort((a, b) => b.value - a.value);
  return list.slice(0, limit);
}

export const BulkEditStudioModal: React.FC<BulkEditStudioModalProps> = ({
  open,
  dark,
  targets,
  onClose,
  onSearchPlayers,
  onLoadPlayerEntity,
  onApplyRamEdits,
  onApplyTraits,
  onRemoveTarget,
  onClearTargets,
}) => {
  const [mode, setMode] = useState<OperationMode>("selective");
  const [activeTargets, setActiveTargets] = useState<BulkEditTargetPlayer[]>([]);
  const [targetsExpanded, setTargetsExpanded] = useState(false);

  // Mode 1: Selective attributes state
  const [selectiveGkMode, setSelectiveGkMode] = useState(false);
  const [selectiveAttrs, setSelectiveAttrs] = useState<Record<string, number>>(
    {}
  );
  const [selectiveCa, setSelectiveCa] = useState(0);
  const [selectivePa, setSelectivePa] = useState(0);
  const [selectiveHiddenOpen, setSelectiveHiddenOpen] = useState(false);

  // Mode 2: Clone from player state
  const [cloneQuery, setCloneQuery] = useState("");
  const [cloneResults, setCloneResults] = useState<GlobalSearchResult[]>([]);
  const [cloneSearching, setCloneSearching] = useState(false);
  const [cloneDropdownOpen, setCloneDropdownOpen] = useState(false);
  const [cloneLoadingSource, setCloneLoadingSource] = useState(false);
  const [cloneSourceError, setCloneSourceError] = useState<string | null>(null);
  const [cloneSourceEntity, setCloneSourceEntity] =
    useState<EntityResponse | null>(null);
  const [cloneSections, setCloneSections] = useState<CloneSections>({
    attributes: true,
    hidden: false,
    positions: true,
    caPa: true,
    traits: false,
  });

  // Mode 3: Apply template state
  const [templates, setTemplates] = useState<PlayerTemplate[]>([]);
  const [templateSearch, setTemplateSearch] = useState("");
  const [selectedTemplateId, setSelectedTemplateId] = useState<string | null>(
    null
  );
  const [templateSyncRca, setTemplateSyncRca] = useState(true);
  const [templateApplyTraits, setTemplateApplyTraits] = useState(false);
  const [templateEditorOpen, setTemplateEditorOpen] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState<PlayerTemplate | null>(
    null
  );

  // Execution progress & feedback
  const [applying, setApplying] = useState(false);
  const [progressText, setProgressText] = useState("");
  const [feedback, setFeedback] = useState<ApplyFeedback | null>(null);

  const cloneSearchRef = useRef<HTMLDivElement | null>(null);
  const cloneSearchSeqRef = useRef(0);
  const cloneLoadSeqRef = useRef(0);

  // Reset / hydrate state when modal opens
  useEffect(() => {
    if (!open) return;
    setActiveTargets(Array.isArray(targets) ? [...targets] : []);
    setTargetsExpanded(false);
    setFeedback(null);
    setApplying(false);
    setProgressText("");

    const loaded = loadPlayerTemplates();
    setTemplates(loaded);
    setSelectedTemplateId((prev) =>
      prev && loaded.some((t) => t.id === prev)
        ? prev
        : loaded[0]?.id ?? null
    );
  }, [open, targets]);

  // Keep templateSyncRca synced with chosen template's default
  const selectedTemplate = useMemo(
    () => templates.find((t) => t.id === selectedTemplateId) ?? null,
    [templates, selectedTemplateId]
  );

  useEffect(() => {
    if (selectedTemplate) {
      setTemplateSyncRca(selectedTemplate.syncCaToRca);
    }
  }, [selectedTemplate?.id]);

  // Escape closes modal safely unless TemplateEditorModal is open or busy
  useEffect(() => {
    if (!open || templateEditorOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        if (cloneDropdownOpen) {
          setCloneDropdownOpen(false);
          return;
        }
        if (!applying) {
          onClose();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [open, templateEditorOpen, cloneDropdownOpen, applying, onClose]);

  // Outside click closes clone player search dropdown
  useEffect(() => {
    if (!open || !cloneDropdownOpen) return;
    const onMouseDown = (e: MouseEvent) => {
      if (
        cloneSearchRef.current &&
        !cloneSearchRef.current.contains(e.target as Node)
      ) {
        setCloneDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", onMouseDown);
    return () => document.removeEventListener("mousedown", onMouseDown);
  }, [open, cloneDropdownOpen]);

  // Debounced player search in Clone tab
  useEffect(() => {
    if (!open || mode !== "clone") return;
    const trimmed = cloneQuery.trim();
    if (trimmed.length < 2) {
      setCloneResults([]);
      setCloneSearching(false);
      return;
    }
    const seq = ++cloneSearchSeqRef.current;
    setCloneSearching(true);
    setCloneSourceError(null);

    const timer = window.setTimeout(() => {
      void onSearchPlayers(trimmed)
        .then((hits) => {
          if (cloneSearchSeqRef.current !== seq) return;
          const playersOnly = (Array.isArray(hits) ? hits : []).filter(
            (h) => h.kind === "person"
          );
          setCloneResults(playersOnly.slice(0, 12));
          setCloneDropdownOpen(true);
        })
        .catch(() => {
          if (cloneSearchSeqRef.current !== seq) return;
          setCloneResults([]);
        })
        .finally(() => {
          if (cloneSearchSeqRef.current === seq) {
            setCloneSearching(false);
          }
        });
    }, 240);

    return () => window.clearTimeout(timer);
  }, [open, mode, cloneQuery, onSearchPlayers]);

  // Selective mode computed stats
  const selectiveSelectedCount = useMemo(
    () =>
      Object.values(selectiveAttrs).reduce(
        (sum, v) => sum + (Number.isFinite(v) && v > 0 ? 1 : 0),
        0
      ),
    [selectiveAttrs]
  );

  const selectiveTotalFields =
    selectiveSelectedCount + (selectiveCa > 0 ? 1 : 0) + (selectivePa > 0 ? 1 : 0);

  // Clone mode computed summary & preview
  const cloneSourcePreview = useMemo(
    () =>
      cloneSourceEntity ? extractTemplateFromEntity(cloneSourceEntity) : null,
    [cloneSourceEntity]
  );

  const cloneFullCounts = useMemo(() => {
    if (!cloneSourceEntity) {
      return { attrs: 0, hidden: 0, positions: 0, caPa: 0, traits: 0 };
    }
    const attrs = buildClonePlanFromEntity(cloneSourceEntity, {
      attributes: true,
      hidden: false,
      positions: false,
      caPa: false,
      traits: false,
    }).ramSpecs.length;
    const hidden = buildClonePlanFromEntity(cloneSourceEntity, {
      attributes: false,
      hidden: true,
      positions: false,
      caPa: false,
      traits: false,
    }).ramSpecs.length;
    const positions = buildClonePlanFromEntity(cloneSourceEntity, {
      attributes: false,
      hidden: false,
      positions: true,
      caPa: false,
      traits: false,
    }).ramSpecs.length;
    const caPa = buildClonePlanFromEntity(cloneSourceEntity, {
      attributes: false,
      hidden: false,
      positions: false,
      caPa: true,
      traits: false,
    }).ramSpecs.length;
    const traits = buildClonePlanFromEntity(cloneSourceEntity, {
      attributes: false,
      hidden: false,
      positions: false,
      caPa: false,
      traits: true,
    }).traitNames.length;
    return { attrs, hidden, positions, caPa, traits };
  }, [cloneSourceEntity]);

  const activeClonePlan = useMemo(
    () =>
      cloneSourceEntity
        ? buildClonePlanFromEntity(cloneSourceEntity, cloneSections)
        : { ramSpecs: [], traitNames: [] },
    [cloneSourceEntity, cloneSections]
  );

  // Template mode computed list & RCA preview
  const filteredTemplates = useMemo(() => {
    const q = templateSearch.trim();
    if (!q) return templates;
    return templates.filter((tpl) =>
      matchesQuery(
        `${tpl.name} ${tpl.sourcePlayerName ?? ""} ${
          tpl.isGoalkeeper ? "thu mon gk" : "cau thu san outfield"
        }`,
        q
      )
    );
  }, [templates, templateSearch]);

  const selectedTemplateEffectiveCa = useMemo(() => {
    if (!selectedTemplate) return 0;
    return templateSyncRca
      ? computeRecommendedCa(
          selectedTemplate.attributes,
          selectedTemplate.positions,
          selectedTemplate.isGoalkeeper
        )
      : selectedTemplate.ca;
  }, [selectedTemplate, templateSyncRca]);

  // Ready-to-apply preview counts
  const pendingSummary = useMemo(() => {
    const nTargets = activeTargets.length;
    if (nTargets === 0) {
      return { canApply: false, ramCount: 0, traitCount: 0, label: "Chưa có cầu thủ nào được chọn" };
    }

    if (mode === "selective") {
      const edits = buildRamEditsFromSelectiveAttrs(
        activeTargets,
        selectiveAttrs,
        {
          ca: selectiveCa > 0 ? selectiveCa : undefined,
          pa: selectivePa > 0 ? selectivePa : undefined,
          isGoalkeeper: selectiveGkMode,
        }
      );
      return {
        canApply: edits.length > 0,
        ramCount: edits.length,
        traitCount: 0,
        label:
          edits.length > 0
            ? `${selectiveTotalFields} trường × ${nTargets} cầu thủ = ${edits.length} ghi RAM`
            : "Nhập ít nhất 1 chỉ số (1–20) hoặc CA/PA để áp dụng",
      };
    }

    if (mode === "clone") {
      if (!cloneSourceEntity) {
        return {
          canApply: false,
          ramCount: 0,
          traitCount: 0,
          label: "Chọn 1 cầu thủ nguồn để sao chép",
        };
      }
      const ramCount = activeClonePlan.ramSpecs.length * nTargets;
      const traitCount =
        cloneSections.traits && onApplyTraits
          ? activeClonePlan.traitNames.length * nTargets
          : 0;
      const totalOps = ramCount + traitCount;
      return {
        canApply: totalOps > 0,
        ramCount,
        traitCount,
        label:
          totalOps > 0
            ? `Sao chép từ ${cloneSourceEntity.name}: ${ramCount} RAM${
                traitCount > 0 ? ` + ${traitCount} thói quen` : ""
              }`
            : "Chọn ít nhất 1 nhóm dữ liệu để sao chép",
      };
    }

    // Template mode
    if (!selectedTemplate) {
      return {
        canApply: false,
        ramCount: 0,
        traitCount: 0,
        label: "Chọn hoặc tạo 1 mẫu cầu thủ để áp dụng",
      };
    }
    const edits = buildRamEditsFromSelectiveAttrs(
      activeTargets,
      selectedTemplate.attributes,
      {
        ca: selectedTemplate.ca,
        pa: selectedTemplate.pa,
        syncCaToRca: templateSyncRca,
        positions: selectedTemplate.positions,
        isGoalkeeper: selectedTemplate.isGoalkeeper,
      }
    );
    const traitCount =
      templateApplyTraits && onApplyTraits
        ? selectedTemplate.traits.length * nTargets
        : 0;
    return {
      canApply: edits.length + traitCount > 0,
      ramCount: edits.length,
      traitCount,
      label: `Mẫu "${selectedTemplate.name}" → ${nTargets} cầu thủ (${edits.length} RAM${
        traitCount > 0 ? ` + ${traitCount} thói quen` : ""
      })`,
    };
  }, [
    activeTargets,
    mode,
    selectiveAttrs,
    selectiveCa,
    selectivePa,
    selectiveGkMode,
    selectiveTotalFields,
    cloneSourceEntity,
    activeClonePlan,
    cloneSections.traits,
    onApplyTraits,
    selectedTemplate,
    templateSyncRca,
    templateApplyTraits,
  ]);

  if (!open) return null;

  const handleRemoveTarget = (refKey: string, uid: number) => {
    setActiveTargets((prev) =>
      prev.filter((t) => !(t.refKey === refKey && t.uid === uid))
    );
    onRemoveTarget?.(refKey);
  };

  const handleClearAllTargets = () => {
    setActiveTargets([]);
    onClearTargets?.();
  };

  const handleRestoreTargets = () => {
    setActiveTargets([...targets]);
  };

  const handleSelectiveAttrChange = (key: string, nextVal: number) => {
    setSelectiveAttrs((prev) => {
      if (nextVal <= 0) {
        const copy = { ...prev };
        delete copy[key];
        return copy;
      }
      return { ...prev, [key]: Math.min(20, Math.max(1, Math.round(nextVal))) };
    });
  };

  const handleClearSelective = () => {
    setSelectiveAttrs({});
    setSelectiveCa(0);
    setSelectivePa(0);
    setFeedback(null);
  };

  const handleSelectCloneSource = async (hit: GlobalSearchResult) => {
    setCloneDropdownOpen(false);
    setCloneQuery(hit.name);
    setCloneLoadingSource(true);
    setCloneSourceError(null);
    setFeedback(null);
    const seq = ++cloneLoadSeqRef.current;

    try {
      const entity = await onLoadPlayerEntity(hit.refKey, hit.uid, hit.name);
      if (cloneLoadSeqRef.current !== seq) return;
      if (!entity) {
        setCloneSourceError(`Không thể đọc dữ liệu cầu thủ "${hit.name}".`);
        return;
      }
      setCloneSourceEntity(entity);
    } catch {
      if (cloneLoadSeqRef.current !== seq) return;
      setCloneSourceError(`Lỗi khi nạp cầu thủ nguồn "${hit.name}".`);
    } finally {
      if (cloneLoadSeqRef.current === seq) {
        setCloneLoadingSource(false);
      }
    }
  };

  const handleSaveTemplate = (tpl: PlayerTemplate) => {
    const nextList = upsertPlayerTemplate(tpl);
    setTemplates(nextList);
    setSelectedTemplateId(tpl.id);
    setTemplateSyncRca(tpl.syncCaToRca);
    setTemplateEditorOpen(false);
    setEditingTemplate(null);
  };

  const handleDeleteTemplate = (id: string) => {
    const nextList = deletePlayerTemplate(id);
    setTemplates(nextList);
    if (selectedTemplateId === id) {
      setSelectedTemplateId(nextList[0]?.id ?? null);
    }
  };

  const handleRestoreBuiltInTemplates = () => {
    const merged = [
      ...BUILT_IN_PLAYER_TEMPLATES.map((t) => ({
        ...t,
        attributes: { ...t.attributes },
        positions: { ...t.positions },
        traits: [...t.traits],
      })),
      ...templates.filter(
        (t) => !BUILT_IN_PLAYER_TEMPLATES.some((b) => b.id === t.id)
      ),
    ];
    savePlayerTemplates(merged);
    setTemplates(merged);
    if (!selectedTemplateId && merged[0]) {
      setSelectedTemplateId(merged[0].id);
    }
  };

  const handleExecuteApply = async () => {
    if (applying || !pendingSummary.canApply || activeTargets.length === 0) {
      return;
    }

    setApplying(true);
    setFeedback(null);

    let ramEdits: RamDirectBatchEdit[] = [];
    let traitPayloads: Array<{ name: string; value: string }> = [];
    let summaryLabel = "";

    if (mode === "selective") {
      ramEdits = buildRamEditsFromSelectiveAttrs(
        activeTargets,
        selectiveAttrs,
        {
          ca: selectiveCa > 0 ? selectiveCa : undefined,
          pa: selectivePa > 0 ? selectivePa : undefined,
          isGoalkeeper: selectiveGkMode,
        }
      );
      summaryLabel = `Sửa hàng loạt (${selectiveTotalFields} chỉ số · ${activeTargets.length} cầu thủ)`;
    } else if (mode === "clone" && cloneSourceEntity) {
      ramEdits = buildRamEditsFromClonePlan(activeTargets, activeClonePlan);
      if (cloneSections.traits) {
        traitPayloads = activeClonePlan.traitNames;
      }
      summaryLabel = `Sao chép từ ${cloneSourceEntity.name} (${activeTargets.length} cầu thủ)`;
    } else if (mode === "template" && selectedTemplate) {
      ramEdits = buildRamEditsFromSelectiveAttrs(
        activeTargets,
        selectedTemplate.attributes,
        {
          ca: selectedTemplate.ca,
          pa: selectedTemplate.pa,
          syncCaToRca: templateSyncRca,
          positions: selectedTemplate.positions,
          isGoalkeeper: selectedTemplate.isGoalkeeper,
        }
      );
      if (templateApplyTraits && selectedTemplate.traits.length > 0) {
        traitPayloads = selectedTemplate.traits.map((t) => ({
          name: t,
          value: "true",
        }));
      }
      summaryLabel = `Áp dụng mẫu "${selectedTemplate.name}" (${activeTargets.length} cầu thủ)`;
    }

    try {
      let appliedRam = 0;
      let skippedRam = 0;
      let elapsedMs: number | undefined;
      let appliedTraits = 0;

      if (ramEdits.length > 0) {
        setProgressText(
          `Đang ghi ${ramEdits.length.toLocaleString("en-US")} trường RAM cho ${activeTargets.length} cầu thủ...`
        );
        const res = await onApplyRamEdits(ramEdits, summaryLabel);
        if (typeof res === "number") {
          appliedRam = res;
        } else if (res && typeof res === "object") {
          if (res.ok === false && res.error) {
            throw new Error(res.error);
          }
          appliedRam =
            typeof res.applied === "number" ? res.applied : ramEdits.length;
          skippedRam = typeof res.skipped === "number" ? res.skipped : 0;
          elapsedMs =
            typeof res.elapsedMs === "number" ? res.elapsedMs : undefined;
        } else {
          appliedRam = ramEdits.length;
        }
      }

      if (traitPayloads.length > 0 && onApplyTraits) {
        setProgressText(
          `Đang đồng bộ ${traitPayloads.length} thói quen cho ${activeTargets.length} cầu thủ...`
        );
        const tRes = await onApplyTraits(activeTargets, traitPayloads);
        if (typeof tRes === "number") {
          appliedTraits = tRes;
        } else if (tRes && typeof tRes === "object") {
          if (tRes.ok === false && tRes.error) {
            throw new Error(tRes.error);
          }
          appliedTraits =
            typeof tRes.applied === "number"
              ? tRes.applied
              : traitPayloads.length * activeTargets.length;
        } else {
          appliedTraits = traitPayloads.length * activeTargets.length;
        }
      }

      const detailParts: string[] = [];
      if (ramEdits.length > 0) {
        detailParts.push(
          `Đã ghi ${appliedRam.toLocaleString("en-US")}/${ramEdits.length.toLocaleString("en-US")} trường RAM`
        );
      }
      if (skippedRam > 0) {
        detailParts.push(`${skippedRam} không đổi`);
      }
      if (appliedTraits > 0) {
        detailParts.push(`${appliedTraits} thói quen`);
      }
      if (typeof elapsedMs === "number" && Number.isFinite(elapsedMs)) {
        detailParts.push(`${Math.round(elapsedMs)}ms`);
      }

      setFeedback({
        tone: "success",
        title: `Hoàn tất cập nhật cho ${activeTargets.length} cầu thủ`,
        detail: detailParts.join(" · ") || summaryLabel,
      });
    } catch (err) {
      setFeedback({
        tone: "error",
        title: "Không thể hoàn tất sửa hàng loạt",
        detail:
          err instanceof Error && err.message
            ? err.message
            : "Đã xảy ra lỗi khi gửi lệnh RAM tới FM27 Bridge.",
      });
    } finally {
      setApplying(false);
      setProgressText("");
    }
  };

  const renderSelectiveColumn = (
    title: string,
    specs: readonly TemplateAttrSpec[]
  ) => {
    const colSelected = specs.reduce(
      (sum, s) => sum + ((selectiveAttrs[s.key] ?? 0) > 0 ? 1 : 0),
      0
    );

    return (
      <div className="surface-card rounded-xl p-3 flex flex-col gap-1 min-w-0">
        <div className="flex items-center justify-between px-1.5 pb-1">
          <span className="text-[11.5px] font-bold uppercase tracking-wider ink-secondary">
            {title}
          </span>
          <span
            className={`text-[11px] font-semibold tabular-nums ${
              colSelected > 0
                ? dark
                  ? "text-emerald-300"
                  : "text-emerald-700"
                : "ink-muted"
            }`}
          >
            {colSelected > 0 ? `${colSelected} chọn` : `0/${specs.length}`}
          </span>
        </div>

        <div className="flex flex-col gap-0.5">
          {specs.map((spec) => {
            const val = selectiveAttrs[spec.key] ?? 0;
            const isSet = val > 0;
            return (
              <div
                key={spec.key}
                className={`flex items-center justify-between gap-2 px-2 py-1 rounded-lg transition ${
                  isSet
                    ? dark
                      ? "bg-emerald-500/14"
                      : "bg-emerald-500/12"
                    : "row-interactive"
                }`}
              >
                <span
                  className={`text-[12.5px] truncate ${
                    isSet
                      ? dark
                        ? "text-emerald-200 font-semibold"
                        : "text-emerald-900 font-semibold"
                      : "ink-secondary"
                  }`}
                  title={`${spec.labelVi} (${spec.labelEn}) · 0 = giữ nguyên`}
                >
                  {spec.labelVi}
                </span>

                <div className="flex items-center gap-1 shrink-0">
                  {isSet && (
                    <button
                      type="button"
                      onClick={() => handleSelectiveAttrChange(spec.key, 0)}
                      className="btn-ghost w-5 h-5 rounded-md inline-flex items-center justify-center cursor-pointer"
                      title="Đặt về 0 (giữ nguyên)"
                      aria-label={`Bỏ chọn ${spec.labelVi}`}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                  <input
                    type="number"
                    min={0}
                    max={20}
                    step={1}
                    value={val}
                    aria-label={spec.labelVi}
                    onFocus={(e) => e.currentTarget.select()}
                    onChange={(e) =>
                      handleSelectiveAttrChange(
                        spec.key,
                        clampAttr0To20(e.target.value)
                      )
                    }
                    className={`w-12 h-7 rounded-lg text-center text-[12.5px] font-bold tabular-nums outline-none transition ${
                      isSet
                        ? dark
                          ? "bg-emerald-500/26 text-emerald-200"
                          : "bg-emerald-500/22 text-emerald-800"
                        : "surface-well ink-muted"
                    }`}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  const removedCount = Math.max(0, targets.length - activeTargets.length);
  const accent =
    typeof document !== "undefined"
      ? document.querySelector("[data-accent]")?.getAttribute("data-accent") ?? "emerald"
      : "emerald";

  return (
    <>
      {createPortal(
        <div
          data-accent={accent}
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !applying) {
              onClose();
            }
          }}
          role="dialog"
          aria-modal="true"
          aria-label="Sửa hàng loạt cầu thủ"
        >
          <div className="surface-modal rounded-2xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden animate-enter min-w-0">
            {/* ==================== HEADER ==================== */}
            <div className="px-5 pt-4 pb-3 flex flex-col gap-2.5 shrink-0">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-accent-soft text-accent inline-flex items-center justify-center shrink-0">
                    <Layers className="w-4.5 h-4.5" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h2 className="text-[16px] font-bold ink-primary">
                        Sửa hàng loạt
                      </h2>
                      <button
                        type="button"
                        onClick={() => setTargetsExpanded((prev) => !prev)}
                        className="px-2.5 py-0.5 rounded-full text-[11.5px] font-semibold bg-accent-soft text-accent inline-flex items-center gap-1 cursor-pointer hover:opacity-90 transition"
                        title="Nhấp để xem hoặc gỡ bớt cầu thủ khỏi danh sách"
                      >
                        <Users className="w-3 h-3" />
                        <span>Đang chọn {activeTargets.length} cầu thủ</span>
                        {targetsExpanded ? (
                          <ChevronUp className="w-3 h-3" />
                        ) : (
                          <ChevronDown className="w-3 h-3" />
                        )}
                      </button>
                      {removedCount > 0 && !onRemoveTarget && (
                        <button
                          type="button"
                          onClick={handleRestoreTargets}
                          className="btn-ghost h-6 px-2 rounded-full text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" />
                          Khôi phục ({removedCount})
                        </button>
                      )}
                      {onClearTargets && activeTargets.length > 0 && (
                        <button
                          type="button"
                          disabled={applying}
                          onClick={handleClearAllTargets}
                          title="Xóa sạch toàn bộ cầu thủ trong Giỏ đã chọn"
                          className="btn-ghost h-6 px-2 rounded-full text-[11px] font-semibold text-rose-400 hover:text-rose-300 inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
                        >
                          <Trash2 className="w-3 h-3" />
                          Xóa giỏ
                        </button>
                      )}
                    </div>
                    <p className="text-[11.5px] ink-muted truncate">
                      Ghi trực tiếp qua FM27 RAM Batch (~1ms) · Chỉ ghi đè các
                      mục bạn chọn
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={applying}
                  onClick={onClose}
                  className="btn-ghost w-8 h-8 rounded-xl inline-flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-40"
                  title="Đóng"
                  aria-label="Đóng"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Collapsible Target Pills Drawer */}
              {targetsExpanded && (
                <div className="surface-card rounded-xl p-2.5 flex flex-wrap gap-1.5 max-h-32 overflow-y-auto">
                  {activeTargets.length === 0 ? (
                    <span className="text-[12px] ink-muted px-1 py-0.5">
                      Danh sách trống — bấm &ldquo;Khôi phục&rdquo; để lấy lại các
                      cầu thủ ban đầu.
                    </span>
                  ) : (
                    activeTargets.map((t) => {
                      const isWoman = inferIsWomenEntity(t);
                      return (
                        <div
                          key={`${t.refKey}_${t.uid}`}
                          className="surface-elevated rounded-full pl-2.5 pr-1.5 py-1 inline-flex items-center gap-1.5 text-[11.5px]"
                        >
                          <span className="font-semibold ink-primary max-w-[160px] truncate">
                            {t.name}
                          </span>
                          {t.position && (
                            <span className="text-[10.5px] font-bold text-accent">
                              {t.position}
                            </span>
                          )}
                          {typeof t.ca === "number" && t.ca > 0 && (
                            <span className="text-[10.5px] tabular-nums ink-muted">
                              {t.ca}/{t.pa ?? "?"}
                            </span>
                          )}
                          {isWoman && (
                            <span
                              className={`px-1.5 py-0.5 rounded-full text-[9.5px] font-bold ${getWomenBadgeClass(
                                dark
                              )}`}
                            >
                              Nữ
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => handleRemoveTarget(t.refKey, t.uid)}
                            className="btn-ghost w-4.5 h-4.5 rounded-full inline-flex items-center justify-center cursor-pointer"
                            title={`Gỡ ${t.name}`}
                            aria-label={`Gỡ ${t.name}`}
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>
              )}

              {/* 3 Operation Segmented Tabs */}
              <div className="surface-well p-1 rounded-xl grid grid-cols-3 gap-1">
                <button
                  type="button"
                  onClick={() => {
                    setMode("selective");
                    setFeedback(null);
                  }}
                  className={`h-9 px-3 rounded-lg text-[12.5px] font-semibold inline-flex items-center justify-center gap-2 transition cursor-pointer ${
                    mode === "selective"
                      ? "surface-card ink-primary"
                      : "ink-secondary hover:ink-primary"
                  }`}
                >
                  <SlidersHorizontal className="w-3.5 h-3.5 text-accent shrink-0" />
                  <span className="truncate">Đặt chỉ số lẻ</span>
                  {selectiveTotalFields > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold tabular-nums bg-accent-soft text-accent">
                      {selectiveTotalFields}
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setMode("clone");
                    setFeedback(null);
                  }}
                  className={`h-9 px-3 rounded-lg text-[12.5px] font-semibold inline-flex items-center justify-center gap-2 transition cursor-pointer ${
                    mode === "clone"
                      ? "surface-card ink-primary"
                      : "ink-secondary hover:ink-primary"
                  }`}
                >
                  <Copy className="w-3.5 h-3.5 text-accent shrink-0" />
                  <span className="truncate">Sao chép từ cầu thủ</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setMode("template");
                    setFeedback(null);
                  }}
                  className={`h-9 px-3 rounded-lg text-[12.5px] font-semibold inline-flex items-center justify-center gap-2 transition cursor-pointer ${
                    mode === "template"
                      ? "surface-card ink-primary"
                      : "ink-secondary hover:ink-primary"
                  }`}
                >
                  <Sparkles className="w-3.5 h-3.5 text-accent shrink-0" />
                  <span className="truncate">Áp dụng mẫu</span>
                  <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold tabular-nums surface-elevated ink-muted">
                    {templates.length}
                  </span>
                </button>
              </div>
            </div>

            {/* ==================== SCROLLABLE BODY ==================== */}
            <div className="flex-1 overflow-y-auto px-5 pb-4 min-h-0 flex flex-col gap-3">
              {/* Progress / Feedback Banner */}
              {applying && (
                <div className="bg-accent-soft rounded-xl px-3.5 py-2.5 flex items-center gap-2.5">
                  <Loader2 className="w-4 h-4 animate-spin text-accent shrink-0" />
                  <span className="text-[12.5px] font-semibold text-accent">
                    {progressText || "Đang áp dụng thay đổi qua RAM..."}
                  </span>
                </div>
              )}

              {feedback && !applying && (
                <div
                  className={`rounded-xl px-3.5 py-2.5 flex items-start justify-between gap-3 ${
                    feedback.tone === "success"
                      ? dark
                        ? "bg-emerald-500/16 text-emerald-200"
                        : "bg-emerald-500/14 text-emerald-900"
                      : dark
                      ? "bg-rose-500/16 text-rose-200"
                      : "bg-rose-500/14 text-rose-900"
                  }`}
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    {feedback.tone === "success" ? (
                      <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0 text-emerald-400" />
                    ) : (
                      <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-rose-400" />
                    )}
                    <div className="min-w-0">
                      <div className="text-[12.5px] font-bold">
                        {feedback.title}
                      </div>
                      <div className="text-[11.5px] opacity-85">
                        {feedback.detail}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setFeedback(null)}
                    className="btn-ghost w-6 h-6 rounded-lg inline-flex items-center justify-center shrink-0 cursor-pointer"
                    aria-label="Đóng thông báo"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {/* ==================== MODE 1: SET ATTRIBUTES ==================== */}
              {mode === "selective" && (
                <div className="flex flex-col gap-3">
                  {/* Toolbar: Selected count + CA/PA override + GK switch + Clear */}
                  <div className="surface-card rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span
                        className={`px-2.5 py-1 rounded-full text-[11.5px] font-bold tabular-nums ${
                          selectiveSelectedCount > 0
                            ? dark
                              ? "bg-emerald-500/20 text-emerald-300"
                              : "bg-emerald-500/16 text-emerald-700"
                            : "surface-elevated ink-muted"
                        }`}
                      >
                        {selectiveSelectedCount} chỉ số đã chọn
                      </span>

                      {/* Optional CA / PA Overrides */}
                      <div className="flex items-center gap-1.5">
                        <span className="text-[11.5px] font-semibold ink-secondary">
                          CA
                        </span>
                        <input
                          type="number"
                          min={0}
                          max={200}
                          value={selectiveCa}
                          aria-label="Ghi đè CA (0 = giữ nguyên)"
                          title="0 = giữ nguyên CA hiện tại"
                          onFocus={(e) => e.currentTarget.select()}
                          onChange={(e) =>
                            setSelectiveCa(clampAbility0To200(e.target.value))
                          }
                          className={`w-15 h-7 rounded-lg text-center text-[12px] font-bold tabular-nums outline-none transition ${
                            selectiveCa > 0
                              ? dark
                                ? "bg-emerald-500/24 text-emerald-200"
                                : "bg-emerald-500/20 text-emerald-800"
                              : "surface-well ink-muted"
                          }`}
                        />
                      </div>

                      <div className="flex items-center gap-1.5">
                        <span className="text-[11.5px] font-semibold ink-secondary">
                          PA
                        </span>
                        <input
                          type="number"
                          min={0}
                          max={200}
                          value={selectivePa}
                          aria-label="Ghi đè PA (0 = giữ nguyên)"
                          title="0 = giữ nguyên PA hiện tại"
                          onFocus={(e) => e.currentTarget.select()}
                          onChange={(e) =>
                            setSelectivePa(clampAbility0To200(e.target.value))
                          }
                          className={`w-15 h-7 rounded-lg text-center text-[12px] font-bold tabular-nums outline-none transition ${
                            selectivePa > 0
                              ? dark
                                ? "bg-emerald-500/24 text-emerald-200"
                                : "bg-emerald-500/20 text-emerald-800"
                              : "surface-well ink-muted"
                          }`}
                        />
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      {/* Outfield vs GK Column Switch */}
                      <div className="surface-well p-0.5 rounded-lg inline-flex items-center gap-0.5">
                        <button
                          type="button"
                          onClick={() => setSelectiveGkMode(false)}
                          className={`h-6.5 px-2.5 rounded-md text-[11px] font-semibold transition cursor-pointer ${
                            !selectiveGkMode
                              ? "surface-card ink-primary"
                              : "ink-muted hover:ink-primary"
                          }`}
                        >
                          Cầu thủ sân
                        </button>
                        <button
                          type="button"
                          onClick={() => setSelectiveGkMode(true)}
                          className={`h-6.5 px-2.5 rounded-md text-[11px] font-semibold transition cursor-pointer inline-flex items-center gap-1 ${
                            selectiveGkMode
                              ? "surface-card ink-primary"
                              : "ink-muted hover:ink-primary"
                          }`}
                        >
                          <Shield className="w-3 h-3" />
                          Thủ môn
                        </button>
                      </div>

                      <button
                        type="button"
                        disabled={selectiveTotalFields === 0}
                        onClick={handleClearSelective}
                        className="btn-tonal h-7 px-2.5 rounded-lg text-[11.5px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
                      >
                        <Eraser className="w-3.5 h-3.5" />
                        <span>Xóa chọn</span>
                      </button>
                    </div>
                  </div>

                  {/* 3-Column Selective Attribute Grid */}
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    {renderSelectiveColumn(
                      selectiveGkMode ? "Thủ môn" : "Kỹ thuật",
                      selectiveGkMode
                        ? TEMPLATE_ATTR_GROUPS.goalkeeping
                        : TEMPLATE_ATTR_GROUPS.technical
                    )}
                    {renderSelectiveColumn("Tinh thần", TEMPLATE_ATTR_GROUPS.mental)}
                    {renderSelectiveColumn("Thể chất", TEMPLATE_ATTR_GROUPS.physical)}
                  </div>

                  {/* Collapsible Hidden Attributes Drawer */}
                  <div className="surface-card rounded-xl overflow-hidden">
                    <button
                      type="button"
                      onClick={() => setSelectiveHiddenOpen((prev) => !prev)}
                      className="w-full px-4 py-2.5 flex items-center justify-between gap-2 row-interactive cursor-pointer text-left"
                    >
                      <div className="flex items-center gap-2">
                        {selectiveHiddenOpen ? (
                          <ChevronDown className="w-4 h-4 ink-secondary" />
                        ) : (
                          <ChevronRight className="w-4 h-4 ink-secondary" />
                        )}
                        <span className="text-[12.5px] font-bold ink-primary">
                          Chỉ số ẩn (Hidden Attributes)
                        </span>
                        <span className="text-[11px] ink-muted">
                          0 = giữ nguyên
                        </span>
                      </div>
                      <span className="text-[11px] font-semibold tabular-nums text-accent">
                        {
                          TEMPLATE_ATTR_GROUPS.hidden.filter(
                            (h) => (selectiveAttrs[h.key] ?? 0) > 0
                          ).length
                        }
                        /{TEMPLATE_ATTR_GROUPS.hidden.length} chọn
                      </span>
                    </button>

                    {selectiveHiddenOpen && (
                      <div className="px-3.5 pb-3.5 pt-1 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                        {TEMPLATE_ATTR_GROUPS.hidden.map((spec) => {
                          const val = selectiveAttrs[spec.key] ?? 0;
                          const isSet = val > 0;
                          return (
                            <div
                              key={spec.key}
                              className={`rounded-xl px-3 py-2 flex items-center justify-between gap-2 transition ${
                                isSet
                                  ? dark
                                    ? "bg-emerald-500/16"
                                    : "bg-emerald-500/14"
                                  : "surface-elevated"
                              }`}
                            >
                              <span
                                className={`text-[12px] truncate ${
                                  isSet
                                    ? dark
                                      ? "text-emerald-200 font-semibold"
                                      : "text-emerald-900 font-semibold"
                                    : "ink-secondary"
                                }`}
                              >
                                {spec.labelVi}
                              </span>
                              <input
                                type="number"
                                min={0}
                                max={20}
                                step={1}
                                value={val}
                                aria-label={spec.labelVi}
                                onFocus={(e) => e.currentTarget.select()}
                                onChange={(e) =>
                                  handleSelectiveAttrChange(
                                    spec.key,
                                    clampAttr0To20(e.target.value)
                                  )
                                }
                                className={`w-12 h-7 rounded-lg text-center text-[12px] font-bold tabular-nums outline-none ${
                                  isSet
                                    ? dark
                                      ? "bg-emerald-500/26 text-emerald-200"
                                      : "bg-emerald-500/22 text-emerald-800"
                                    : "surface-well ink-muted"
                                }`}
                              />
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* ==================== MODE 2: CLONE FROM PLAYER ==================== */}
              {mode === "clone" && (
                <div className="flex flex-col gap-3.5">
                  {/* Live Player Search */}
                  <div className="surface-card rounded-xl p-4 flex flex-col gap-2.5" ref={cloneSearchRef}>
                    <label className="text-[12.5px] font-bold ink-primary">
                      Tìm cầu thủ nguồn để sao chép
                    </label>
                    <div className="relative">
                      <div className="surface-well rounded-xl px-3.5 h-10 flex items-center gap-2.5">
                        {cloneSearching || cloneLoadingSource ? (
                          <Loader2 className="w-4 h-4 animate-spin text-accent shrink-0" />
                        ) : (
                          <Search className="w-4 h-4 ink-muted shrink-0" />
                        )}
                        <input
                          type="text"
                          value={cloneQuery}
                          onFocus={() => {
                            if (cloneResults.length > 0) setCloneDropdownOpen(true);
                          }}
                          onChange={(e) => setCloneQuery(e.target.value)}
                          placeholder="Nhập tên cầu thủ (VD: Haaland, Bellingham, Mbappe...)"
                          className="w-full bg-transparent text-[13px] ink-primary placeholder:ink-muted outline-none"
                        />
                        {cloneQuery && !cloneLoadingSource && (
                          <button
                            type="button"
                            onClick={() => {
                              setCloneQuery("");
                              setCloneResults([]);
                              setCloneDropdownOpen(false);
                            }}
                            className="btn-ghost w-6 h-6 rounded-lg inline-flex items-center justify-center shrink-0 cursor-pointer"
                            aria-label="Xóa từ khóa"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>

                      {cloneDropdownOpen && cloneResults.length > 0 && (
                        <div className="absolute left-0 right-0 top-[calc(100%+6px)] z-30 surface-modal rounded-xl p-1.5 max-h-60 overflow-y-auto">
                          {cloneResults.map((hit) => {
                            const isWoman = inferIsWomenEntity(hit);
                            return (
                              <button
                                key={`${hit.refKey}_${hit.uid}`}
                                type="button"
                                onClick={() => void handleSelectCloneSource(hit)}
                                className="w-full px-3 py-2 rounded-lg row-interactive flex items-center justify-between gap-2 text-left cursor-pointer"
                              >
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5">
                                    <span className="text-[13px] font-semibold ink-primary truncate">
                                      {hit.name}
                                    </span>
                                    {isWoman && (
                                      <span
                                        className={`px-1.5 py-0.5 rounded-full text-[9.5px] font-bold ${getWomenBadgeClass(
                                          dark
                                        )}`}
                                      >
                                        Nữ
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-[11px] ink-muted">
                                    UID #{hit.uid}
                                    {hit.category ? ` · ${hit.category}` : ""}
                                  </div>
                                </div>
                                <span className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-accent-soft text-accent shrink-0">
                                  Chọn làm nguồn
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {cloneSourceError && (
                      <p className="text-[12px] text-rose-400 font-medium">
                        {cloneSourceError}
                      </p>
                    )}
                  </div>

                  {/* Loaded Source Player Card */}
                  {cloneSourceEntity && cloneSourcePreview ? (
                    <>
                      <div className="surface-card rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-11 h-11 rounded-xl bg-accent-soft text-accent inline-flex items-center justify-center shrink-0">
                            <UserCheck className="w-5 h-5" />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-[14.5px] font-bold ink-primary truncate">
                                {cloneSourceEntity.name}
                              </span>
                              <span className="px-2 py-0.5 rounded-full text-[10.5px] font-bold bg-accent-soft text-accent">
                                {cloneSourcePreview.isGoalkeeper
                                  ? "Thủ môn"
                                  : "Cầu thủ sân"}
                              </span>
                              {inferIsWomenEntity(cloneSourceEntity) && (
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${getWomenBadgeClass(
                                    dark
                                  )}`}
                                >
                                  Nữ
                                </span>
                              )}
                            </div>
                            <div className="mt-1 flex items-center gap-2 flex-wrap text-[11.5px] ink-secondary tabular-nums">
                              <span className="font-bold ink-primary">
                                CA {cloneSourcePreview.ca}
                              </span>
                              <span>·</span>
                              <span className="font-bold text-accent">
                                PA {cloneSourcePreview.pa}
                              </span>
                              <span>·</span>
                              <span>UID #{cloneSourceEntity.uid}</span>
                              {topPositionBadges(cloneSourcePreview.positions).map(
                                (p) => (
                                  <span
                                    key={p.code}
                                    className="px-1.5 py-0.5 rounded-md text-[10.5px] font-bold surface-elevated ink-primary"
                                  >
                                    {p.code} {p.value}
                                  </span>
                                )
                              )}
                            </div>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            setCloneSourceEntity(null);
                            setCloneQuery("");
                          }}
                          className="btn-tonal h-8 px-3 rounded-lg text-[11.5px] font-semibold cursor-pointer"
                        >
                          Đổi cầu thủ khác
                        </button>
                      </div>

                      {/* Clone Section Checkboxes */}
                      <div className="surface-card rounded-xl p-4 flex flex-col gap-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="text-[13px] font-bold ink-primary">
                            Chọn các nhóm dữ liệu cần sao chép
                          </h3>
                          <span className="text-[11px] ink-muted inline-flex items-center gap-1">
                            <Zap className="w-3 h-3 text-accent" />
                            Chỉ số, Vị trí, CA/PA chạy trực tiếp trên RAM (~1ms)
                          </span>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                          {(
                            [
                              {
                                key: "attributes" as const,
                                label: "Chỉ số chính",
                                sub: `${cloneFullCounts.attrs} chỉ số Kỹ thuật/TM, Tinh thần, Thể chất`,
                              },
                              {
                                key: "hidden" as const,
                                label: "Chỉ số ẩn",
                                sub: `${cloneFullCounts.hidden} chỉ số ẩn & tính cách`,
                              },
                              {
                                key: "positions" as const,
                                label: "Vị trí",
                                sub: `${cloneFullCounts.positions} vị trí & chân thuận`,
                              },
                              {
                                key: "caPa" as const,
                                label: "CA / PA",
                                sub: `CA ${cloneSourcePreview.ca} · PA ${cloneSourcePreview.pa}`,
                              },
                              {
                                key: "traits" as const,
                                label: "Thói quen (Traits)",
                                sub: onApplyTraits
                                  ? `${cloneFullCounts.traits} thói quen đang bật`
                                  : `${cloneFullCounts.traits} thói quen (chưa bật đồng bộ Traits)`,
                              },
                            ] as const
                          ).map((item) => {
                            const checked = cloneSections[item.key];
                            const disabledTrait =
                              item.key === "traits" && !onApplyTraits;
                            return (
                              <button
                                key={item.key}
                                type="button"
                                role="checkbox"
                                aria-checked={checked}
                                disabled={disabledTrait}
                                onClick={() =>
                                  setCloneSections((prev) => ({
                                    ...prev,
                                    [item.key]: !prev[item.key],
                                  }))
                                }
                                className={`rounded-xl p-3 text-left flex items-start gap-2.5 transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                                  checked
                                    ? "bg-accent-soft"
                                    : "surface-well hover:bg-[var(--bg-elevated)]"
                                }`}
                              >
                                <span
                                  className={`w-4.5 h-4.5 mt-0.5 rounded-md inline-flex items-center justify-center shrink-0 transition ${
                                    checked
                                      ? "bg-accent"
                                      : "surface-elevated ink-muted"
                                  }`}
                                >
                                  {checked && <Check className="w-3 h-3" />}
                                </span>
                                <div className="min-w-0">
                                  <div
                                    className={`text-[12.5px] font-bold ${
                                      checked ? "text-accent" : "ink-primary"
                                    }`}
                                  >
                                    {item.label}
                                  </div>
                                  <div className="text-[11px] ink-muted mt-0.5">
                                    {item.sub}
                                  </div>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </>
                  ) : (
                    <div className="surface-card rounded-xl py-10 px-6 text-center flex flex-col items-center gap-2">
                      <div className="w-12 h-12 rounded-2xl surface-elevated ink-muted inline-flex items-center justify-center">
                        <Copy className="w-5 h-5" />
                      </div>
                      <p className="text-[13.5px] font-bold ink-primary">
                        Chưa chọn cầu thủ nguồn
                      </p>
                      <p className="text-[12px] ink-muted max-w-md">
                        Tìm kiếm bất kỳ cầu thủ nào trong save ở ô phía trên để
                        sao chép bộ chỉ số, vị trí, CA/PA hoặc thói quen sang{" "}
                        {activeTargets.length} cầu thủ đang chọn.
                      </p>
                    </div>
                  )}
                </div>
              )}

              {/* ==================== MODE 3: APPLY TEMPLATE ==================== */}
              {mode === "template" && (
                <div className="flex flex-col gap-3">
                  {/* Top Action Bar */}
                  <div className="surface-card rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
                    <div className="surface-well rounded-xl px-3 h-8 flex items-center gap-2 flex-1 min-w-[200px]">
                      <Search className="w-3.5 h-3.5 ink-muted shrink-0" />
                      <input
                        type="text"
                        value={templateSearch}
                        onChange={(e) => setTemplateSearch(e.target.value)}
                        placeholder="Lọc mẫu cầu thủ..."
                        className="w-full bg-transparent text-[12.5px] ink-primary placeholder:ink-muted outline-none"
                      />
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {/* Live CA = RCA Toggle for Selected Template */}
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={templateSyncRca}
                        onClick={() => setTemplateSyncRca((prev) => !prev)}
                        className={`h-8 px-2.5 rounded-lg text-[12px] font-semibold inline-flex items-center gap-2 transition cursor-pointer ${
                          templateSyncRca
                            ? "bg-accent-soft text-accent"
                            : "btn-tonal ink-secondary"
                        }`}
                        title="Tự động tính CA khớp với Recommended CA (RCA) của mẫu"
                      >
                        <span
                          className={`w-4 h-4 rounded-md inline-flex items-center justify-center ${
                            templateSyncRca ? "bg-accent" : "surface-well"
                          }`}
                        >
                          {templateSyncRca && <Check className="w-3 h-3" />}
                        </span>
                        <span>CA = RCA</span>
                        {selectedTemplate && (
                          <span className="text-[11px] font-bold tabular-nums opacity-90">
                            ({selectedTemplateEffectiveCa})
                          </span>
                        )}
                      </button>

                      {selectedTemplate &&
                        selectedTemplate.traits.length > 0 &&
                        onApplyTraits && (
                          <button
                            type="button"
                            role="checkbox"
                            aria-checked={templateApplyTraits}
                            onClick={() =>
                              setTemplateApplyTraits((prev) => !prev)
                            }
                            className={`h-8 px-2.5 rounded-lg text-[12px] font-semibold inline-flex items-center gap-1.5 transition cursor-pointer ${
                              templateApplyTraits
                                ? "bg-accent-soft text-accent"
                                : "btn-tonal ink-secondary"
                            }`}
                          >
                            <span
                              className={`w-4 h-4 rounded-md inline-flex items-center justify-center ${
                                templateApplyTraits
                                  ? "bg-accent"
                                  : "surface-well"
                              }`}
                            >
                              {templateApplyTraits && (
                                <Check className="w-3 h-3" />
                              )}
                            </span>
                            <span>Kèm {selectedTemplate.traits.length} Traits</span>
                          </button>
                        )}

                      <button
                        type="button"
                        onClick={() => {
                          setEditingTemplate(null);
                          setTemplateEditorOpen(true);
                        }}
                        className="btn-primary h-8 px-3 rounded-lg text-[12px] inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Tạo mẫu mới</span>
                      </button>
                    </div>
                  </div>

                  {/* Template Cards Grid */}
                  {filteredTemplates.length === 0 ? (
                    <div className="surface-card rounded-xl py-8 px-6 text-center flex flex-col items-center gap-2.5">
                      <p className="text-[13px] font-semibold ink-primary">
                        Chưa có mẫu nào phù hợp
                      </p>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingTemplate(null);
                            setTemplateEditorOpen(true);
                          }}
                          className="btn-primary h-8 px-3.5 rounded-lg text-[12px] inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Tạo mẫu mới</span>
                        </button>
                        {templates.length === 0 && (
                          <button
                            type="button"
                            onClick={handleRestoreBuiltInTemplates}
                            className="btn-tonal h-8 px-3.5 rounded-lg text-[12px] inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>Khôi phục 4 mẫu mặc định</span>
                          </button>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {filteredTemplates.map((tpl) => {
                        const isSelected = tpl.id === selectedTemplateId;
                        const attrCount = Object.values(tpl.attributes).filter(
                          (v) => v > 0
                        ).length;
                        const rcaVal = computeRecommendedCa(
                          tpl.attributes,
                          tpl.positions,
                          tpl.isGoalkeeper
                        );
                        const shownCa =
                          isSelected && templateSyncRca
                            ? rcaVal
                            : tpl.syncCaToRca
                            ? rcaVal
                            : tpl.ca;
                        const posBadges = topPositionBadges(tpl.positions, 3);

                        return (
                          <div
                            key={tpl.id}
                            onClick={() => setSelectedTemplateId(tpl.id)}
                            className={`rounded-xl p-3.5 flex flex-col justify-between gap-2.5 cursor-pointer transition ${
                              isSelected
                                ? "bg-accent-soft"
                                : "surface-card-interactive"
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  {isSelected && (
                                    <span className="w-4.5 h-4.5 rounded-full bg-accent inline-flex items-center justify-center shrink-0">
                                      <Check className="w-3 h-3" />
                                    </span>
                                  )}
                                  <h4 className="text-[13.5px] font-bold ink-primary truncate">
                                    {tpl.name}
                                  </h4>
                                </div>

                                <div className="mt-1.5 flex items-center gap-1.5 flex-wrap">
                                  <span
                                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                      tpl.builtIn
                                        ? "surface-elevated ink-secondary"
                                        : dark
                                        ? "bg-sky-500/18 text-sky-300"
                                        : "bg-sky-500/14 text-sky-700"
                                    }`}
                                  >
                                    {tpl.builtIn ? "Mặc định" : "Tùy chỉnh"}
                                  </span>
                                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold surface-elevated ink-secondary">
                                    {tpl.isGoalkeeper
                                      ? "Thủ môn"
                                      : "Cầu thủ sân"}
                                  </span>
                                  {tpl.sourcePlayerName && (
                                    <span className="text-[10.5px] ink-muted truncate">
                                      từ {tpl.sourcePlayerName}
                                    </span>
                                  )}
                                </div>
                              </div>

                              <div
                                className="flex items-center gap-1 shrink-0"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingTemplate(tpl);
                                    setTemplateEditorOpen(true);
                                  }}
                                  className="btn-tonal h-7 px-2 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                                  title="Chỉnh sửa mẫu"
                                >
                                  <Pencil className="w-3 h-3" />
                                  <span>Sửa</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteTemplate(tpl.id)}
                                  className="btn-ghost w-7 h-7 rounded-lg inline-flex items-center justify-center cursor-pointer hover:text-rose-400"
                                  title="Xóa mẫu"
                                  aria-label={`Xóa mẫu ${tpl.name}`}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>

                            {/* Preview Stats Row */}
                            <div className="flex items-center justify-between gap-2 flex-wrap pt-1">
                              <div className="flex items-center gap-2 text-[11.5px] tabular-nums">
                                <span className="px-2 py-0.5 rounded-md font-bold surface-elevated ink-primary">
                                  CA {shownCa}
                                </span>
                                <span className="px-2 py-0.5 rounded-md font-bold surface-elevated text-accent">
                                  PA {tpl.pa}
                                </span>
                                <span className="ink-secondary font-medium">
                                  {attrCount} chỉ số
                                </span>
                                {tpl.traits.length > 0 && (
                                  <span className="ink-muted">
                                    · {tpl.traits.length} traits
                                  </span>
                                )}
                              </div>

                              {posBadges.length > 0 && (
                                <div className="flex items-center gap-1">
                                  {posBadges.map((p) => (
                                    <span
                                      key={p.code}
                                      className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold tabular-nums ${
                                        dark
                                          ? "bg-emerald-500/18 text-emerald-300"
                                          : "bg-emerald-500/15 text-emerald-700"
                                      }`}
                                    >
                                      {p.code} {p.value}
                                    </span>
                                  ))}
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
            </div>

            {/* ==================== FOOTER ==================== */}
            <div className="px-5 py-3.5 surface-elevated flex flex-wrap items-center justify-between gap-3 shrink-0">
              <div className="text-[12px] ink-secondary font-medium truncate max-w-xl">
                {pendingSummary.label}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={applying}
                  onClick={onClose}
                  className="btn-ghost h-9 px-4 rounded-xl text-[13px] font-semibold cursor-pointer disabled:opacity-40"
                >
                  {feedback?.tone === "success" ? "Đóng" : "Hủy"}
                </button>
                <button
                  type="button"
                  disabled={applying || !pendingSummary.canApply}
                  onClick={() => void handleExecuteApply()}
                  className="btn-primary h-9 px-4 rounded-xl text-[13px] inline-flex items-center gap-2 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  {applying ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Zap className="w-4 h-4" />
                  )}
                  <span>
                    {applying
                      ? "Đang áp dụng..."
                      : `Áp dụng cho ${activeTargets.length} cầu thủ`}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Nested Template Editor Modal (z-60) */}
      <TemplateEditorModal
        open={templateEditorOpen}
        dark={dark}
        initialTemplate={editingTemplate}
        onClose={() => {
          setTemplateEditorOpen(false);
          setEditingTemplate(null);
        }}
        onSave={handleSaveTemplate}
        onSearchPlayers={onSearchPlayers}
        onLoadPlayerEntity={onLoadPlayerEntity}
      />
    </>
  );
};
