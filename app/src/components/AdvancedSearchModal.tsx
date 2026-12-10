import React, { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import {
  Briefcase,
  Building2,
  Check,
  Languages,
  Minus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sparkles,
  User,
  X,
} from "lucide-react";
import { bridgeApi } from "../api";
import type { RamLanguageEntry } from "../types";
import { MoneyInput } from "./MoneyInput";
import {
  CLUB_STATUS_OPTIONS,
  COMMON_FM_TRAITS,
  CONTRACT_TYPE_OPTIONS,
  countActiveAdvancedFilters,
  DEFAULT_ADVANCED_SEARCH_FILTER,
  EXPIRES_MONTHS_OPTIONS,
  GOALKEEPING_ATTR_DEFS,
  HIDDEN_ATTR_DEFS,
  MENTAL_ATTR_DEFS,
  PHYSICAL_ATTR_DEFS,
  SQUAD_STATUS_OPTIONS,
  TECHNICAL_ATTR_DEFS,
  type AdvancedAttrDef,
  type AdvancedSearchFilter,
  type AdvancedSearchTarget,
  type ContractExpiryMonthsFilter,
  type PitchPositionCode,
  type TriStateFilter,
} from "../utils/advancedSearch";
import { matchesQuery } from "../utils/text";

export interface AdvancedSearchModalProps {
  open: boolean;
  dark: boolean;
  filter: AdvancedSearchFilter;
  currencySymbol?: string;
  languagesCatalog?: RamLanguageEntry[];
  onClose: () => void;
  onApply: (next: AdvancedSearchFilter) => void;
  onClear?: () => void;
}

let cachedModalLanguages: RamLanguageEntry[] | null = null;

function normalizeLanguageCatalog(
  raw: RamLanguageEntry[] | undefined
): RamLanguageEntry[] {
  if (!Array.isArray(raw) || raw.length === 0) return [];
  const seen = new Set<string>();
  const out: RamLanguageEntry[] = [];
  for (const lang of raw) {
    const name = (lang?.name ?? "").trim();
    if (!name) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ ...lang, name });
  }
  out.sort((a, b) => a.name.localeCompare(b.name));
  return out;
}

type PlayerSubTab = "general" | "tech_hidden" | "mental_physical" | "traits";

interface MiniPitchNode {
  code: PitchPositionCode;
  label: string;
  x: number;
  y: number;
}

const MINI_PITCH_NODES: readonly MiniPitchNode[] = [
  { code: "ST", label: "Tiền đạo cắm (ST)", x: 50, y: 12 },
  { code: "AML", label: "Tiền vệ công trái (AML)", x: 18, y: 27 },
  { code: "AMC", label: "Tiền vệ công giữa (AMC)", x: 50, y: 27 },
  { code: "AMR", label: "Tiền vệ công phải (AMR)", x: 82, y: 27 },
  { code: "ML", label: "Tiền vệ trái (ML)", x: 18, y: 44 },
  { code: "MC", label: "Tiền vệ trung tâm (MC)", x: 50, y: 44 },
  { code: "MR", label: "Tiền vệ phải (MR)", x: 82, y: 44 },
  { code: "WBL", label: "Hậu vệ biên công trái (WBL)", x: 15, y: 60 },
  { code: "DM", label: "Tiền vệ phòng ngự (DM)", x: 50, y: 60 },
  { code: "WBR", label: "Hậu vệ biên công phải (WBR)", x: 85, y: 60 },
  { code: "DL", label: "Hậu vệ trái (DL)", x: 18, y: 76 },
  { code: "DC", label: "Trung vệ (DC)", x: 50, y: 76 },
  { code: "DR", label: "Hậu vệ phải (DR)", x: 82, y: 76 },
  { code: "GK", label: "Thủ môn (GK)", x: 50, y: 90 },
];

const TRAIT_CATEGORY_LABELS: Readonly<
  Record<"attacking" | "passing" | "movement" | "defending" | "misc", string>
> = {
  attacking: "Dứt điểm & Tấn công",
  passing: "Chuyền bóng & Tổ chức",
  movement: "Di chuyển & Đi bóng",
  defending: "Phòng ngự & Tranh chấp",
  misc: "Thói quen khác",
};

function cycleTriState(val: TriStateFilter): TriStateFilter {
  if (val === "any") return "only";
  if (val === "only") return "exclude";
  return "any";
}

function clampNumericText(raw: string, min: number, max: number): string {
  const digits = raw.replace(/[^\d]/g, "");
  if (!digits) return "";
  const n = parseInt(digits, 10);
  if (!Number.isFinite(n)) return "";
  if (n > max) return String(max);
  if (n < min && digits.length >= String(min).length) return String(min);
  return String(n);
}

// ---------------------------------------------------------------------------
// Inline Zero-Border Sub-Controls
// ---------------------------------------------------------------------------

interface InlineTriChipProps {
  label: string;
  value: TriStateFilter;
  dark: boolean;
  onChange: (next: TriStateFilter) => void;
}

const InlineTriChip: React.FC<InlineTriChipProps> = ({
  label,
  value,
  dark,
  onChange,
}) => {
  const stateLabel =
    value === "only" ? "Chỉ chọn" : value === "exclude" ? "Loại trừ" : "Bất kỳ";

  const toneClass =
    value === "only"
      ? "bg-accent-soft text-accent"
      : value === "exclude"
      ? dark
        ? "bg-rose-500/18 text-rose-300"
        : "bg-rose-500/15 text-rose-700"
      : "surface-elevated ink-secondary hover:text-[var(--ink-primary)]";

  return (
    <button
      type="button"
      onClick={() => onChange(cycleTriState(value))}
      title={`${label}: ${stateLabel} (bấm để đổi Bất kỳ → Chỉ chọn → Loại trừ)`}
      className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full text-[11px] font-semibold transition cursor-pointer select-none ${toneClass}`}
    >
      <span
        className={`inline-flex items-center justify-center w-3.5 h-3.5 rounded-full shrink-0 ${
          dark ? "bg-white/12" : "bg-black/10"
        }`}
      >
        {value === "only" ? (
          <Check className="w-2.5 h-2.5" />
        ) : value === "exclude" ? (
          <X className="w-2.5 h-2.5" />
        ) : (
          <Minus className="w-2.5 h-2.5 opacity-60" />
        )}
      </span>
      <span>{label}</span>
      {value !== "any" && (
        <span className="text-[9.5px] opacity-85 font-bold uppercase">
          {value === "only" ? "Chỉ" : "Loại"}
        </span>
      )}
    </button>
  );
};

interface TogglePillProps {
  label: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  tone?: "accent" | "rose" | "amber";
  dark: boolean;
}

const TogglePill: React.FC<TogglePillProps> = ({
  label,
  checked,
  onChange,
  tone = "accent",
  dark,
}) => {
  const activeClass =
    tone === "rose"
      ? dark
        ? "bg-rose-500/18 text-rose-300"
        : "bg-rose-500/15 text-rose-700"
      : tone === "amber"
      ? dark
        ? "bg-amber-500/18 text-amber-300"
        : "bg-amber-500/15 text-amber-700"
      : "bg-accent-soft text-accent";

  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      aria-pressed={checked}
      className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg text-[11.5px] font-medium transition cursor-pointer select-none ${
        checked
          ? activeClass
          : "surface-well ink-secondary hover:text-[var(--ink-primary)]"
      }`}
    >
      <span
        className={`w-3.5 h-3.5 rounded flex items-center justify-center shrink-0 transition ${
          checked
            ? "bg-accent text-[var(--accent-fg)]"
            : "surface-elevated opacity-80"
        }`}
      >
        {checked && <Check className="w-2.5 h-2.5 stroke-[3]" />}
      </span>
      <span className="truncate">{label}</span>
    </button>
  );
};

interface RangeRowProps {
  label: string;
  minValue: string;
  maxValue: string;
  onMinChange: (v: string) => void;
  onMaxChange: (v: string) => void;
  minPlaceholder?: string;
  maxPlaceholder?: string;
  minLimit?: number;
  maxLimit?: number;
}

const RangeRow: React.FC<RangeRowProps> = ({
  label,
  minValue,
  maxValue,
  onMinChange,
  onMaxChange,
  minPlaceholder = "Từ",
  maxPlaceholder = "Đến",
  minLimit = 0,
  maxLimit = 10000,
}) => (
  <div className="grid grid-cols-[1fr_68px_12px_68px] items-center gap-1.5">
    <span className="text-[11.5px] ink-secondary truncate">{label}</span>
    <input
      type="text"
      inputMode="numeric"
      value={minValue}
      placeholder={minPlaceholder}
      onChange={(e) => onMinChange(clampNumericText(e.target.value, minLimit, maxLimit))}
      className="h-7 w-full px-2 rounded-lg surface-well text-[12px] ink-primary text-right tabular-nums outline-none placeholder:text-[var(--ink-muted)]"
    />
    <span className="text-center text-[11px] ink-muted">–</span>
    <input
      type="text"
      inputMode="numeric"
      value={maxValue}
      placeholder={maxPlaceholder}
      onChange={(e) => onMaxChange(clampNumericText(e.target.value, minLimit, maxLimit))}
      className="h-7 w-full px-2 rounded-lg surface-well text-[12px] ink-primary text-right tabular-nums outline-none placeholder:text-[var(--ink-muted)]"
    />
  </div>
);

interface MoneyRangeRowProps {
  label: string;
  currencySymbol: string;
  minValue: string;
  maxValue: string;
  onMinChange: (v: string) => void;
  onMaxChange: (v: string) => void;
}

const MoneyRangeRow: React.FC<MoneyRangeRowProps> = ({
  label,
  currencySymbol,
  minValue,
  maxValue,
  onMinChange,
  onMaxChange,
}) => (
  <div className="space-y-1">
    <div className="flex items-center justify-between">
      <span className="text-[11.5px] ink-secondary">{label}</span>
      <span className="text-[10px] ink-muted">{currencySymbol}</span>
    </div>
    <div className="grid grid-cols-[1fr_12px_1fr] items-center gap-1.5">
      <div className="relative flex items-center surface-well rounded-lg px-2 h-7">
        <span className="text-[11px] ink-muted select-none mr-1">{currencySymbol}</span>
        <MoneyInput
          value={minValue}
          onValueChange={onMinChange}
          placeholder="Tối thiểu"
          className="w-full bg-transparent text-[11.5px] ink-primary outline-none placeholder:text-[var(--ink-muted)]"
        />
      </div>
      <span className="text-center text-[11px] ink-muted">–</span>
      <div className="relative flex items-center surface-well rounded-lg px-2 h-7">
        <span className="text-[11px] ink-muted select-none mr-1">{currencySymbol}</span>
        <MoneyInput
          value={maxValue}
          onValueChange={onMaxChange}
          placeholder="Tối đa"
          className="w-full bg-transparent text-[11.5px] ink-primary outline-none placeholder:text-[var(--ink-muted)]"
        />
      </div>
    </div>
  </div>
);

interface AttrRangeGridProps {
  title: string;
  subtitle?: string;
  defs: readonly AdvancedAttrDef[];
  attrMin: Record<string, string>;
  attrMax: Record<string, string>;
  onChangeMin: (key: string, val: string) => void;
  onChangeMax: (key: string, val: string) => void;
}

const AttrRangeGrid: React.FC<AttrRangeGridProps> = ({
  title,
  subtitle,
  defs,
  attrMin,
  attrMax,
  onChangeMin,
  onChangeMax,
}) => {
  const activeCount = defs.filter(
    (d) => (attrMin[d.key] ?? "").trim() !== "" || (attrMax[d.key] ?? "").trim() !== ""
  ).length;

  return (
    <div className="surface-card rounded-xl p-3.5 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h4 className="text-[12px] font-bold uppercase tracking-wider ink-primary">
            {title}
          </h4>
          {subtitle && (
            <p className="text-[10.5px] ink-muted mt-0.5">{subtitle}</p>
          )}
        </div>
        {activeCount > 0 && (
          <span className="px-2 py-0.5 rounded-full bg-accent-soft text-accent text-[10.5px] font-bold tabular-nums">
            {activeCount} đang lọc
          </span>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
        {defs.map((def) => {
          const minVal = attrMin[def.key] ?? "";
          const maxVal = attrMax[def.key] ?? "";
          const isActive = minVal !== "" || maxVal !== "";

          return (
            <div
              key={def.key}
              className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg transition ${
                isActive ? "bg-accent-soft" : "surface-well"
              }`}
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1 min-w-0">
                  <span
                    className={`text-[11.5px] font-medium truncate ${
                      isActive ? "text-accent font-semibold" : "ink-primary"
                    }`}
                  >
                    {def.label}
                  </span>
                  {def.bridgeDirect && (
                    <span
                      title="Hỗ trợ lọc trực tiếp trên RAM Bridge tốc độ cao"
                      className="w-1.5 h-1.5 rounded-full bg-accent shrink-0 opacity-80"
                    />
                  )}
                </div>
                <div className="text-[10px] ink-muted truncate">{def.enLabel}</div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <input
                  type="text"
                  inputMode="numeric"
                  value={minVal}
                  placeholder="1"
                  aria-label={`${def.label} tối thiểu`}
                  onChange={(e) =>
                    onChangeMin(def.key, clampNumericText(e.target.value, 1, 20))
                  }
                  className="w-10 h-6.5 px-1.5 rounded-md surface-card text-[11.5px] ink-primary text-center tabular-nums outline-none placeholder:text-[var(--ink-muted)]"
                />
                <span className="text-[10px] ink-muted">–</span>
                <input
                  type="text"
                  inputMode="numeric"
                  value={maxVal}
                  placeholder="20"
                  aria-label={`${def.label} tối đa`}
                  onChange={(e) =>
                    onChangeMax(def.key, clampNumericText(e.target.value, 1, 20))
                  }
                  className="w-10 h-6.5 px-1.5 rounded-md surface-card text-[11.5px] ink-primary text-center tabular-nums outline-none placeholder:text-[var(--ink-muted)]"
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// Main Modal Component
// ---------------------------------------------------------------------------

export const AdvancedSearchModal: React.FC<AdvancedSearchModalProps> = ({
  open,
  dark,
  filter,
  currencySymbol = "£",
  languagesCatalog,
  onClose,
  onApply,
  onClear,
}) => {
  const [draft, setDraft] = useState<AdvancedSearchFilter>(filter);
  const [subTab, setSubTab] = useState<PlayerSubTab>("general");
  const [traitSearch, setTraitSearch] = useState("");
  const [showGkAttrs, setShowGkAttrs] = useState(false);
  const [fetchedLanguages, setFetchedLanguages] = useState<RamLanguageEntry[]>(
    () => cachedModalLanguages ?? []
  );

  const effectiveLanguages = useMemo(
    () =>
      languagesCatalog && languagesCatalog.length > 0
        ? languagesCatalog
        : fetchedLanguages,
    [languagesCatalog, fetchedLanguages]
  );

  // Sync draft whenever modal opens
  useEffect(() => {
    if (!open) return;
    setDraft({
      ...DEFAULT_ADVANCED_SEARCH_FILTER,
      ...filter,
      language: filter.language ?? "",
      positions: [...filter.positions],
      attrMin: { ...filter.attrMin },
      attrMax: { ...filter.attrMax },
      traits: [...filter.traits],
    });
    setTraitSearch("");
  }, [open, filter]);

  // Load RAM languages catalog lazily when modal opens (if not supplied via prop)
  useEffect(() => {
    if (!open) return;
    if (languagesCatalog && languagesCatalog.length > 0) return;
    if (cachedModalLanguages && cachedModalLanguages.length > 0) {
      setFetchedLanguages((prev) =>
        prev.length > 0 ? prev : cachedModalLanguages!
      );
      return;
    }
    let cancelled = false;
    bridgeApi
      .getRamLanguages()
      .then((res) => {
        if (cancelled) return;
        if (res.ok && Array.isArray(res.languages) && res.languages.length > 0) {
          const clean = normalizeLanguageCatalog(res.languages);
          if (clean.length > 0) {
            cachedModalLanguages = clean;
            setFetchedLanguages(clean);
          }
        }
      })
      .catch(() => {
        // Graceful silent fallback when Bridge is disconnected or lacks /api/ram/languages
      });
    return () => {
      cancelled = true;
    };
  }, [open, languagesCatalog]);

  // Escape key closes modal safely
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [open, onClose]);

  const activeFilterCount = useMemo(
    () => countActiveAdvancedFilters(draft),
    [draft]
  );

  const techHiddenCount = useMemo(() => {
    const keys = new Set<string>([
      ...TECHNICAL_ATTR_DEFS.map((d) => d.key),
      ...GOALKEEPING_ATTR_DEFS.map((d) => d.key),
      ...HIDDEN_ATTR_DEFS.map((d) => d.key),
    ]);
    let n = 0;
    for (const k of keys) {
      if ((draft.attrMin[k] ?? "") !== "" || (draft.attrMax[k] ?? "") !== "") {
        n += 1;
      }
    }
    return n;
  }, [draft.attrMin, draft.attrMax]);

  const mentalPhysicalCount = useMemo(() => {
    const keys = new Set<string>([
      ...MENTAL_ATTR_DEFS.map((d) => d.key),
      ...PHYSICAL_ATTR_DEFS.map((d) => d.key),
    ]);
    let n = 0;
    for (const k of keys) {
      if ((draft.attrMin[k] ?? "") !== "" || (draft.attrMax[k] ?? "") !== "") {
        n += 1;
      }
    }
    return n;
  }, [draft.attrMin, draft.attrMax]);

  const filteredTraits = useMemo(() => {
    if (!traitSearch.trim()) return COMMON_FM_TRAITS;
    return COMMON_FM_TRAITS.filter((t) =>
      matchesQuery(`${t.label} ${t.enLabel} ${t.id}`, traitSearch)
    );
  }, [traitSearch]);

  const groupedTraits = useMemo(() => {
    const groups: Record<
      "attacking" | "passing" | "movement" | "defending" | "misc",
      typeof COMMON_FM_TRAITS[number][]
    > = {
      attacking: [],
      passing: [],
      movement: [],
      defending: [],
      misc: [],
    };
    for (const t of filteredTraits) {
      groups[t.category].push(t);
    }
    return groups;
  }, [filteredTraits]);

  if (!open) return null;

  const patch = <K extends keyof AdvancedSearchFilter>(
    key: K,
    val: AdvancedSearchFilter[K]
  ) => {
    setDraft((prev) => ({ ...prev, [key]: val }));
  };

  const setAttrMin = (key: string, val: string) => {
    setDraft((prev) => {
      const next = { ...prev.attrMin };
      if (!val) delete next[key];
      else next[key] = val;
      return { ...prev, attrMin: next };
    });
  };

  const setAttrMax = (key: string, val: string) => {
    setDraft((prev) => {
      const next = { ...prev.attrMax };
      if (!val) delete next[key];
      else next[key] = val;
      return { ...prev, attrMax: next };
    });
  };

  const togglePosition = (code: PitchPositionCode) => {
    setDraft((prev) => {
      const exists = prev.positions.includes(code);
      return {
        ...prev,
        positions: exists
          ? prev.positions.filter((p) => p !== code)
          : [...prev.positions, code],
      };
    });
  };

  const toggleTrait = (traitId: string) => {
    setDraft((prev) => {
      const exists = prev.traits.includes(traitId);
      return {
        ...prev,
        traits: exists
          ? prev.traits.filter((t) => t !== traitId)
          : [...prev.traits, traitId],
      };
    });
  };

  const handleTargetChange = (nextTarget: AdvancedSearchTarget) => {
    setDraft((prev) => ({ ...prev, target: nextTarget }));
    if (nextTarget === "club") {
      setSubTab("general");
    }
  };

  const handleClear = () => {
    const cleared: AdvancedSearchFilter = {
      ...DEFAULT_ADVANCED_SEARCH_FILTER,
      target: draft.target,
      positions: [],
      attrMin: {},
      attrMax: {},
      traits: [],
    };
    setDraft(cleared);
    onClear?.();
  };

  const handleApply = () => {
    onApply(draft);
    onClose();
  };

  const accent =
    typeof document !== "undefined"
      ? document.querySelector("[data-accent]")?.getAttribute("data-accent") ?? "emerald"
      : "emerald";

  return createPortal(
    <div
      data-accent={accent}
      role="dialog"
      aria-modal="true"
      aria-label="Tìm kiếm nâng cao FM27"
      onClick={onClose}
      className="fixed inset-0 z-[55] flex items-center justify-center p-3 sm:p-5 bg-black/60 backdrop-blur-sm"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="surface-modal rounded-2xl w-full max-w-5xl max-h-[88vh] flex flex-col overflow-hidden animate-enter"
      >
        {/* Top Header + Target Switcher */}
        <div className="px-5 pt-4 pb-3 flex flex-wrap items-center justify-between gap-3 surface-elevated">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-accent-soft text-accent flex items-center justify-center shrink-0">
              <SlidersHorizontal className="w-4.5 h-4.5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-[15px] font-bold ink-primary leading-tight">
                Tìm kiếm nâng cao
              </h2>
              <p className="text-[11px] ink-muted truncate">
                Bộ lọc đa tiêu chí chi tiết cho Cầu thủ, Nhân sự & Câu lạc bộ
              </p>
            </div>
          </div>

          {/* Target Switcher */}
          <div className="flex items-center gap-1 p-1 rounded-xl surface-well">
            {(
              [
                { id: "player", label: "Cầu thủ (Player)", icon: User },
                { id: "staff", label: "Nhân sự (Staff)", icon: Briefcase },
                { id: "club", label: "Câu lạc bộ (Club)", icon: Building2 },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const active = draft.target === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => handleTargetChange(tab.id)}
                  className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-[12px] font-semibold transition cursor-pointer ${
                    active
                      ? "bg-accent text-[var(--accent-fg)]"
                      : "ink-secondary hover:text-[var(--ink-primary)]"
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng cửa sổ"
            className="w-8 h-8 rounded-xl btn-ghost inline-flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Sub-tabs (for Player & Staff) */}
        {draft.target !== "club" && (
          <div className="px-5 py-2 surface-well flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            {(
              [
                { id: "general", label: "Tổng quan (General)", badge: 0 },
                {
                  id: "tech_hidden",
                  label: "Kỹ thuật & Ẩn",
                  badge: techHiddenCount,
                },
                {
                  id: "mental_physical",
                  label: "Tinh thần & Thể chất",
                  badge: mentalPhysicalCount,
                },
                {
                  id: "traits",
                  label: "Thói quen (Traits)",
                  badge: draft.traits.length,
                },
              ] as const
            ).map((t) => {
              const active = subTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSubTab(t.id)}
                  className={`inline-flex items-center gap-1.5 h-7.5 px-3 rounded-lg text-[12px] font-semibold transition cursor-pointer whitespace-nowrap ${
                    active
                      ? "surface-card ink-primary"
                      : "btn-ghost ink-secondary hover:text-[var(--ink-primary)]"
                  }`}
                >
                  <span>{t.label}</span>
                  {t.badge > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full bg-accent-soft text-accent text-[10px] font-bold tabular-nums leading-none">
                      {t.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}

        {/* Scrollable Content Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5">
          {draft.target === "club" ? (
            /* -------------------- CLUB 3-COLUMN SEARCH -------------------- */
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              {/* Col 1: Identity */}
              <div className="surface-card rounded-xl p-4 space-y-3">
                <h3 className="text-[11.5px] font-bold uppercase tracking-wider ink-secondary">
                  Thông tin Câu lạc bộ
                </h3>
                <div className="space-y-1">
                  <label className="text-[11px] ink-muted">Tên CLB hoặc UID</label>
                  <input
                    type="text"
                    value={draft.name}
                    onChange={(e) => patch("name", e.target.value)}
                    placeholder="VD: Arsenal, Real Madrid, 602..."
                    className="w-full h-8 px-2.5 rounded-lg surface-well text-[12px] ink-primary outline-none placeholder:text-[var(--ink-muted)]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] ink-muted">Quốc gia</label>
                  <input
                    type="text"
                    value={draft.nationality}
                    onChange={(e) => patch("nationality", e.target.value)}
                    placeholder="VD: England, Spain, Vietnam..."
                    className="w-full h-8 px-2.5 rounded-lg surface-well text-[12px] ink-primary outline-none placeholder:text-[var(--ink-muted)]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] ink-muted">Giải đấu (Competition)</label>
                  <input
                    type="text"
                    value={draft.competition}
                    onChange={(e) => patch("competition", e.target.value)}
                    placeholder="VD: Premier League, LaLiga..."
                    className="w-full h-8 px-2.5 rounded-lg surface-well text-[12px] ink-primary outline-none placeholder:text-[var(--ink-muted)]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] ink-muted">Trạng thái CLB</label>
                  <select
                    value={draft.clubStatus}
                    onChange={(e) => patch("clubStatus", e.target.value)}
                    className="w-full h-8 px-2.5 rounded-lg surface-well text-[12px] ink-primary outline-none cursor-pointer"
                  >
                    {CLUB_STATUS_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Col 2: Reputation */}
              <div className="surface-card rounded-xl p-4 space-y-3">
                <h3 className="text-[11.5px] font-bold uppercase tracking-wider ink-secondary">
                  Danh tiếng (0 – 10,000)
                </h3>
                <RangeRow
                  label="Nội địa (Home)"
                  minValue={draft.minHomeRep}
                  maxValue={draft.maxHomeRep}
                  onMinChange={(v) => patch("minHomeRep", v)}
                  onMaxChange={(v) => patch("maxHomeRep", v)}
                  minLimit={0}
                  maxLimit={10000}
                />
                <RangeRow
                  label="Hiện tại (Current)"
                  minValue={draft.minCurrentRep}
                  maxValue={draft.maxCurrentRep}
                  onMinChange={(v) => patch("minCurrentRep", v)}
                  onMaxChange={(v) => patch("maxCurrentRep", v)}
                  minLimit={0}
                  maxLimit={10000}
                />
                <RangeRow
                  label="Thế giới (World)"
                  minValue={draft.minWorldRep}
                  maxValue={draft.maxWorldRep}
                  onMinChange={(v) => patch("minWorldRep", v)}
                  onMaxChange={(v) => patch("maxWorldRep", v)}
                  minLimit={0}
                  maxLimit={10000}
                />
              </div>

              {/* Col 3: Finance & Eligibility */}
              <div className="surface-card rounded-xl p-4 space-y-3.5">
                <h3 className="text-[11.5px] font-bold uppercase tracking-wider ink-secondary">
                  Ngân sách & Quyền quản lý
                </h3>
                <MoneyRangeRow
                  label="Ngân sách chuyển nhượng"
                  currencySymbol={currencySymbol}
                  minValue={draft.minBudget}
                  maxValue={draft.maxBudget}
                  onMinChange={(v) => patch("minBudget", v)}
                  onMaxChange={(v) => patch("maxBudget", v)}
                />
                <div className="flex flex-col gap-2 pt-1">
                  <TogglePill
                    label="Chỉ giải chơi được (Playable Only)"
                    checked={draft.playableOnly}
                    onChange={(v) => patch("playableOnly", v)}
                    dark={dark}
                  />
                  <TogglePill
                    label="Chỉ CLB do người chơi dẫn dắt (Human)"
                    checked={draft.humanOnly}
                    onChange={(v) => patch("humanOnly", v)}
                    dark={dark}
                  />
                </div>
              </div>
            </div>
          ) : subTab === "general" ? (
            /* -------------------- GENERAL 3-COLUMN TAB -------------------- */
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              {/* Column 1: Personal, International, Reputation */}
              <div className="space-y-3.5">
                <div className="surface-card rounded-xl p-3.5 space-y-2.5">
                  <h3 className="text-[11px] font-bold uppercase tracking-wider ink-secondary">
                    Thông tin cá nhân
                  </h3>

                  <div className="space-y-1">
                    <label className="text-[11px] ink-muted">Tên hoặc UID</label>
                    <input
                      type="text"
                      value={draft.name}
                      onChange={(e) => patch("name", e.target.value)}
                      placeholder="VD: Yamal, Bellingham, 2000123..."
                      className="w-full h-8 px-2.5 rounded-lg surface-well text-[12px] ink-primary outline-none placeholder:text-[var(--ink-muted)]"
                    />
                  </div>

                  <RangeRow
                    label="Tuổi (Age)"
                    minValue={draft.minAge}
                    maxValue={draft.maxAge}
                    onMinChange={(v) => patch("minAge", v)}
                    onMaxChange={(v) => patch("maxAge", v)}
                    minPlaceholder="15"
                    maxPlaceholder="45"
                    minLimit={14}
                    maxLimit={99}
                  />

                  <div className="space-y-1">
                    <label className="text-[11px] ink-muted">Quốc tịch (Nationality)</label>
                    <input
                      type="text"
                      value={draft.nationality}
                      onChange={(e) => patch("nationality", e.target.value)}
                      placeholder="VD: Brazil, Spain, Việt Nam..."
                      className="w-full h-7.5 px-2.5 rounded-lg surface-well text-[12px] ink-primary outline-none placeholder:text-[var(--ink-muted)]"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] ink-muted inline-flex items-center gap-1">
                      <Languages className="w-3 h-3 opacity-80" />
                      <span>Ngôn ngữ (Language)</span>
                    </label>
                    <div className="relative flex items-center">
                      <input
                        type="text"
                        list="fm27-adv-languages-list"
                        value={draft.language}
                        onChange={(e) => patch("language", e.target.value)}
                        placeholder="VD: Tiếng Anh, Tây Ban Nha, Tiếng Việt..."
                        className="w-full h-7.5 px-2.5 pr-7 rounded-lg surface-well text-[12px] ink-primary outline-none placeholder:text-[var(--ink-muted)]"
                      />
                      {draft.language && (
                        <button
                          type="button"
                          onClick={() => patch("language", "")}
                          aria-label="Xóa ngôn ngữ"
                          title="Xóa ngôn ngữ"
                          className="absolute right-2 ink-muted hover:text-[var(--ink-primary)] cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                    <datalist id="fm27-adv-languages-list">
                      {effectiveLanguages.map((lang) => (
                        <option
                          key={lang.refKey || `${lang.dbIndex}-${lang.uid}`}
                          value={lang.name}
                        />
                      ))}
                    </datalist>
                  </div>

                  <RangeRow
                    label="Chiều cao (cm)"
                    minValue={draft.minHeight}
                    maxValue={draft.maxHeight}
                    onMinChange={(v) => patch("minHeight", v)}
                    onMaxChange={(v) => patch("maxHeight", v)}
                    minPlaceholder="160"
                    maxPlaceholder="210"
                    minLimit={120}
                    maxLimit={230}
                  />

                  {/* Tri-State Chips: Nữ / Newgen / Nhân sự */}
                  <div className="pt-1 space-y-1.5">
                    <div className="text-[10.5px] ink-muted">
                      Phân loại 3 trạng thái (Bất kỳ / Chỉ / Loại):
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <InlineTriChip
                        label="Nữ"
                        value={draft.female}
                        dark={dark}
                        onChange={(v) => patch("female", v)}
                      />
                      <InlineTriChip
                        label="Newgen"
                        value={draft.newgen}
                        dark={dark}
                        onChange={(v) => patch("newgen", v)}
                      />
                      <InlineTriChip
                        label="Nhân sự"
                        value={draft.staff}
                        dark={dark}
                        onChange={(v) => patch("staff", v)}
                      />
                    </div>
                  </div>

                  {/* Status Flags */}
                  <div className="pt-1 flex flex-wrap gap-1.5">
                    <TogglePill
                      label="Bất mãn"
                      checked={draft.unhappy}
                      onChange={(v) => patch("unhappy", v)}
                      tone="amber"
                      dark={dark}
                    />
                    <TogglePill
                      label="Chấn thương"
                      checked={draft.injured}
                      onChange={(v) => patch("injured", v)}
                      tone="rose"
                      dark={dark}
                    />
                    <TogglePill
                      label="Treo giò"
                      checked={draft.banned}
                      onChange={(v) => patch("banned", v)}
                      tone="rose"
                      dark={dark}
                    />
                  </div>
                </div>

                {/* International */}
                <div className="surface-card rounded-xl p-3.5 space-y-2">
                  <h3 className="text-[11px] font-bold uppercase tracking-wider ink-secondary">
                    Đội tuyển quốc gia (International)
                  </h3>
                  <RangeRow
                    label="Số trận (Apps)"
                    minValue={draft.minApps}
                    maxValue={draft.maxApps}
                    onMinChange={(v) => patch("minApps", v)}
                    onMaxChange={(v) => patch("maxApps", v)}
                    minLimit={0}
                    maxLimit={300}
                  />
                  <RangeRow
                    label="Bàn thắng (Goals)"
                    minValue={draft.minGoals}
                    maxValue={draft.maxGoals}
                    onMinChange={(v) => patch("minGoals", v)}
                    onMaxChange={(v) => patch("maxGoals", v)}
                    minLimit={0}
                    maxLimit={300}
                  />
                </div>

                {/* Reputation */}
                <div className="surface-card rounded-xl p-3.5 space-y-2">
                  <h3 className="text-[11px] font-bold uppercase tracking-wider ink-secondary">
                    Danh tiếng (Reputation)
                  </h3>
                  <RangeRow
                    label="Nội địa (Home)"
                    minValue={draft.minHomeRep}
                    maxValue={draft.maxHomeRep}
                    onMinChange={(v) => patch("minHomeRep", v)}
                    onMaxChange={(v) => patch("maxHomeRep", v)}
                    minLimit={0}
                    maxLimit={10000}
                  />
                  <RangeRow
                    label="Hiện tại (Current)"
                    minValue={draft.minCurrentRep}
                    maxValue={draft.maxCurrentRep}
                    onMinChange={(v) => patch("minCurrentRep", v)}
                    onMaxChange={(v) => patch("maxCurrentRep", v)}
                    minLimit={0}
                    maxLimit={10000}
                  />
                  <RangeRow
                    label="Thế giới (World)"
                    minValue={draft.minWorldRep}
                    maxValue={draft.maxWorldRep}
                    onMinChange={(v) => patch("minWorldRep", v)}
                    onMaxChange={(v) => patch("maxWorldRep", v)}
                    minLimit={0}
                    maxLimit={10000}
                  />
                </div>
              </div>

              {/* Column 2: Ability + Interactive Mini-Pitch Position Selector + Feet */}
              <div className="space-y-3.5">
                <div className="surface-card rounded-xl p-3.5 space-y-2">
                  <h3 className="text-[11px] font-bold uppercase tracking-wider ink-secondary">
                    Chỉ số năng lực (CA / PA)
                  </h3>
                  <RangeRow
                    label="Hiện tại (CA)"
                    minValue={draft.minCa}
                    maxValue={draft.maxCa}
                    onMinChange={(v) => patch("minCa", v)}
                    onMaxChange={(v) => patch("maxCa", v)}
                    minPlaceholder="1"
                    maxPlaceholder="200"
                    minLimit={1}
                    maxLimit={200}
                  />
                  <RangeRow
                    label="Tiềm năng (PA)"
                    minValue={draft.minPa}
                    maxValue={draft.maxPa}
                    onMinChange={(v) => patch("minPa", v)}
                    onMaxChange={(v) => patch("maxPa", v)}
                    minPlaceholder="1"
                    maxPlaceholder="200"
                    minLimit={1}
                    maxLimit={200}
                  />
                </div>

                {/* Interactive Mini-Pitch Position Selector */}
                <div className="surface-card rounded-xl p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-[11px] font-bold uppercase tracking-wider ink-secondary">
                      Chọn vị trí trên sân ({draft.positions.length}/14)
                    </h3>
                    {draft.positions.length > 0 && (
                      <button
                        type="button"
                        onClick={() => patch("positions", [])}
                        className="text-[10.5px] font-semibold text-accent hover:underline cursor-pointer"
                      >
                        Bỏ chọn hết
                      </button>
                    )}
                  </div>

                  {/* Stadium Turf Mini-Pitch */}
                  <div
                    className="relative w-full h-[256px] rounded-xl overflow-hidden select-none"
                    style={{
                      background:
                        "radial-gradient(125% 85% at 50% 0%, #1d4e38 0%, #133627 52%, #0b2219 100%)",
                      boxShadow: dark
                        ? "0 12px 28px -12px rgba(0,0,0,0.68), inset 0 1px 0 rgba(255,255,255,0.08)"
                        : "0 12px 26px -12px rgba(10,38,25,0.28), inset 0 1px 0 rgba(255,255,255,0.16)",
                    }}
                  >
                    {/* Mowed Turf Stripes */}
                    <div
                      className="absolute inset-0 pointer-events-none"
                      style={{
                        background:
                          "repeating-linear-gradient(180deg, rgba(255,255,255,0.04) 0px, rgba(255,255,255,0.04) 24px, rgba(0,0,0,0.03) 24px, rgba(0,0,0,0.03) 48px)",
                      }}
                    />

                    {/* Crisp Non-Scaling SVG Pitch Lines */}
                    <svg
                      viewBox="0 0 160 220"
                      preserveAspectRatio="none"
                      className="absolute inset-0 w-full h-full opacity-30 pointer-events-none"
                    >
                      <rect
                        x="6"
                        y="6"
                        width="148"
                        height="208"
                        fill="none"
                        stroke="white"
                        strokeWidth="1"
                        vectorEffect="non-scaling-stroke"
                      />
                      <line
                        x1="6"
                        y1="110"
                        x2="154"
                        y2="110"
                        stroke="white"
                        strokeWidth="1"
                        vectorEffect="non-scaling-stroke"
                      />
                      <circle
                        cx="80"
                        cy="110"
                        r="22"
                        fill="none"
                        stroke="white"
                        strokeWidth="1"
                        vectorEffect="non-scaling-stroke"
                      />
                      <circle cx="80" cy="110" r="1.5" fill="white" />
                      {/* Top penalty & goal box */}
                      <rect
                        x="42"
                        y="6"
                        width="76"
                        height="30"
                        fill="none"
                        stroke="white"
                        strokeWidth="1"
                        vectorEffect="non-scaling-stroke"
                      />
                      <rect
                        x="60"
                        y="6"
                        width="40"
                        height="11"
                        fill="none"
                        stroke="white"
                        strokeWidth="1"
                        vectorEffect="non-scaling-stroke"
                      />
                      {/* Bottom penalty & goal box */}
                      <rect
                        x="42"
                        y="184"
                        width="76"
                        height="30"
                        fill="none"
                        stroke="white"
                        strokeWidth="1"
                        vectorEffect="non-scaling-stroke"
                      />
                      <rect
                        x="60"
                        y="203"
                        width="40"
                        height="11"
                        fill="none"
                        stroke="white"
                        strokeWidth="1"
                        vectorEffect="non-scaling-stroke"
                      />
                    </svg>

                    {/* 14 Clickable Position Nodes */}
                    {MINI_PITCH_NODES.map((node) => {
                      const selected = draft.positions.includes(node.code);
                      return (
                        <button
                          key={node.code}
                          type="button"
                          onClick={() => togglePosition(node.code)}
                          title={node.label}
                          aria-pressed={selected}
                          style={{
                            left: `${node.x}%`,
                            top: `${node.y}%`,
                            boxShadow: selected
                              ? "0 0 0 4px rgba(var(--accent-rgb), 0.32), 0 4px 14px rgba(var(--accent-rgb), 0.55)"
                              : "0 2px 6px rgba(0, 0, 0, 0.4)",
                          }}
                          className={`absolute -translate-x-1/2 -translate-y-1/2 w-8 h-8 rounded-full flex items-center justify-center text-[9.5px] font-extrabold tracking-tight transition-all duration-150 cursor-pointer ${
                            selected
                              ? "bg-accent text-[var(--accent-fg)] scale-110 z-10"
                              : "bg-[#0d1814]/85 text-slate-200 hover:bg-[#193026] hover:scale-105"
                          }`}
                        >
                          {node.code}
                        </button>
                      );
                    })}
                  </div>

                  {/* Selected Position Pills */}
                  {draft.positions.length > 0 ? (
                    <div className="flex flex-wrap gap-1">
                      {draft.positions.map((pos) => (
                        <button
                          key={pos}
                          type="button"
                          onClick={() => togglePosition(pos)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-accent-soft text-accent text-[10.5px] font-bold cursor-pointer hover:brightness-110 transition"
                        >
                          <span>{pos}</span>
                          <X className="w-2.5 h-2.5" />
                        </button>
                      ))}
                    </div>
                  ) : (
                    <p className="text-[10.5px] ink-muted">
                      Bấm trực tiếp lên sơ đồ sân để chọn 1 hoặc nhiều vị trí (khớp bất kỳ vị trí đã chọn).
                    </p>
                  )}
                </div>

                {/* Preferred Foot */}
                <div className="surface-card rounded-xl p-3.5 space-y-2">
                  <h3 className="text-[11px] font-bold uppercase tracking-wider ink-secondary">
                    Chân thuận (0 – 20)
                  </h3>
                  <RangeRow
                    label="Chân trái (Left)"
                    minValue={draft.minLeftFoot}
                    maxValue={draft.maxLeftFoot}
                    onMinChange={(v) => patch("minLeftFoot", v)}
                    onMaxChange={(v) => patch("maxLeftFoot", v)}
                    minPlaceholder="0"
                    maxPlaceholder="20"
                    minLimit={0}
                    maxLimit={20}
                  />
                  <RangeRow
                    label="Chân phải (Right)"
                    minValue={draft.minRightFoot}
                    maxValue={draft.maxRightFoot}
                    onMinChange={(v) => patch("minRightFoot", v)}
                    onMaxChange={(v) => patch("maxRightFoot", v)}
                    minPlaceholder="0"
                    maxPlaceholder="20"
                    minLimit={0}
                    maxLimit={20}
                  />
                </div>
              </div>

              {/* Column 3: Contract & Transfers */}
              <div className="surface-card rounded-xl p-3.5 space-y-3 h-fit">
                <h3 className="text-[11px] font-bold uppercase tracking-wider ink-secondary">
                  Hợp đồng & Chuyển nhượng
                </h3>

                <TogglePill
                  label="Cầu thủ tự do (Free Agent)"
                  checked={draft.freeAgent}
                  onChange={(v) => patch("freeAgent", v)}
                  dark={dark}
                />

                <div className="space-y-1">
                  <label className="text-[11px] ink-muted">Giải đấu (Competition)</label>
                  <input
                    type="text"
                    value={draft.competition}
                    onChange={(e) => patch("competition", e.target.value)}
                    placeholder="VD: Premier League, Serie A..."
                    className="w-full h-7.5 px-2.5 rounded-lg surface-well text-[12px] ink-primary outline-none placeholder:text-[var(--ink-muted)]"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] ink-muted">Câu lạc bộ (Club)</label>
                  <input
                    type="text"
                    value={draft.club}
                    onChange={(e) => patch("club", e.target.value)}
                    placeholder="VD: Barcelona, Chelsea..."
                    disabled={draft.freeAgent}
                    className="w-full h-7.5 px-2.5 rounded-lg surface-well text-[12px] ink-primary outline-none placeholder:text-[var(--ink-muted)] disabled:opacity-45"
                  />
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  <TogglePill
                    label="CN tương lai"
                    checked={draft.futureTransfer}
                    onChange={(v) => patch("futureTransfer", v)}
                    dark={dark}
                  />
                  <TogglePill
                    label="Đang rao bán"
                    checked={draft.transferListed}
                    onChange={(v) => patch("transferListed", v)}
                    tone="amber"
                    dark={dark}
                  />
                  <TogglePill
                    label="Cho mượn"
                    checked={draft.loanListed}
                    onChange={(v) => patch("loanListed", v)}
                    dark={dark}
                  />
                  <TogglePill
                    label="Đang được mượn"
                    checked={draft.onLoan}
                    onChange={(v) => patch("onLoan", v)}
                    dark={dark}
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] ink-muted">Vai trò đội (Squad Status)</label>
                  <select
                    value={draft.squadStatus}
                    onChange={(e) => patch("squadStatus", e.target.value)}
                    className="w-full h-7.5 px-2.5 rounded-lg surface-well text-[12px] ink-primary outline-none cursor-pointer"
                  >
                    {SQUAD_STATUS_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] ink-muted">Loại hợp đồng (Contract Type)</label>
                  <select
                    value={draft.contractType}
                    onChange={(e) => patch("contractType", e.target.value)}
                    className="w-full h-7.5 px-2.5 rounded-lg surface-well text-[12px] ink-primary outline-none cursor-pointer"
                  >
                    {CONTRACT_TYPE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Wage & Value using MoneyInput */}
                <MoneyRangeRow
                  label="Lương tuần (Weekly Wage)"
                  currencySymbol={currencySymbol}
                  minValue={draft.minWage}
                  maxValue={draft.maxWage}
                  onMinChange={(v) => patch("minWage", v)}
                  onMaxChange={(v) => patch("maxWage", v)}
                />

                <MoneyRangeRow
                  label="Giá trị thị trường (Market Value)"
                  currencySymbol={currencySymbol}
                  minValue={draft.minValue}
                  maxValue={draft.maxValue}
                  onMinChange={(v) => patch("minValue", v)}
                  onMaxChange={(v) => patch("maxValue", v)}
                />

                <div className="space-y-1">
                  <label className="text-[11px] ink-muted">Hết hạn hợp đồng trong</label>
                  <select
                    value={draft.expiresMonths}
                    onChange={(e) =>
                      patch(
                        "expiresMonths",
                        e.target.value as ContractExpiryMonthsFilter
                      )
                    }
                    className="w-full h-7.5 px-2.5 rounded-lg surface-well text-[12px] ink-primary outline-none cursor-pointer"
                  >
                    {EXPIRES_MONTHS_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <TogglePill
                  label="Có điều khoản phá vỡ (Release Clause)"
                  checked={draft.hasReleaseClause}
                  onChange={(v) => patch("hasReleaseClause", v)}
                  dark={dark}
                />
              </div>
            </div>
          ) : subTab === "tech_hidden" ? (
            /* -------------------- TECHNICAL & HIDDEN TAB -------------------- */
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
              <div className="space-y-3.5">
                <AttrRangeGrid
                  title="Kỹ thuật (Technical)"
                  subtitle="Thang điểm 1 – 20 · Chấm xanh hỗ trợ quét trực tiếp RAM Bridge"
                  defs={TECHNICAL_ATTR_DEFS}
                  attrMin={draft.attrMin}
                  attrMax={draft.attrMax}
                  onChangeMin={setAttrMin}
                  onChangeMax={setAttrMax}
                />

                <div className="surface-card rounded-xl p-3.5 space-y-2.5">
                  <button
                    type="button"
                    onClick={() => setShowGkAttrs((v) => !v)}
                    className="w-full flex items-center justify-between text-left cursor-pointer"
                  >
                    <div>
                      <h4 className="text-[12px] font-bold uppercase tracking-wider ink-primary">
                        Chỉ số Thủ môn (Goalkeeping)
                      </h4>
                      <p className="text-[10.5px] ink-muted">
                        Phản xạ, Bắt bóng, 1v1, Không chiến TM...
                      </p>
                    </div>
                    <span className="px-2.5 py-1 rounded-lg btn-tonal text-[11px] font-semibold">
                      {showGkAttrs ? "Thu gọn" : "Mở rộng"}
                    </span>
                  </button>
                  {showGkAttrs && (
                    <div className="pt-1">
                      <AttrRangeGrid
                        title="Thủ môn"
                        defs={GOALKEEPING_ATTR_DEFS}
                        attrMin={draft.attrMin}
                        attrMax={draft.attrMax}
                        onChangeMin={setAttrMin}
                        onChangeMax={setAttrMax}
                      />
                    </div>
                  )}
                </div>
              </div>

              <AttrRangeGrid
                title="Chỉ số ẩn (Hidden Attributes)"
                subtitle="Ổn định, Trận đấu lớn, Chuyên nghiệp & Dễ chấn thương quét trực tiếp RAM"
                defs={HIDDEN_ATTR_DEFS}
                attrMin={draft.attrMin}
                attrMax={draft.attrMax}
                onChangeMin={setAttrMin}
                onChangeMax={setAttrMax}
              />
            </div>
          ) : subTab === "mental_physical" ? (
            /* -------------------- MENTAL & PHYSICAL TAB -------------------- */
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
              <AttrRangeGrid
                title="Tinh thần (Mental)"
                subtitle="Thang điểm 1 – 20"
                defs={MENTAL_ATTR_DEFS}
                attrMin={draft.attrMin}
                attrMax={draft.attrMax}
                onChangeMin={setAttrMin}
                onChangeMax={setAttrMax}
              />
              <AttrRangeGrid
                title="Thể chất (Physical)"
                subtitle="Thang điểm 1 – 20"
                defs={PHYSICAL_ATTR_DEFS}
                attrMin={draft.attrMin}
                attrMax={draft.attrMax}
                onChangeMin={setAttrMin}
                onChangeMax={setAttrMax}
              />
            </div>
          ) : (
            /* -------------------- TRAITS TAB -------------------- */
            <div className="space-y-3.5">
              {/* Search + Selected Traits Summary */}
              <div className="surface-card rounded-xl p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex-1 min-w-[220px] flex items-center gap-2 h-8.5 px-3 rounded-xl surface-well">
                    <Search className="w-3.5 h-3.5 ink-muted shrink-0" />
                    <input
                      type="text"
                      value={traitSearch}
                      onChange={(e) => setTraitSearch(e.target.value)}
                      placeholder="Tìm thói quen thi đấu (VD: Places Shots, Chọc khe, Cắt vào trong...)"
                      className="w-full bg-transparent text-[12px] ink-primary outline-none placeholder:text-[var(--ink-muted)]"
                    />
                    {traitSearch && (
                      <button
                        type="button"
                        onClick={() => setTraitSearch("")}
                        className="ink-muted hover:text-[var(--ink-primary)] cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  {draft.traits.length > 0 && (
                    <button
                      type="button"
                      onClick={() => patch("traits", [])}
                      className="h-8.5 px-3 rounded-xl btn-ghost text-[11.5px] font-semibold cursor-pointer"
                    >
                      Bỏ chọn ({draft.traits.length})
                    </button>
                  )}
                </div>

                {draft.traits.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {draft.traits.map((traitId) => {
                      const def = COMMON_FM_TRAITS.find((t) => t.id === traitId);
                      return (
                        <button
                          key={traitId}
                          type="button"
                          onClick={() => toggleTrait(traitId)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-accent-soft text-accent text-[11px] font-semibold cursor-pointer hover:brightness-110 transition"
                        >
                          <Sparkles className="w-3 h-3 shrink-0" />
                          <span>{def ? def.label : traitId}</span>
                          <X className="w-3 h-3 ml-0.5 shrink-0" />
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Categorized Multi-Select Chips */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {(
                  Object.keys(TRAIT_CATEGORY_LABELS) as Array<
                    keyof typeof TRAIT_CATEGORY_LABELS
                  >
                ).map((cat) => {
                  const items = groupedTraits[cat];
                  if (items.length === 0) return null;
                  return (
                    <div
                      key={cat}
                      className="surface-card rounded-xl p-3.5 space-y-2.5"
                    >
                      <h4 className="text-[11px] font-bold uppercase tracking-wider ink-secondary">
                        {TRAIT_CATEGORY_LABELS[cat]}
                      </h4>
                      <div className="flex flex-wrap gap-1.5">
                        {items.map((trait) => {
                          const selected = draft.traits.includes(trait.id);
                          return (
                            <button
                              key={trait.id}
                              type="button"
                              onClick={() => toggleTrait(trait.id)}
                              title={trait.enLabel}
                              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11.5px] font-medium transition cursor-pointer ${
                                selected
                                  ? "bg-accent text-[var(--accent-fg)] font-semibold"
                                  : "surface-well ink-secondary hover:text-[var(--ink-primary)]"
                              }`}
                            >
                              {selected && <Check className="w-3 h-3 shrink-0 stroke-[3]" />}
                              <span>{trait.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 surface-elevated flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11.5px] font-bold tabular-nums ${
                activeFilterCount > 0
                  ? "bg-accent-soft text-accent"
                  : "surface-well ink-muted"
              }`}
            >
              <SlidersHorizontal className="w-3 h-3" />
              {activeFilterCount > 0
                ? `${activeFilterCount} bộ lọc đang bật`
                : "Chưa chọn bộ lọc"}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleClear}
              disabled={activeFilterCount === 0}
              className="inline-flex items-center gap-1.5 h-8.5 px-3 rounded-xl btn-ghost text-[12px] font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Xóa lọc (Clear)</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="h-8.5 px-3.5 rounded-xl btn-tonal text-[12px] font-semibold cursor-pointer"
            >
              Hủy
            </button>

            <button
              type="button"
              onClick={handleApply}
              className="inline-flex items-center gap-1.5 h-8.5 px-4 rounded-xl btn-primary text-[12px] cursor-pointer"
            >
              <Check className="w-3.5 h-3.5 stroke-[2.5]" />
              <span>Áp dụng (OK)</span>
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
