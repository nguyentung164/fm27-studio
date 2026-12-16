import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Activity,
  AlertCircle,
  ArrowRight,
  Bookmark,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Copy,
  Eraser,
  Eye,
  Filter,
  Layers,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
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
import { bridgeApi, desktopApi } from "../api";
import type {
  EntityResponse,
  GlobalSearchResult,
  PresetItem,
  RamDirectBatchEdit,
} from "../types";
import { getWomenBadgeClass, inferIsWomenEntity } from "../utils/gender";
import {
  MASS_EDIT_FITNESS_SPECS,
  buildDryRunPreviewRows,
  buildMassEditRamReadRequests,
  buildRamEditsFromMassRules,
  extractPresetMassRules,
  filterMassEditTargets,
  formatMassRuleOperation,
  getMassEditFieldSpec,
  hasActiveMassEditFilter,
  parseMassEditRamReadResults,
  type DryRunPreviewRow,
  type MassEditNumericRule,
  type MassEditOpMode,
  type MassEditTargetFilter,
} from "../utils/massEditEngine";
import { BUILT_IN_PRESETS, normalizePresetCategory } from "../utils/presets";
import {
  BUILT_IN_PLAYER_TEMPLATES,
  RAM_GROUP_PLAYER,
  RAM_PATH_ABILITY,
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

import { AppSelect } from "./ui/AppSelect";
export interface BulkEditTargetPlayer {
  refKey: string;
  uid: number;
  name: string;
  position?: string;
  ca?: number;
  pa?: number;
  isFemale?: boolean;
  /** Optional extended metadata for Mass Edit 2.0 target filtering & dry-run preview */
  age?: number;
  isNewgen?: boolean;
  condition?: number;
  sharpness?: number;
  fatigue?: number;
  morale?: number;
  isGoalkeeper?: boolean;
  attrValues?: Record<string, number>;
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
  /** Optional presets list for Mass Edit 2.0 "Áp Preset hàng loạt" (falls back to BUILT_IN_PRESETS) */
  presets?: PresetItem[];
}

type OperationMode = "selective" | "preset" | "clone" | "template";

interface ApplyFeedback {
  tone: "success" | "error";
  title: string;
  detail: string;
}

interface EditablePresetRule extends MassEditNumericRule {
  enabled: boolean;
  amountDraft: string;
}

function parseOptionalIntInput(raw: string): number | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const n = Number(trimmed);
  if (!Number.isFinite(n)) return undefined;
  return Math.trunc(n);
}

function parseNumericDraft(
  raw: string | undefined,
  allowZero: boolean
): number | null {
  if (raw === undefined) return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed === "-" || trimmed === "+") return null;
  const n = Number(trimmed);
  if (!Number.isFinite(n)) return null;
  const rounded = Math.round(n);
  if (!allowZero && rounded === 0) return null;
  return rounded;
}

function sanitizeClampBound(raw: string, fallback: number, hardMin: number, hardMax: number): number {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === "-") return fallback;
  const n = Number(trimmed);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(hardMax, Math.max(hardMin, Math.round(n)));
}

function formatSignedDelta(delta: number): string {
  return delta > 0 ? `+${delta}` : String(delta);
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
  presets: presetsProp,
}) => {
  const [mode, setMode] = useState<OperationMode>("selective");
  const [activeTargets, setActiveTargets] = useState<BulkEditTargetPlayer[]>([]);
  const [targetsExpanded, setTargetsExpanded] = useState(false);

  // Mass Edit 2.0 — Target Quick-Filter Bar state
  const [filterMaxAge, setFilterMaxAge] = useState("");
  const [filterMinPa, setFilterMinPa] = useState("");
  const [filterPosition, setFilterPosition] = useState("");
  const [filterNewgenOnly, setFilterNewgenOnly] = useState(false);

  // Live RAM read cache for Relative (+/- / %) and Dry-Run Preview
  const [ramReadValues, setRamReadValues] = useState<
    Record<string, Record<string, number>>
  >({});
  const [ramReading, setRamReading] = useState(false);
  const [ramReadError, setRamReadError] = useState<string | null>(null);
  const [previewExpanded, setPreviewExpanded] = useState(true);
  const [previewShowAll, setPreviewShowAll] = useState(false);

  // Mode 1: Selective attributes state (Mass Edit 2.0 Relative + Min/Max Clamps + Fitness)
  const [selectiveGkMode, setSelectiveGkMode] = useState(false);
  const [selectiveOpMode, setSelectiveOpMode] = useState<MassEditOpMode>("set");
  const [selectiveAttrInputs, setSelectiveAttrInputs] = useState<
    Record<string, string>
  >({});
  const [selectiveFitnessInputs, setSelectiveFitnessInputs] = useState<
    Record<string, string>
  >({});
  const [selectiveCaInput, setSelectiveCaInput] = useState("");
  const [selectivePaInput, setSelectivePaInput] = useState("");
  const [abilityMinClamp, setAbilityMinClamp] = useState(1);
  const [abilityMaxClamp, setAbilityMaxClamp] = useState(200);
  const [attrMinClamp, setAttrMinClamp] = useState(1);
  const [attrMaxClamp, setAttrMaxClamp] = useState(20);
  const [fitnessMinClamp, setFitnessMinClamp] = useState(0);
  const [fitnessMaxClamp, setFitnessMaxClamp] = useState(10000);
  const [selectiveFitnessOpen, setSelectiveFitnessOpen] = useState(false);
  const [selectiveHiddenOpen, setSelectiveHiddenOpen] = useState(false);

  // Mode 1.5: Mass Preset Apply ("Áp Preset hàng loạt") state
  const [loadedStoredPresets, setLoadedStoredPresets] = useState<PresetItem[]>(
    []
  );
  const [presetSearch, setPresetSearch] = useState("");
  const [selectedPresetId, setSelectedPresetId] = useState<string | null>(null);
  const [presetRules, setPresetRules] = useState<EditablePresetRule[]>([]);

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

  // Merge Player presets from prop (or storage fallback) + BUILT_IN_PRESETS
  const availablePlayerPresets = useMemo<PresetItem[]>(() => {
    const builtInPlayer = BUILT_IN_PRESETS.filter(
      (p) => normalizePresetCategory(p.category) === "Player"
    );
    const builtInIds = new Set(builtInPlayer.map((p) => p.id));
    const sourceList =
      Array.isArray(presetsProp) && presetsProp.length > 0
        ? presetsProp
        : loadedStoredPresets;
    const customPlayer = sourceList.filter(
      (p) =>
        p &&
        normalizePresetCategory(p.category) === "Player" &&
        !p.builtIn &&
        !builtInIds.has(p.id)
    );
    const seen = new Set<string>();
    const out: PresetItem[] = [];
    for (const p of [...customPlayer, ...builtInPlayer]) {
      if (!p.id || seen.has(p.id)) continue;
      seen.add(p.id);
      out.push(p);
    }
    return out;
  }, [presetsProp, loadedStoredPresets]);

  // Reset / hydrate state when modal opens
  useEffect(() => {
    if (!open) return;
    setActiveTargets(Array.isArray(targets) ? [...targets] : []);
    setTargetsExpanded(false);
    setFeedback(null);
    setApplying(false);
    setProgressText("");
    setRamReadValues({});
    setRamReadError(null);
    setPreviewShowAll(false);

    const loaded = loadPlayerTemplates();
    setTemplates(loaded);
    setSelectedTemplateId((prev) =>
      prev && loaded.some((t) => t.id === prev)
        ? prev
        : loaded[0]?.id ?? null
    );

    if (!presetsProp) {
      let cancelled = false;
      void desktopApi
        .loadPresets()
        .then((list) => {
          if (!cancelled && Array.isArray(list)) {
            setLoadedStoredPresets(list);
          }
        })
        .catch(() => {
          // Fallback seamlessly to BUILT_IN_PRESETS
        });
      return () => {
        cancelled = true;
      };
    }
  }, [open, targets, presetsProp]);

  // Ensure a valid preset is selected and hydrate editable rules when preset changes
  useEffect(() => {
    if (!open) return;
    setSelectedPresetId((prev) =>
      prev && availablePlayerPresets.some((p) => p.id === prev)
        ? prev
        : availablePlayerPresets[0]?.id ?? null
    );
  }, [open, availablePlayerPresets]);

  const selectedPreset = useMemo(
    () =>
      availablePlayerPresets.find((p) => p.id === selectedPresetId) ?? null,
    [availablePlayerPresets, selectedPresetId]
  );

  useEffect(() => {
    if (!selectedPreset) {
      setPresetRules([]);
      return;
    }
    const parsed = extractPresetMassRules(selectedPreset);
    setPresetRules(
      parsed.map((r) => ({
        ...r,
        enabled: true,
        amountDraft: String(r.amount),
      }))
    );
  }, [selectedPreset]);

  // Target Quick-Filter computation
  const targetFilter = useMemo<MassEditTargetFilter>(
    () => ({
      maxAge: parseOptionalIntInput(filterMaxAge),
      minPa: parseOptionalIntInput(filterMinPa),
      positionContains: filterPosition.trim() || undefined,
      newgenOnly: filterNewgenOnly || undefined,
    }),
    [filterMaxAge, filterMinPa, filterPosition, filterNewgenOnly]
  );

  const isFilterActive = useMemo(
    () => hasActiveMassEditFilter(targetFilter),
    [targetFilter]
  );

  const matchedTargets = useMemo(
    () => filterMassEditTargets(activeTargets, targetFilter),
    [activeTargets, targetFilter]
  );

  const matchedTargetKeySet = useMemo(
    () => new Set(matchedTargets.map((t) => `${t.refKey}_${t.uid}`)),
    [matchedTargets]
  );

  const hasAnyAgeMeta = useMemo(
    () =>
      activeTargets.some(
        (t) => typeof t.age === "number" && Number.isFinite(t.age)
      ),
    [activeTargets]
  );

  const hasAnyNewgenMeta = useMemo(
    () => activeTargets.some((t) => typeof t.isNewgen === "boolean"),
    [activeTargets]
  );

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

  // Selective mode computed numeric rules (Mass Edit 2.0: = / +/- / % + Clamps + Fitness)
  const selectiveRules = useMemo<MassEditNumericRule[]>(() => {
    const rules: MassEditNumericRule[] = [];
    const allowZeroAttr = false;

    const caVal = parseNumericDraft(selectiveCaInput, false);
    if (caVal !== null) {
      rules.push({
        fieldKey: "ca",
        label: "Năng lực hiện tại (CA)",
        englishAlias: "Current Ability",
        group: "Năng lực",
        sectionGroup: RAM_GROUP_PLAYER,
        path: RAM_PATH_ABILITY,
        name: "Năng lực hiện tại",
        op: selectiveOpMode,
        amount: caVal,
        minClamp: abilityMinClamp,
        maxClamp: abilityMaxClamp,
      });
    }

    const paVal = parseNumericDraft(selectivePaInput, false);
    if (paVal !== null) {
      rules.push({
        fieldKey: "pa",
        label: "Tiềm năng (PA)",
        englishAlias: "Potential Ability",
        group: "Năng lực",
        sectionGroup: RAM_GROUP_PLAYER,
        path: RAM_PATH_ABILITY,
        name: "Tiềm năng",
        op: selectiveOpMode,
        amount: paVal,
        minClamp: abilityMinClamp,
        maxClamp: abilityMaxClamp,
      });
    }

    for (const fitSpec of MASS_EDIT_FITNESS_SPECS) {
      const allowZeroFit =
        selectiveOpMode === "set" && fitSpec.fieldKey === "fatigue";
      const fitVal = parseNumericDraft(
        selectiveFitnessInputs[fitSpec.fieldKey],
        allowZeroFit
      );
      if (fitVal === null) continue;
      const isScale10k =
        fitSpec.fieldKey === "condition" || fitSpec.fieldKey === "sharpness";
      rules.push({
        fieldKey: fitSpec.fieldKey,
        label: fitSpec.label,
        englishAlias: fitSpec.englishAlias,
        group: fitSpec.group,
        sectionGroup: fitSpec.sectionGroup,
        path: fitSpec.path,
        name: fitSpec.name,
        op: selectiveOpMode,
        amount: fitVal,
        minClamp: isScale10k ? fitnessMinClamp : fitSpec.minClamp,
        maxClamp: isScale10k ? fitnessMaxClamp : fitSpec.maxClamp,
      });
    }

    for (const [key, raw] of Object.entries(selectiveAttrInputs)) {
      const val = parseNumericDraft(raw, allowZeroAttr);
      if (val === null) continue;
      const spec = getMassEditFieldSpec(key, selectiveGkMode);
      if (!spec) continue;
      rules.push({
        fieldKey: spec.fieldKey,
        label: spec.label,
        englishAlias: spec.englishAlias,
        group: spec.group,
        sectionGroup: spec.sectionGroup,
        path: spec.path,
        name: spec.name,
        op: selectiveOpMode,
        amount: val,
        minClamp: attrMinClamp,
        maxClamp: attrMaxClamp,
      });
    }

    return rules;
  }, [
    selectiveCaInput,
    selectivePaInput,
    selectiveFitnessInputs,
    selectiveAttrInputs,
    selectiveOpMode,
    selectiveGkMode,
    abilityMinClamp,
    abilityMaxClamp,
    attrMinClamp,
    attrMaxClamp,
    fitnessMinClamp,
    fitnessMaxClamp,
  ]);

  const selectiveSelectedAttrCount = useMemo(
    () =>
      Object.values(selectiveAttrInputs).reduce(
        (sum, raw) => sum + (parseNumericDraft(raw, false) !== null ? 1 : 0),
        0
      ),
    [selectiveAttrInputs]
  );

  const selectiveSelectedFitnessCount = useMemo(
    () =>
      MASS_EDIT_FITNESS_SPECS.reduce((sum, spec) => {
        const allowZero =
          selectiveOpMode === "set" && spec.fieldKey === "fatigue";
        return (
          sum +
          (parseNumericDraft(selectiveFitnessInputs[spec.fieldKey], allowZero) !==
          null
            ? 1
            : 0)
        );
      }, 0),
    [selectiveFitnessInputs, selectiveOpMode]
  );

  const selectiveTotalFields = selectiveRules.length;

  // Preset Mass Edit computed lists & Dry-Run preview rows
  const filteredPresets = useMemo(() => {
    const q = presetSearch.trim();
    if (!q) return availablePlayerPresets;
    return availablePlayerPresets.filter((p) =>
      matchesQuery(`${p.name} ${p.description ?? ""} ${p.category ?? ""}`, q)
    );
  }, [availablePlayerPresets, presetSearch]);

  const enabledPresetRules = useMemo<MassEditNumericRule[]>(
    () => presetRules.filter((r) => r.enabled),
    [presetRules]
  );

  const selectivePreviewRows = useMemo(
    () =>
      mode === "selective" && selectiveRules.length > 0
        ? buildDryRunPreviewRows(matchedTargets, selectiveRules, ramReadValues)
        : [],
    [mode, matchedTargets, selectiveRules, ramReadValues]
  );

  const presetPreviewRows = useMemo(
    () =>
      mode === "preset" && enabledPresetRules.length > 0
        ? buildDryRunPreviewRows(
            matchedTargets,
            enabledPresetRules,
            ramReadValues
          )
        : [],
    [mode, matchedTargets, enabledPresetRules, ramReadValues]
  );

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

  // Ready-to-apply preview counts (uses filtered matchedTargets)
  const pendingSummary = useMemo(() => {
    const nTargets = matchedTargets.length;
    if (activeTargets.length === 0) {
      return {
        canApply: false,
        ramCount: 0,
        traitCount: 0,
        label: "Chưa có cầu thủ nào được chọn",
      };
    }
    if (nTargets === 0) {
      return {
        canApply: false,
        ramCount: 0,
        traitCount: 0,
        label: `Không có cầu thủ nào khớp bộ lọc (0/${activeTargets.length})`,
      };
    }

    if (mode === "selective") {
      const totalRam = selectiveRules.length * nTargets;
      const modeTag =
        selectiveOpMode === "set"
          ? "="
          : selectiveOpMode === "add"
          ? "+/-"
          : "%";
      return {
        canApply: totalRam > 0,
        ramCount: totalRam,
        traitCount: 0,
        label:
          totalRam > 0
            ? `[${modeTag}] ${selectiveRules.length} trường × ${nTargets} cầu thủ = ${totalRam} lượt ghi`
            : "Nhập ít nhất 1 chỉ số, CA/PA hoặc Thể lực để áp dụng",
      };
    }

    if (mode === "preset") {
      if (!selectedPreset) {
        return {
          canApply: false,
          ramCount: 0,
          traitCount: 0,
          label: "Chọn 1 Preset cầu thủ để áp hàng loạt",
        };
      }
      const totalRam = enabledPresetRules.length * nTargets;
      const relCount = enabledPresetRules.filter((r) => r.op !== "set").length;
      return {
        canApply: totalRam > 0,
        ramCount: totalRam,
        traitCount: 0,
        label:
          totalRam > 0
            ? `Preset "${selectedPreset.name}": ${enabledPresetRules.length} trường${
                relCount > 0 ? ` (${relCount} tương đối)` : ""
              } × ${nTargets} cầu thủ = ${totalRam} lượt ghi`
            : "Chọn ít nhất 1 chỉ số trong Preset để áp dụng",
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
            ? `Sao chép từ ${cloneSourceEntity.name}: ${ramCount} lượt ghi${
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
      matchedTargets,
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
      label: `Mẫu "${selectedTemplate.name}" → ${nTargets} cầu thủ (${edits.length} lượt ghi${
        traitCount > 0 ? ` + ${traitCount} thói quen` : ""
      })`,
    };
  }, [
    activeTargets.length,
    matchedTargets,
    mode,
    selectiveRules,
    selectiveOpMode,
    selectedPreset,
    enabledPresetRules,
    cloneSourceEntity,
    activeClonePlan,
    cloneSections.traits,
    onApplyTraits,
    selectedTemplate,
    templateSyncRca,
    templateApplyTraits,
  ]);

  if (!open) return null;

  const handleResetFilters = () => {
    setFilterMaxAge("");
    setFilterMinPa("");
    setFilterPosition("");
    setFilterNewgenOnly(false);
  };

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

  const handleSelectiveAttrInputChange = (key: string, raw: string) => {
    setSelectiveAttrInputs((prev) => {
      const cleaned = raw.trim();
      if (!cleaned || (selectiveOpMode === "set" && cleaned === "0")) {
        const copy = { ...prev };
        delete copy[key];
        return copy;
      }
      return { ...prev, [key]: raw };
    });
  };

  const handleSelectiveFitnessInputChange = (key: string, raw: string) => {
    setSelectiveFitnessInputs((prev) => {
      if (raw.trim() === "") {
        const copy = { ...prev };
        delete copy[key];
        return copy;
      }
      return { ...prev, [key]: raw };
    });
  };

  const handleClearSelective = () => {
    setSelectiveAttrInputs({});
    setSelectiveFitnessInputs({});
    setSelectiveCaInput("");
    setSelectivePaInput("");
    setFeedback(null);
  };

  const handleTogglePresetRule = (fieldKey: string) => {
    setPresetRules((prev) =>
      prev.map((r) =>
        r.fieldKey === fieldKey ? { ...r, enabled: !r.enabled } : r
      )
    );
  };

  const handleToggleAllPresetRules = (enabled: boolean) => {
    setPresetRules((prev) => prev.map((r) => ({ ...r, enabled })));
  };

  const handleUpdatePresetRule = (
    fieldKey: string,
    patch: Partial<
      Pick<
        EditablePresetRule,
        "op" | "amount" | "amountDraft" | "minClamp" | "maxClamp"
      >
    >
  ) => {
    setPresetRules((prev) =>
      prev.map((r) => (r.fieldKey === fieldKey ? { ...r, ...patch } : r))
    );
  };

  const handleReadRamForPreview = async (
    rulesToRead: readonly MassEditNumericRule[]
  ) => {
    if (ramReading || matchedTargets.length === 0 || rulesToRead.length === 0) {
      return;
    }
    const readReqs = buildMassEditRamReadRequests(
      matchedTargets,
      rulesToRead,
      ramReadValues,
      { forceAll: true }
    );
    if (readReqs.length === 0) return;

    setRamReading(true);
    setRamReadError(null);
    try {
      const res = await bridgeApi.ramDirectBatch(readReqs);
      if (!res.ok && (!Array.isArray(res.results) || res.results.length === 0)) {
        setRamReadError(
          res.error || "Không thể đọc giá trị hiện tại từ game FM27."
        );
        return;
      }
      const merged = parseMassEditRamReadResults(res.results, ramReadValues);
      setRamReadValues(merged);
      const okReads = (res.results ?? []).filter((r) => r.ok && r.value).length;
      if (okReads === 0) {
        setRamReadError(
          res.error ||
            "Game chưa trả về dữ liệu cho các trường đã chọn (hãy kiểm tra kết nối game)."
        );
      }
    } catch (err) {
      setRamReadError(
        err instanceof Error && err.message
          ? err.message
          : "Lỗi khi đọc dữ liệu xem trước từ game FM27."
      );
    } finally {
      setRamReading(false);
    }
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
    if (applying || !pendingSummary.canApply || matchedTargets.length === 0) {
      return;
    }

    setApplying(true);
    setFeedback(null);
    setRamReadError(null);

    let ramEdits: RamDirectBatchEdit[] = [];
    let traitPayloads: Array<{ name: string; value: string }> = [];
    let summaryLabel = "";
    let effectiveRamValues = ramReadValues;

    try {
      if (mode === "selective" || mode === "preset") {
        const activeRules =
          mode === "selective" ? selectiveRules : enabledPresetRules;

        // If any relative (+/- / %) rule lacks live current values, read from RAM first!
        const missingReads = buildMassEditRamReadRequests(
          matchedTargets,
          activeRules,
          effectiveRamValues,
          { onlyRelative: true }
        );

        if (missingReads.length > 0) {
          setProgressText(
            `Đang đọc ${missingReads.length.toLocaleString("en-US")} giá trị hiện tại từ game để tính tăng/giảm...`
          );
          const readRes = await bridgeApi.ramDirectBatch(missingReads);
          if (
            !readRes.ok &&
            (!Array.isArray(readRes.results) || readRes.results.length === 0)
          ) {
            throw new Error(
              readRes.error ||
                "Không thể đọc chỉ số hiện tại từ game FM27 để áp dụng phép tính tương đối."
            );
          }
          effectiveRamValues = parseMassEditRamReadResults(
            readRes.results,
            effectiveRamValues
          );
          setRamReadValues(effectiveRamValues);
        }

        const built = buildRamEditsFromMassRules(
          matchedTargets,
          activeRules,
          effectiveRamValues
        );
        ramEdits = built.edits;

        if (ramEdits.length === 0 && built.skippedMissingCurrent > 0) {
          throw new Error(
            `Không đọc được giá trị hiện tại từ game cho ${built.skippedMissingCurrent} trường tương đối — không ghi để bảo vệ dữ liệu.`
          );
        }

        summaryLabel =
          mode === "preset" && selectedPreset
            ? `Áp Preset "${selectedPreset.name}" (${activeRules.length} trường · ${matchedTargets.length} cầu thủ)`
            : `Sửa hàng loạt [${
                selectiveOpMode === "set"
                  ? "="
                  : selectiveOpMode === "add"
                  ? "+/-"
                  : "%"
              }] (${activeRules.length} chỉ số · ${matchedTargets.length} cầu thủ)`;
      } else if (mode === "clone" && cloneSourceEntity) {
        ramEdits = buildRamEditsFromClonePlan(matchedTargets, activeClonePlan);
        if (cloneSections.traits) {
          traitPayloads = activeClonePlan.traitNames;
        }
        summaryLabel = `Sao chép từ ${cloneSourceEntity.name} (${matchedTargets.length} cầu thủ)`;
      } else if (mode === "template" && selectedTemplate) {
        ramEdits = buildRamEditsFromSelectiveAttrs(
          matchedTargets,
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
        summaryLabel = `Áp dụng mẫu "${selectedTemplate.name}" (${matchedTargets.length} cầu thủ)`;
      }

      let appliedRam = 0;
      let skippedRam = 0;
      let elapsedMs: number | undefined;
      let appliedTraits = 0;

      if (ramEdits.length > 0) {
        setProgressText(
          `Đang ghi ${ramEdits.length.toLocaleString("en-US")} trường cho ${matchedTargets.length} cầu thủ...`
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

        // Update local live snapshot cache with newly written values so subsequent Dry-Run previews stay accurate
        if (mode === "selective" || mode === "preset") {
          const nextCache: Record<string, Record<string, number>> = {};
          for (const [k, v] of Object.entries(effectiveRamValues)) {
            nextCache[k] = { ...v };
          }
          for (const edit of ramEdits) {
            const sep = "::mass_";
            const idx = edit.key.indexOf(sep);
            if (idx <= 0) continue;
            const tKey = edit.key.slice(0, idx);
            const fKey = edit.key.slice(idx + sep.length);
            const num = Number(edit.value);
            if (!tKey || !fKey || !Number.isFinite(num)) continue;
            if (!nextCache[tKey]) nextCache[tKey] = {};
            nextCache[tKey][fKey] = num;
          }
          setRamReadValues(nextCache);
        }
      }

      if (traitPayloads.length > 0 && onApplyTraits) {
        setProgressText(
          `Đang đồng bộ ${traitPayloads.length} thói quen cho ${matchedTargets.length} cầu thủ...`
        );
        const tRes = await onApplyTraits(matchedTargets, traitPayloads);
        if (typeof tRes === "number") {
          appliedTraits = tRes;
        } else if (tRes && typeof tRes === "object") {
          if (tRes.ok === false && tRes.error) {
            throw new Error(tRes.error);
          }
          appliedTraits =
            typeof tRes.applied === "number"
              ? tRes.applied
              : traitPayloads.length * matchedTargets.length;
        } else {
          appliedTraits = traitPayloads.length * matchedTargets.length;
        }
      }

      const detailParts: string[] = [];
      if (ramEdits.length > 0) {
        detailParts.push(
          `Đã ghi ${appliedRam.toLocaleString("en-US")}/${ramEdits.length.toLocaleString("en-US")} trường`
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
        title: `Hoàn tất cập nhật cho ${matchedTargets.length} cầu thủ`,
        detail: detailParts.join(" · ") || summaryLabel,
      });
    } catch (err) {
      setFeedback({
        tone: "error",
        title: "Không thể hoàn tất sửa hàng loạt",
        detail:
          err instanceof Error && err.message
            ? err.message
            : "Đã xảy ra lỗi khi gửi lệnh ghi tới game FM27.",
      });
    } finally {
      setApplying(false);
      setProgressText("");
    }
  };

  const renderDryRunPreviewPanel = (
    rows: DryRunPreviewRow[],
    rules: readonly MassEditNumericRule[],
    headingLabel: string
  ) => {
    const totalPendingReads = rows.reduce((s, r) => s + r.pendingReadCount, 0);
    const hasCaRule = rules.some((r) => r.fieldKey === "ca");
    const hasPaRule = rules.some((r) => r.fieldKey === "pa");
    const visibleRows = previewShowAll ? rows : rows.slice(0, 25);

    return (
      <div className="surface-card rounded-xl overflow-hidden">
        <div className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setPreviewExpanded((prev) => !prev)}
            className="flex items-center gap-2 text-left cursor-pointer"
          >
            {previewExpanded ? (
              <ChevronDown className="w-4 h-4 ink-secondary" />
            ) : (
              <ChevronRight className="w-4 h-4 ink-secondary" />
            )}
            <Eye className="w-3.5 h-3.5 text-accent shrink-0" />
            <span className="text-[12.5px] font-bold ink-primary">
              {headingLabel}
            </span>
            <span className="px-2 py-0.5 rounded-full text-[10.5px] font-bold tabular-nums bg-accent-soft text-accent">
              {rows.length} cầu thủ · {rules.length} trường
            </span>
            {totalPendingReads > 0 && (
              <span
                className={`px-2 py-0.5 rounded-full text-[10.5px] font-semibold tabular-nums ${
                  dark
                    ? "bg-amber-500/18 text-amber-300"
                    : "bg-amber-500/16 text-amber-800"
                }`}
              >
                {totalPendingReads} ô cần đọc từ game
              </span>
            )}
          </button>

          <button
            type="button"
            disabled={ramReading || matchedTargets.length === 0 || rules.length === 0}
            onClick={() => void handleReadRamForPreview(rules)}
            className="btn-tonal h-7 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
            title="Đọc nhanh giá trị hiện tại từ game để hiện chính xác số Trước → Sau"
          >
            {ramReading ? (
              <Loader2 className="w-3 h-3 animate-spin text-accent" />
            ) : (
              <RefreshCw className="w-3 h-3 text-accent" />
            )}
            <span>
              {ramReading ? "Đang đọc..." : "Đọc giá trị xem trước"}
            </span>
          </button>
        </div>

        {ramReadError && (
          <div
            className={`mx-3.5 mb-2.5 px-3 py-1.5 rounded-lg text-[11px] font-medium ${
              dark
                ? "bg-amber-500/16 text-amber-200"
                : "bg-amber-500/14 text-amber-900"
            }`}
          >
            {ramReadError}
          </div>
        )}

        {previewExpanded && (
          <div className="px-3.5 pb-3">
            {rows.length === 0 ? (
              <div className="surface-well rounded-lg px-3 py-4 text-center text-[12px] ink-muted">
                Không có cầu thủ khớp bộ lọc để xem trước.
              </div>
            ) : (
              <div className="surface-well rounded-xl overflow-hidden">
                <div className="max-h-56 overflow-y-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="surface-elevated text-[10.5px] font-bold uppercase tracking-wider ink-muted">
                        <th className="py-1.5 px-2.5">Cầu thủ</th>
                        <th className="py-1.5 px-2 text-center">CA</th>
                        <th className="py-1.5 px-2 text-center">PA</th>
                        <th className="py-1.5 px-2.5">
                          Thay đổi Trước → Sau (Dry-Run)
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {visibleRows.map((row) => {
                        const caChange = row.changes.find(
                          (c) => c.fieldKey === "ca"
                        );
                        const paChange = row.changes.find(
                          (c) => c.fieldKey === "pa"
                        );
                        const otherChanges = row.changes.filter(
                          (c) => c.fieldKey !== "ca" && c.fieldKey !== "pa"
                        );
                        const shownOthers = otherChanges.slice(0, 5);
                        const extraOthers = Math.max(
                          0,
                          otherChanges.length - shownOthers.length
                        );

                        return (
                          <tr
                            key={`${row.refKey}_${row.uid}`}
                            className="row-interactive text-[11.5px]"
                          >
                            <td className="py-1.5 px-2.5 align-middle">
                              <div className="font-semibold ink-primary truncate max-w-[165px]">
                                {row.name}
                              </div>
                              <div className="text-[10px] ink-muted flex items-center gap-1.5">
                                {row.position && (
                                  <span className="font-bold text-accent">
                                    {row.position}
                                  </span>
                                )}
                                {typeof row.age === "number" && (
                                  <span className="tabular-nums">
                                    {row.age}t
                                  </span>
                                )}
                              </div>
                            </td>

                            <td className="py-1.5 px-2 text-center align-middle tabular-nums whitespace-nowrap">
                              {hasCaRule && caChange ? (
                                <span className="inline-flex items-center gap-1 font-bold">
                                  <span className="ink-muted">
                                    {caChange.before ?? "?"}
                                  </span>
                                  <ArrowRight className="w-2.5 h-2.5 ink-muted" />
                                  <span
                                    className={
                                      caChange.delta !== null &&
                                      caChange.delta < 0
                                        ? "text-rose-400"
                                        : "text-emerald-400"
                                    }
                                  >
                                    {caChange.after ??
                                      formatMassRuleOperation(caChange)}
                                  </span>
                                  {caChange.delta !== null &&
                                    caChange.delta !== 0 && (
                                      <span
                                        className={`text-[10px] ${
                                          caChange.delta > 0
                                            ? "text-emerald-400"
                                            : "text-rose-400"
                                        }`}
                                      >
                                        ({formatSignedDelta(caChange.delta)})
                                      </span>
                                    )}
                                </span>
                              ) : (
                                <span className="ink-muted">
                                  {row.caBefore ?? "—"}
                                </span>
                              )}
                            </td>

                            <td className="py-1.5 px-2 text-center align-middle tabular-nums whitespace-nowrap">
                              {hasPaRule && paChange ? (
                                <span className="inline-flex items-center gap-1 font-bold">
                                  <span className="ink-muted">
                                    {paChange.before ?? "?"}
                                  </span>
                                  <ArrowRight className="w-2.5 h-2.5 ink-muted" />
                                  <span
                                    className={
                                      paChange.delta !== null &&
                                      paChange.delta < 0
                                        ? "text-rose-400"
                                        : "text-accent"
                                    }
                                  >
                                    {paChange.after ??
                                      formatMassRuleOperation(paChange)}
                                  </span>
                                  {paChange.delta !== null &&
                                    paChange.delta !== 0 && (
                                      <span
                                        className={`text-[10px] ${
                                          paChange.delta > 0
                                            ? "text-emerald-400"
                                            : "text-rose-400"
                                        }`}
                                      >
                                        ({formatSignedDelta(paChange.delta)})
                                      </span>
                                    )}
                                </span>
                              ) : (
                                <span className="ink-muted">
                                  {row.paBefore ?? "—"}
                                </span>
                              )}
                            </td>

                            <td className="py-1.5 px-2.5 align-middle">
                              {otherChanges.length === 0 ? (
                                <span className="text-[10.5px] ink-muted">
                                  {hasCaRule || hasPaRule
                                    ? "Chỉ cập nhật CA/PA"
                                    : "—"}
                                </span>
                              ) : (
                                <div className="flex flex-wrap items-center gap-1">
                                  {shownOthers.map((ch) => (
                                    <span
                                      key={ch.fieldKey}
                                      className={`px-1.5 py-0.5 rounded-md text-[10px] font-semibold tabular-nums inline-flex items-center gap-1 ${
                                        ch.needsRamRead
                                          ? dark
                                            ? "bg-amber-500/16 text-amber-200"
                                            : "bg-amber-500/14 text-amber-900"
                                          : ch.delta !== null && ch.delta < 0
                                          ? dark
                                            ? "bg-rose-500/18 text-rose-200"
                                            : "bg-rose-500/14 text-rose-800"
                                          : dark
                                          ? "bg-emerald-500/16 text-emerald-200"
                                          : "bg-emerald-500/14 text-emerald-800"
                                      }`}
                                      title={
                                        ch.clamped
                                          ? `${ch.label}: đã giới hạn trong [${ch.minClamp}..${ch.maxClamp}]`
                                          : `${ch.label}: ${formatMassRuleOperation(
                                              ch
                                            )} [${ch.minClamp}..${ch.maxClamp}]`
                                      }
                                    >
                                      <span className="opacity-85">
                                        {ch.label}:
                                      </span>
                                      {ch.needsRamRead ? (
                                        <span>
                                          ? ({formatMassRuleOperation(ch)})
                                        </span>
                                      ) : ch.before !== null ? (
                                        <span>
                                          {ch.before}→{ch.after}
                                          {ch.delta !== null && ch.delta !== 0
                                            ? ` (${formatSignedDelta(ch.delta)})`
                                            : ""}
                                        </span>
                                      ) : (
                                        <span>→ {ch.after}</span>
                                      )}
                                      {ch.clamped && (
                                        <span className="text-[9px] uppercase font-bold opacity-80">
                                          [Clamp]
                                        </span>
                                      )}
                                    </span>
                                  ))}
                                  {extraOthers > 0 && (
                                    <span className="px-1.5 py-0.5 rounded-md text-[10px] font-semibold surface-elevated ink-muted tabular-nums">
                                      +{extraOthers} mục
                                    </span>
                                  )}
                                </div>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {rows.length > 25 && (
                  <div className="px-3 py-1.5 surface-elevated flex items-center justify-between text-[11px] ink-muted">
                    <span>
                      Đang hiển thị {visibleRows.length}/{rows.length} cầu thủ
                    </span>
                    <button
                      type="button"
                      onClick={() => setPreviewShowAll((prev) => !prev)}
                      className="text-accent font-semibold cursor-pointer hover:underline"
                    >
                      {previewShowAll ? "Thu gọn" : `Xem toàn bộ ${rows.length}`}
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  const renderSelectiveColumn = (
    title: string,
    specs: readonly TemplateAttrSpec[]
  ) => {
    const colSelected = specs.reduce(
      (sum, s) =>
        sum + (parseNumericDraft(selectiveAttrInputs[s.key], false) !== null ? 1 : 0),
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
            const rawVal = selectiveAttrInputs[spec.key] ?? "";
            const parsedVal = parseNumericDraft(rawVal, false);
            const isSet = parsedVal !== null;
            const isNegative = parsedVal !== null && parsedVal < 0;
            return (
              <div
                key={spec.key}
                className={`flex items-center justify-between gap-2 px-2 py-1 rounded-lg transition ${
                  isSet
                    ? isNegative
                      ? dark
                        ? "bg-rose-500/14"
                        : "bg-rose-500/12"
                      : dark
                      ? "bg-emerald-500/14"
                      : "bg-emerald-500/12"
                    : "row-interactive"
                }`}
              >
                <span
                  className={`text-[12.5px] truncate ${
                    isSet
                      ? isNegative
                        ? dark
                          ? "text-rose-200 font-semibold"
                          : "text-rose-900 font-semibold"
                        : dark
                        ? "text-emerald-200 font-semibold"
                        : "text-emerald-900 font-semibold"
                      : "ink-secondary"
                  }`}
                  title={`${spec.labelVi} (${spec.labelEn}) · Trống/0 = giữ nguyên · Giới hạn [${attrMinClamp}..${attrMaxClamp}]`}
                >
                  {spec.labelVi}
                </span>

                <div className="flex items-center gap-1 shrink-0">
                  {rawVal !== "" && (
                    <button
                      type="button"
                      onClick={() => handleSelectiveAttrInputChange(spec.key, "")}
                      className="btn-ghost w-5 h-5 rounded-md inline-flex items-center justify-center cursor-pointer"
                      title="Xóa (giữ nguyên)"
                      aria-label={`Bỏ chọn ${spec.labelVi}`}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                  <div className="relative flex items-center">
                    <input
                      type="number"
                      min={
                        selectiveOpMode === "set"
                          ? 0
                          : selectiveOpMode === "percent"
                          ? -100
                          : -20
                      }
                      max={
                        selectiveOpMode === "set"
                          ? 20
                          : selectiveOpMode === "percent"
                          ? 500
                          : 20
                      }
                      step={1}
                      placeholder={selectiveOpMode === "percent" ? "0%" : "0"}
                      value={rawVal}
                      aria-label={spec.labelVi}
                      onFocus={(e) => e.currentTarget.select()}
                      onChange={(e) =>
                        handleSelectiveAttrInputChange(spec.key, e.target.value)
                      }
                      className={`w-14 h-7 rounded-lg text-center text-[12px] font-bold tabular-nums outline-none transition ${
                        isSet
                          ? isNegative
                            ? dark
                              ? "bg-rose-500/26 text-rose-200"
                              : "bg-rose-500/22 text-rose-800"
                            : dark
                            ? "bg-emerald-500/26 text-emerald-200"
                            : "bg-emerald-500/22 text-emerald-800"
                          : "surface-well ink-muted"
                      }`}
                    />
                  </div>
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
                        <span>
                          {isFilterActive
                            ? `Khớp ${matchedTargets.length}/${activeTargets.length} cầu thủ`
                            : `Đang chọn ${activeTargets.length} cầu thủ`}
                        </span>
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
                      Ghi trực tiếp vào game · Chỉ ghi đè các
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
                      const isMatched = matchedTargetKeySet.has(
                        `${t.refKey}_${t.uid}`
                      );
                      return (
                        <div
                          key={`${t.refKey}_${t.uid}`}
                          className={`surface-elevated rounded-full pl-2.5 pr-1.5 py-1 inline-flex items-center gap-1.5 text-[11.5px] transition ${
                            isMatched ? "" : "opacity-45"
                          }`}
                          title={
                            isMatched
                              ? t.name
                              : `${t.name} (đã bị lọc ra bởi bộ lọc mục tiêu)`
                          }
                        >
                          <span className="font-semibold ink-primary max-w-[160px] truncate">
                            {t.name}
                          </span>
                          {t.position && (
                            <span className="text-[10.5px] font-bold text-accent">
                              {t.position}
                            </span>
                          )}
                          {typeof t.age === "number" && (
                            <span className="text-[10px] tabular-nums ink-muted">
                              {t.age}t
                            </span>
                          )}
                          {typeof t.ca === "number" && t.ca > 0 && (
                            <span className="text-[10.5px] tabular-nums ink-muted">
                              {t.ca}/{t.pa ?? "?"}
                            </span>
                          )}
                          {t.isNewgen && (
                            <span
                              className={`px-1.5 py-0.5 rounded-full text-[9px] font-bold ${
                                dark
                                  ? "bg-violet-500/20 text-violet-300"
                                  : "bg-violet-500/15 text-violet-700"
                              }`}
                            >
                              NG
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

              {/* Mass Edit 2.0 — Target Quick-Filter Bar */}
              <div className="surface-card rounded-xl px-3 py-2 flex flex-col gap-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider ink-secondary">
                      <Filter className="w-3.5 h-3.5 text-accent shrink-0" />
                      Lọc mục tiêu
                    </span>

                    <div className="flex items-center gap-1">
                      <span className="text-[11px] ink-muted">Tuổi ≤</span>
                      <input
                        type="number"
                        min={14}
                        max={55}
                        placeholder="Tất cả"
                        value={filterMaxAge}
                        aria-label="Tuổi tối đa"
                        onChange={(e) => setFilterMaxAge(e.target.value)}
                        className="w-16 h-6.5 px-2 rounded-lg surface-well text-center text-[11.5px] font-semibold tabular-nums ink-primary placeholder:ink-muted outline-none"
                      />
                    </div>

                    <div className="flex items-center gap-1">
                      <span className="text-[11px] ink-muted">PA ≥</span>
                      <input
                        type="number"
                        min={1}
                        max={200}
                        placeholder="0"
                        value={filterMinPa}
                        aria-label="PA tối thiểu"
                        onChange={(e) => setFilterMinPa(e.target.value)}
                        className="w-15 h-6.5 px-2 rounded-lg surface-well text-center text-[11.5px] font-semibold tabular-nums ink-primary placeholder:ink-muted outline-none"
                      />
                    </div>

                    <div className="flex items-center gap-1">
                      <span className="text-[11px] ink-muted">Vị trí</span>
                      <input
                        type="text"
                        placeholder="VD: ST, MC, GK"
                        value={filterPosition}
                        aria-label="Lọc theo vị trí"
                        onChange={(e) => setFilterPosition(e.target.value)}
                        className="w-28 h-6.5 px-2 rounded-lg surface-well text-[11.5px] font-semibold ink-primary placeholder:ink-muted outline-none"
                      />
                    </div>

                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={filterNewgenOnly}
                      onClick={() => setFilterNewgenOnly((prev) => !prev)}
                      className={`h-6.5 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1.5 transition cursor-pointer ${
                        filterNewgenOnly
                          ? dark
                            ? "bg-violet-500/24 text-violet-200"
                            : "bg-violet-500/18 text-violet-800"
                          : "surface-well ink-secondary hover:ink-primary"
                      }`}
                      title="Chỉ giữ lại cầu thủ Newgen / Regen"
                    >
                      <span
                        className={`w-3.5 h-3.5 rounded inline-flex items-center justify-center ${
                          filterNewgenOnly
                            ? "bg-violet-500 text-white"
                            : "surface-elevated"
                        }`}
                      >
                        {filterNewgenOnly && <Check className="w-2.5 h-2.5" />}
                      </span>
                      <span>Chỉ Newgen</span>
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold tabular-nums ${
                        matchedTargets.length === 0 && activeTargets.length > 0
                          ? dark
                            ? "bg-rose-500/20 text-rose-300"
                            : "bg-rose-500/15 text-rose-700"
                          : isFilterActive
                          ? dark
                            ? "bg-emerald-500/20 text-emerald-300"
                            : "bg-emerald-500/15 text-emerald-700"
                          : "surface-elevated ink-secondary"
                      }`}
                    >
                      Khớp {matchedTargets.length}/{activeTargets.length}
                    </span>
                    {isFilterActive && (
                      <button
                        type="button"
                        onClick={handleResetFilters}
                        className="btn-ghost h-6 px-2 rounded-lg text-[10.5px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                        title="Xóa toàn bộ bộ lọc mục tiêu"
                      >
                        <RotateCcw className="w-3 h-3" />
                        Đặt lại
                      </button>
                    )}
                  </div>
                </div>

                {((filterMaxAge.trim() !== "" && !hasAnyAgeMeta) ||
                  (filterNewgenOnly && !hasAnyNewgenMeta)) &&
                  activeTargets.length > 0 && (
                    <div className="text-[10.5px] text-amber-400 font-medium">
                      Lưu ý: Danh sách mục tiêu hiện tại không mang sẵn metadata{" "}
                      {filterMaxAge.trim() !== "" && !hasAnyAgeMeta
                        ? "Tuổi"
                        : ""}
                      {filterMaxAge.trim() !== "" &&
                      !hasAnyAgeMeta &&
                      filterNewgenOnly &&
                      !hasAnyNewgenMeta
                        ? " / "
                        : ""}
                      {filterNewgenOnly && !hasAnyNewgenMeta ? "Newgen" : ""} —
                      hãy tắt bộ lọc đó hoặc lọc theo PA / Vị trí.
                    </div>
                  )}
              </div>

              {/* 4 Operation Segmented Tabs */}
              <div className="surface-well p-1 rounded-xl grid grid-cols-2 sm:grid-cols-4 gap-1">
                <button
                  type="button"
                  onClick={() => {
                    setMode("selective");
                    setFeedback(null);
                  }}
                  className={`h-9 px-2.5 rounded-lg text-[12px] font-semibold inline-flex items-center justify-center gap-1.5 transition cursor-pointer ${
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
                    setMode("preset");
                    setFeedback(null);
                  }}
                  className={`h-9 px-2.5 rounded-lg text-[12px] font-semibold inline-flex items-center justify-center gap-1.5 transition cursor-pointer ${
                    mode === "preset"
                      ? "surface-card ink-primary"
                      : "ink-secondary hover:ink-primary"
                  }`}
                >
                  <Bookmark className="w-3.5 h-3.5 text-accent shrink-0" />
                  <span className="truncate">Áp Preset hàng loạt</span>
                  <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold tabular-nums surface-elevated ink-muted">
                    {availablePlayerPresets.length}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setMode("clone");
                    setFeedback(null);
                  }}
                  className={`h-9 px-2.5 rounded-lg text-[12px] font-semibold inline-flex items-center justify-center gap-1.5 transition cursor-pointer ${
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
                  className={`h-9 px-2.5 rounded-lg text-[12px] font-semibold inline-flex items-center justify-center gap-1.5 transition cursor-pointer ${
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
                    {progressText || "Đang áp dụng thay đổi vào game..."}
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

              {/* ==================== MODE 1: SET / RELATIVE ATTRIBUTES ==================== */}
              {mode === "selective" && (
                <div className="flex flex-col gap-3">
                  {/* Toolbar: Relative Op Mode (= / +/- / %) + CA/PA + Min/Max Clamps + GK switch + Clear */}
                  <div className="surface-card rounded-xl px-3.5 py-2.5 flex flex-col gap-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2.5">
                      <div className="flex flex-wrap items-center gap-2.5">
                        {/* Operation Mode Switcher (= / +/- / %) */}
                        <div className="surface-well p-0.5 rounded-lg inline-flex items-center gap-0.5">
                          {(
                            [
                              { id: "set" as const, label: "= Đặt bằng", title: "Gán trực tiếp giá trị mục tiêu" },
                              { id: "add" as const, label: "+/- Tăng/Giảm", title: "Cộng hoặc trừ từ chỉ số hiện tại (VD: +3 hoặc -2)" },
                              { id: "percent" as const, label: "% Phần trăm", title: "Tăng hoặc giảm theo % (VD: +15 hoặc -10)" },
                            ] as const
                          ).map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              title={opt.title}
                              onClick={() => setSelectiveOpMode(opt.id)}
                              className={`h-7 px-2.5 rounded-md text-[11px] font-bold transition cursor-pointer ${
                                selectiveOpMode === opt.id
                                  ? "bg-accent text-white"
                                  : "ink-secondary hover:ink-primary"
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>

                        <span
                          className={`px-2.5 py-1 rounded-full text-[11px] font-bold tabular-nums ${
                            selectiveTotalFields > 0
                              ? dark
                                ? "bg-emerald-500/20 text-emerald-300"
                                : "bg-emerald-500/16 text-emerald-700"
                              : "surface-elevated ink-muted"
                          }`}
                        >
                          {selectiveSelectedAttrCount} chỉ số
                          {selectiveSelectedFitnessCount > 0
                            ? ` · ${selectiveSelectedFitnessCount} thể lực`
                            : ""}
                        </span>

                        {/* CA / PA Numeric Inputs */}
                        <div className="flex items-center gap-1.5">
                          <span className="text-[11.5px] font-semibold ink-secondary">
                            CA
                          </span>
                          <input
                            type="number"
                            min={
                              selectiveOpMode === "set"
                                ? 0
                                : selectiveOpMode === "percent"
                                ? -100
                                : -200
                            }
                            max={selectiveOpMode === "percent" ? 500 : 200}
                            placeholder={
                              selectiveOpMode === "percent" ? "0%" : "0"
                            }
                            value={selectiveCaInput}
                            aria-label="Chỉnh CA (trống/0 = giữ nguyên)"
                            title={`Trống/0 = giữ nguyên CA · Giới hạn [${abilityMinClamp}..${abilityMaxClamp}]`}
                            onFocus={(e) => e.currentTarget.select()}
                            onChange={(e) => setSelectiveCaInput(e.target.value)}
                            className={`w-16 h-7 rounded-lg text-center text-[12px] font-bold tabular-nums outline-none transition ${
                              parseNumericDraft(selectiveCaInput, false) !== null
                                ? (parseNumericDraft(selectiveCaInput, false) ??
                                    0) < 0
                                  ? dark
                                    ? "bg-rose-500/24 text-rose-200"
                                    : "bg-rose-500/20 text-rose-800"
                                  : dark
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
                            min={
                              selectiveOpMode === "set"
                                ? 0
                                : selectiveOpMode === "percent"
                                ? -100
                                : -200
                            }
                            max={selectiveOpMode === "percent" ? 500 : 200}
                            placeholder={
                              selectiveOpMode === "percent" ? "0%" : "0"
                            }
                            value={selectivePaInput}
                            aria-label="Chỉnh PA (trống/0 = giữ nguyên)"
                            title={`Trống/0 = giữ nguyên PA · Giới hạn [${abilityMinClamp}..${abilityMaxClamp}]`}
                            onFocus={(e) => e.currentTarget.select()}
                            onChange={(e) => setSelectivePaInput(e.target.value)}
                            className={`w-16 h-7 rounded-lg text-center text-[12px] font-bold tabular-nums outline-none transition ${
                              parseNumericDraft(selectivePaInput, false) !== null
                                ? (parseNumericDraft(selectivePaInput, false) ??
                                    0) < 0
                                  ? dark
                                    ? "bg-rose-500/24 text-rose-200"
                                    : "bg-rose-500/20 text-rose-800"
                                  : dark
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

                    {/* Min/Max Clamp Controls Strip */}
                    <div className="surface-well rounded-lg px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <div className="flex flex-wrap items-center gap-3">
                        <span className="font-bold ink-secondary uppercase tracking-wider text-[10.5px]">
                          Giới hạn Clamp:
                        </span>

                        <div className="flex items-center gap-1.5">
                          <span className="ink-muted font-medium">CA/PA</span>
                          <input
                            type="number"
                            min={1}
                            max={200}
                            value={abilityMinClamp}
                            aria-label="CA/PA Min Clamp"
                            onChange={(e) =>
                              setAbilityMinClamp(
                                sanitizeClampBound(e.target.value, 1, 1, 200)
                              )
                            }
                            className="w-13 h-6 rounded-md surface-card text-center font-bold tabular-nums ink-primary outline-none"
                          />
                          <span className="ink-muted">–</span>
                          <input
                            type="number"
                            min={1}
                            max={200}
                            value={abilityMaxClamp}
                            aria-label="CA/PA Max Clamp"
                            onChange={(e) =>
                              setAbilityMaxClamp(
                                sanitizeClampBound(e.target.value, 200, 1, 200)
                              )
                            }
                            className="w-13 h-6 rounded-md surface-card text-center font-bold tabular-nums ink-primary outline-none"
                          />
                        </div>

                        <div className="flex items-center gap-1.5">
                          <span className="ink-muted font-medium">Chỉ số</span>
                          <input
                            type="number"
                            min={1}
                            max={20}
                            value={attrMinClamp}
                            aria-label="Attribute Min Clamp"
                            onChange={(e) =>
                              setAttrMinClamp(
                                sanitizeClampBound(e.target.value, 1, 1, 20)
                              )
                            }
                            className="w-11 h-6 rounded-md surface-card text-center font-bold tabular-nums ink-primary outline-none"
                          />
                          <span className="ink-muted">–</span>
                          <input
                            type="number"
                            min={1}
                            max={20}
                            value={attrMaxClamp}
                            aria-label="Attribute Max Clamp"
                            onChange={(e) =>
                              setAttrMaxClamp(
                                sanitizeClampBound(e.target.value, 20, 1, 20)
                              )
                            }
                            className="w-11 h-6 rounded-md surface-card text-center font-bold tabular-nums ink-primary outline-none"
                          />
                        </div>
                      </div>

                      <span className="ink-muted text-[10.5px]">
                        {selectiveOpMode === "set"
                          ? "Chế độ gán thẳng · Trống/0 = giữ nguyên"
                          : selectiveOpMode === "add"
                          ? "Tự động đọc giá trị hiện tại trước khi cộng/trừ · Nhập số âm để giảm"
                          : "Tự động đọc giá trị hiện tại trước khi nhân % · VD: +10 hoặc -15"}
                      </span>
                    </div>
                  </div>

                  {/* Live Dry-Run Preview for Selective Rules */}
                  {selectiveRules.length > 0 &&
                    renderDryRunPreviewPanel(
                      selectivePreviewRows,
                      selectiveRules,
                      "Xem trước thay đổi (Dry-Run Trước → Sau)"
                    )}

                  {/* Collapsible Fitness / Condition Section */}
                  <div className="surface-card rounded-xl overflow-hidden">
                    <button
                      type="button"
                      onClick={() => setSelectiveFitnessOpen((prev) => !prev)}
                      className="w-full px-4 py-2.5 flex items-center justify-between gap-2 row-interactive cursor-pointer text-left"
                    >
                      <div className="flex items-center gap-2">
                        {selectiveFitnessOpen ? (
                          <ChevronDown className="w-4 h-4 ink-secondary" />
                        ) : (
                          <ChevronRight className="w-4 h-4 ink-secondary" />
                        )}
                        <Activity className="w-3.5 h-3.5 text-accent shrink-0" />
                        <span className="text-[12.5px] font-bold ink-primary">
                          Thể lực & Trạng thái (Condition / Sharpness / Fatigue / Morale)
                        </span>
                      </div>
                      <span className="text-[11px] font-semibold tabular-nums text-accent">
                        {selectiveSelectedFitnessCount}/
                        {MASS_EDIT_FITNESS_SPECS.length} chọn
                      </span>
                    </button>

                    {selectiveFitnessOpen && (
                      <div className="px-3.5 pb-3.5 pt-1 flex flex-col gap-2.5">
                        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2">
                          {MASS_EDIT_FITNESS_SPECS.map((spec) => {
                            const raw =
                              selectiveFitnessInputs[spec.fieldKey] ?? "";
                            const allowZero =
                              selectiveOpMode === "set" &&
                              spec.fieldKey === "fatigue";
                            const parsed = parseNumericDraft(raw, allowZero);
                            const isSet = parsed !== null;
                            const isNeg = parsed !== null && parsed < 0;
                            const rangeHint =
                              spec.fieldKey === "condition" ||
                              spec.fieldKey === "sharpness"
                                ? `${fitnessMinClamp}..${fitnessMaxClamp}`
                                : `${spec.minClamp}..${spec.maxClamp}`;
                            return (
                              <div
                                key={spec.fieldKey}
                                className={`rounded-xl px-3 py-2 flex flex-col gap-1.5 transition ${
                                  isSet
                                    ? isNeg
                                      ? dark
                                        ? "bg-rose-500/14"
                                        : "bg-rose-500/12"
                                      : dark
                                      ? "bg-emerald-500/16"
                                      : "bg-emerald-500/14"
                                    : "surface-elevated"
                                }`}
                              >
                                <div className="flex items-center justify-between gap-1">
                                  <span
                                    className="text-[11.5px] font-semibold ink-primary truncate"
                                    title={`${spec.label} (${spec.englishAlias})`}
                                  >
                                    {spec.label}
                                  </span>
                                  <span className="text-[9.5px] ink-muted tabular-nums">
                                    {rangeHint}
                                  </span>
                                </div>
                                <div className="flex items-center gap-1">
                                  <input
                                    type="number"
                                    placeholder={
                                      selectiveOpMode === "percent"
                                        ? "0%"
                                        : spec.fieldKey === "condition" ||
                                          spec.fieldKey === "sharpness"
                                        ? "VD: 10000"
                                        : spec.fieldKey === "fatigue"
                                        ? "VD: -500"
                                        : "VD: 20"
                                    }
                                    value={raw}
                                    aria-label={spec.label}
                                    onChange={(e) =>
                                      handleSelectiveFitnessInputChange(
                                        spec.fieldKey,
                                        e.target.value
                                      )
                                    }
                                    className="w-full h-7 px-2 rounded-lg surface-well text-center text-[12px] font-bold tabular-nums ink-primary placeholder:ink-muted outline-none"
                                  />
                                  {raw !== "" && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleSelectiveFitnessInputChange(
                                          spec.fieldKey,
                                          ""
                                        )
                                      }
                                      className="btn-ghost w-6 h-6 rounded-md inline-flex items-center justify-center shrink-0 cursor-pointer"
                                      aria-label={`Xóa ${spec.label}`}
                                    >
                                      <X className="w-3 h-3" />
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] ink-muted px-1">
                          <div className="flex items-center gap-1.5">
                            <span>Clamp Condition/Sharpness:</span>
                            <input
                              type="number"
                              min={0}
                              max={10000}
                              value={fitnessMinClamp}
                              aria-label="Fitness Min Clamp"
                              onChange={(e) =>
                                setFitnessMinClamp(
                                  sanitizeClampBound(
                                    e.target.value,
                                    0,
                                    0,
                                    10000
                                  )
                                )
                              }
                              className="w-16 h-6 rounded-md surface-well text-center font-bold tabular-nums ink-primary outline-none"
                            />
                            <span>–</span>
                            <input
                              type="number"
                              min={0}
                              max={10000}
                              value={fitnessMaxClamp}
                              aria-label="Fitness Max Clamp"
                              onChange={(e) =>
                                setFitnessMaxClamp(
                                  sanitizeClampBound(
                                    e.target.value,
                                    10000,
                                    0,
                                    10000
                                  )
                                )
                              }
                              className="w-16 h-6 rounded-md surface-well text-center font-bold tabular-nums ink-primary outline-none"
                            />
                          </div>
                          <span>
                            Gợi ý: 10000 = 100% Condition/Sharpness · Fatigue -500 = Sung mãn
                          </span>
                        </div>
                      </div>
                    )}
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
                          Trống/0 = giữ nguyên
                        </span>
                      </div>
                      <span className="text-[11px] font-semibold tabular-nums text-accent">
                        {
                          TEMPLATE_ATTR_GROUPS.hidden.filter(
                            (h) =>
                              parseNumericDraft(
                                selectiveAttrInputs[h.key],
                                false
                              ) !== null
                          ).length
                        }
                        /{TEMPLATE_ATTR_GROUPS.hidden.length} chọn
                      </span>
                    </button>

                    {selectiveHiddenOpen && (
                      <div className="px-3.5 pb-3.5 pt-1 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                        {TEMPLATE_ATTR_GROUPS.hidden.map((spec) => {
                          const rawVal = selectiveAttrInputs[spec.key] ?? "";
                          const parsed = parseNumericDraft(rawVal, false);
                          const isSet = parsed !== null;
                          const isNeg = parsed !== null && parsed < 0;
                          return (
                            <div
                              key={spec.key}
                              className={`rounded-xl px-3 py-2 flex items-center justify-between gap-2 transition ${
                                isSet
                                  ? isNeg
                                    ? dark
                                      ? "bg-rose-500/16"
                                      : "bg-rose-500/14"
                                    : dark
                                    ? "bg-emerald-500/16"
                                    : "bg-emerald-500/14"
                                  : "surface-elevated"
                              }`}
                            >
                              <span
                                className={`text-[12px] truncate ${
                                  isSet
                                    ? isNeg
                                      ? dark
                                        ? "text-rose-200 font-semibold"
                                        : "text-rose-900 font-semibold"
                                      : dark
                                      ? "text-emerald-200 font-semibold"
                                      : "text-emerald-900 font-semibold"
                                    : "ink-secondary"
                                }`}
                              >
                                {spec.labelVi}
                              </span>
                              <input
                                type="number"
                                min={
                                  selectiveOpMode === "set"
                                    ? 0
                                    : selectiveOpMode === "percent"
                                    ? -100
                                    : -20
                                }
                                max={
                                  selectiveOpMode === "set"
                                    ? 20
                                    : selectiveOpMode === "percent"
                                    ? 500
                                    : 20
                                }
                                step={1}
                                placeholder={
                                  selectiveOpMode === "percent" ? "0%" : "0"
                                }
                                value={rawVal}
                                aria-label={spec.labelVi}
                                onFocus={(e) => e.currentTarget.select()}
                                onChange={(e) =>
                                  handleSelectiveAttrInputChange(
                                    spec.key,
                                    e.target.value
                                  )
                                }
                                className={`w-14 h-7 rounded-lg text-center text-[12px] font-bold tabular-nums outline-none ${
                                  isSet
                                    ? isNeg
                                      ? dark
                                        ? "bg-rose-500/26 text-rose-200"
                                        : "bg-rose-500/22 text-rose-800"
                                      : dark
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

              {/* ==================== MODE 1.5: MASS PRESET APPLY ==================== */}
              {mode === "preset" && (
                <div className="flex flex-col gap-3">
                  {/* Preset Picker Bar */}
                  <div className="surface-card rounded-xl p-3 flex flex-col gap-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="surface-well rounded-xl px-3 h-8 flex items-center gap-2 flex-1 min-w-[200px]">
                        <Search className="w-3.5 h-3.5 ink-muted shrink-0" />
                        <input
                          type="text"
                          value={presetSearch}
                          onChange={(e) => setPresetSearch(e.target.value)}
                          placeholder="Tìm Preset cầu thủ (mặc định & đã lưu)..."
                          className="w-full bg-transparent text-[12px] ink-primary placeholder:ink-muted outline-none"
                        />
                        {presetSearch && (
                          <button
                            type="button"
                            onClick={() => setPresetSearch("")}
                            className="btn-ghost w-5 h-5 rounded-md inline-flex items-center justify-center cursor-pointer"
                            aria-label="Xóa từ khóa tìm Preset"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                      <span className="text-[11px] ink-muted">
                        Hỗ trợ cả giá trị cố định (19), cộng/trừ (+15, -3) &amp; phần trăm (+10%)
                      </span>
                    </div>

                    {filteredPresets.length === 0 ? (
                      <div className="surface-well rounded-lg px-3 py-4 text-center text-[12px] ink-muted">
                        Không tìm thấy Preset nào khớp từ khóa.
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                        {filteredPresets.map((preset) => {
                          const isSelected = preset.id === selectedPresetId;
                          const parsedRules = extractPresetMassRules(preset);
                          const parsedCount = parsedRules.length;
                          const hasRel = parsedRules.some(
                            (r) => r.op !== "set"
                          );
                          return (
                            <button
                              key={preset.id}
                              type="button"
                              onClick={() => {
                                setSelectedPresetId(preset.id);
                                setFeedback(null);
                              }}
                              className={`rounded-xl p-2.5 text-left flex flex-col gap-1 transition cursor-pointer ${
                                isSelected
                                  ? "bg-accent-soft"
                                  : "surface-elevated hover:opacity-95"
                              }`}
                            >
                              <div className="flex items-center justify-between gap-1.5">
                                <span
                                  className={`text-[12.5px] font-bold truncate ${
                                    isSelected ? "text-accent" : "ink-primary"
                                  }`}
                                >
                                  {preset.name}
                                </span>
                                <span
                                  className={`px-1.5 py-0.5 rounded-full text-[9.5px] font-bold shrink-0 ${
                                    preset.builtIn
                                      ? "surface-card ink-muted"
                                      : dark
                                      ? "bg-sky-500/20 text-sky-300"
                                      : "bg-sky-500/15 text-sky-700"
                                  }`}
                                >
                                  {preset.builtIn ? "Mặc định" : "Của bạn"}
                                </span>
                              </div>
                              {preset.description && (
                                <p className="text-[10.5px] ink-muted line-clamp-2">
                                  {preset.description}
                                </p>
                              )}
                              <div className="flex items-center gap-1.5 pt-0.5 text-[10px] font-semibold tabular-nums">
                                <span className="px-1.5 py-0.5 rounded-md surface-card ink-secondary">
                                  {parsedCount} trường số
                                </span>
                                {hasRel && (
                                  <span
                                    className={`px-1.5 py-0.5 rounded-md ${
                                      dark
                                        ? "bg-amber-500/18 text-amber-300"
                                        : "bg-amber-500/15 text-amber-800"
                                    }`}
                                  >
                                    Có +/-/%
                                  </span>
                                )}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Selected Preset Entries Inspector & Inline Delta/Clamp Controls */}
                  {selectedPreset && (
                    <div className="surface-card rounded-xl p-3 flex flex-col gap-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <h3 className="text-[13px] font-bold ink-primary truncate">
                              Chỉ số trong Preset: {selectedPreset.name}
                            </h3>
                            <span className="px-2 py-0.5 rounded-full text-[10.5px] font-bold tabular-nums bg-accent-soft text-accent">
                              {enabledPresetRules.length}/{presetRules.length} bật
                            </span>
                          </div>
                          <p className="text-[11px] ink-muted">
                            Tích chọn từng chỉ số, hoặc chỉnh trực tiếp phép toán (= / +/- / %) và giá trị trước khi áp.
                          </p>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleToggleAllPresetRules(true)}
                            className="btn-tonal h-7 px-2.5 rounded-lg text-[11px] font-semibold cursor-pointer"
                          >
                            Chọn tất cả
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleAllPresetRules(false)}
                            className="btn-ghost h-7 px-2.5 rounded-lg text-[11px] font-semibold cursor-pointer"
                          >
                            Bỏ chọn
                          </button>
                        </div>
                      </div>

                      {presetRules.length === 0 ? (
                        <div className="surface-well rounded-lg px-3 py-4 text-center text-[12px] ink-muted">
                          Preset này chưa có trường số nào tương thích với cầu thủ.
                        </div>
                      ) : (
                        <div className="max-h-56 overflow-y-auto grid grid-cols-1 md:grid-cols-2 gap-1.5 pr-0.5">
                          {presetRules.map((rule) => (
                            <div
                              key={rule.fieldKey}
                              className={`rounded-xl px-2.5 py-2 flex items-center justify-between gap-2 transition ${
                                rule.enabled
                                  ? dark
                                    ? "bg-emerald-500/12"
                                    : "bg-emerald-500/10"
                                  : "surface-well opacity-55"
                              }`}
                            >
                              <button
                                type="button"
                                role="checkbox"
                                aria-checked={rule.enabled}
                                onClick={() =>
                                  handleTogglePresetRule(rule.fieldKey)
                                }
                                className="flex items-center gap-2 min-w-0 text-left cursor-pointer"
                              >
                                <span
                                  className={`w-4 h-4 rounded inline-flex items-center justify-center shrink-0 ${
                                    rule.enabled
                                      ? "bg-accent text-white"
                                      : "surface-elevated"
                                  }`}
                                >
                                  {rule.enabled && (
                                    <Check className="w-2.5 h-2.5" />
                                  )}
                                </span>
                                <div className="min-w-0">
                                  <div
                                    className="text-[12px] font-semibold ink-primary truncate"
                                    title={`${rule.label}${
                                      rule.englishAlias
                                        ? ` (${rule.englishAlias})`
                                        : ""
                                    }`}
                                  >
                                    {rule.label}
                                  </div>
                                  <div className="text-[10px] ink-muted flex items-center gap-1.5">
                                    <span>{rule.group || "Chỉ số"}</span>
                                    <span className="tabular-nums">
                                      [{rule.minClamp}..{rule.maxClamp}]
                                    </span>
                                  </div>
                                </div>
                              </button>

                              <div className="flex items-center gap-1 shrink-0">
                                <AppSelect
                                  value={rule.op}
                                  aria-label={`Phép toán ${rule.label}`}
                                  onChange={(v) =>
                                    handleUpdatePresetRule(rule.fieldKey, {
                                      op: v as MassEditOpMode,
                                    })
                                  }
                                  options={[
                                    { value: "set", label: "=" },
                                    { value: "add", label: "+/-" },
                                    { value: "percent", label: "%" },
                                  ]}
                                  className="h-6.5 px-1.5 rounded-md surface-card text-[11px] font-bold ink-primary outline-none"
                                />
                                <input
                                  type="number"
                                  value={rule.amountDraft}
                                  aria-label={`Giá trị ${rule.label}`}
                                  onChange={(e) => {
                                    const raw = e.target.value;
                                    const parsed = parseNumericDraft(raw, true);
                                    handleUpdatePresetRule(rule.fieldKey, {
                                      amountDraft: raw,
                                      ...(parsed !== null
                                        ? { amount: parsed }
                                        : {}),
                                    });
                                  }}
                                  onBlur={() => {
                                    const parsed = parseNumericDraft(
                                      rule.amountDraft,
                                      true
                                    );
                                    handleUpdatePresetRule(rule.fieldKey, {
                                      amountDraft: String(
                                        parsed !== null ? parsed : rule.amount
                                      ),
                                    });
                                  }}
                                  className="w-16 h-6.5 px-1.5 rounded-md surface-card text-center text-[11.5px] font-bold tabular-nums ink-primary outline-none"
                                />
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Dry-Run Before → After Table for Matched Targets */}
                  {selectedPreset &&
                    enabledPresetRules.length > 0 &&
                    renderDryRunPreviewPanel(
                      presetPreviewRows,
                      enabledPresetRules,
                      `Bảng Xem trước (Dry-Run Trước → Sau) · "${selectedPreset.name}"`
                    )}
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
                            Chỉ số, Vị trí, CA/PA được ghi trực tiếp vào game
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
                        {matchedTargets.length} cầu thủ đang khớp.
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
                      : `Áp dụng cho ${matchedTargets.length} cầu thủ`}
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
