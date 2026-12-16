import React, { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  Check,
  Filter,
  HeartPulse,
  Languages,
  RotateCcw,
  Search,
  Shield,
  SlidersHorizontal,
  Sparkles,
  X,
} from "lucide-react";
import { bridgeApi } from "../api";
import type { NationEntry, RamLanguageEntry } from "../types";
import type { PitchPositionCode } from "../utils/advancedSearch";
import {
  cloneUnifiedFilters,
  countAllActiveUnifiedFilters,
  EMPTY_UNIFIED_FILTERS,
  MAX_BRIDGE_ATTR_FILTERS,
  normalizeUnifiedFilters,
  parseOptionalBound,
  parsePositionTokens,
  setPitchPositionsInString,
  togglePitchPositionInString,
  type UnifiedNewgenMode,
  type UnifiedScoutFilters,
  type UnifiedScoutGender,
  type UnifiedScoutRole,
} from "../utils/databaseFilterEngine";
import { getWomenBadgeClass } from "../utils/gender";
import { SCOUT_ATTR_OPTIONS, type ScoutAttrCategory } from "../utils/scoutQuery";
import { matchesQuery } from "../utils/text";
import { MoneyInput } from "./MoneyInput";
import { AppSelect, type AppSelectOption } from "./ui/AppSelect";

export interface AdvancedSearchModalProps {
  open: boolean;
  dark: boolean;
  saveGuid?: number;
  filters: UnifiedScoutFilters;
  query: string;
  currencySymbol?: string;
  nationsCatalog?: NationEntry[];
  languagesCatalog?: RamLanguageEntry[];
  onClose: () => void;
  onApply: (nextFilters: UnifiedScoutFilters, nextQuery: string) => void;
}

type ModalTab = "overview" | "attributes" | "hidden_contract";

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

const POSITION_LINE_PRESETS: ReadonlyArray<{
  label: string;
  codes: readonly PitchPositionCode[];
}> = [
  { label: "Hàng thủ", codes: ["DL", "DC", "DR", "WBL", "WBR"] },
  { label: "Tuyến giữa", codes: ["DM", "ML", "MC", "MR"] },
  { label: "Hàng công", codes: ["AML", "AMC", "AMR", "ST"] },
];

const ATTR_GROUPS: ReadonlyArray<{
  category: ScoutAttrCategory;
  label: string;
}> = [
  { category: "physical", label: "Thể chất (Physical)" },
  { category: "technical", label: "Kỹ thuật (Technical)" },
  { category: "mental", label: "Tinh thần (Mental)" },
  { category: "goalkeeping", label: "Thủ môn (Goalkeeping)" },
];

const EXPIRY_PRESETS = [
  { value: "", label: "Bất kỳ" },
  { value: "6", label: "≤ 6 tháng" },
  { value: "12", label: "≤ 12 tháng" },
  { value: "18", label: "≤ 18 tháng" },
  { value: "24", label: "≤ 24 tháng" },
];

let cachedModalLanguagesSaveKey: string | null = null;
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

function sanitizeDigits(raw: string, maxDigits = 3): string {
  return raw.replace(/[^\d]/g, "").slice(0, maxDigits);
}

interface RangePairInputProps {
  label: string;
  minValue: string;
  maxValue: string;
  onMinChange: (v: string) => void;
  onMaxChange: (v: string) => void;
  minPlaceholder: string;
  maxPlaceholder: string;
  maxDigits?: number;
}

const RangePairInput: React.FC<RangePairInputProps> = ({
  label,
  minValue,
  maxValue,
  onMinChange,
  onMaxChange,
  minPlaceholder,
  maxPlaceholder,
  maxDigits = 3,
}) => (
  <div className="grid grid-cols-[1fr_72px_14px_72px] items-center gap-1.5">
    <span className="text-[12px] font-medium ink-secondary truncate">{label}</span>
    <input
      type="text"
      inputMode="numeric"
      aria-label={`${label} tối thiểu`}
      value={minValue}
      placeholder={minPlaceholder}
      onChange={(e) => onMinChange(sanitizeDigits(e.target.value, maxDigits))}
      className="h-8 w-full px-2.5 rounded-lg surface-well text-[12px] font-semibold ink-primary text-right tabular-nums outline-none placeholder:text-[var(--ink-muted)] placeholder:opacity-60"
    />
    <span className="text-center text-[11px] ink-muted">–</span>
    <input
      type="text"
      inputMode="numeric"
      aria-label={`${label} tối đa`}
      value={maxValue}
      placeholder={maxPlaceholder}
      onChange={(e) => onMaxChange(sanitizeDigits(e.target.value, maxDigits))}
      className="h-8 w-full px-2.5 rounded-lg surface-well text-[12px] font-semibold ink-primary text-right tabular-nums outline-none placeholder:text-[var(--ink-muted)] placeholder:opacity-60"
    />
  </div>
);

export const AdvancedSearchModal: React.FC<AdvancedSearchModalProps> = ({
  open,
  dark,
  saveGuid,
  filters,
  query,
  currencySymbol = "£",
  nationsCatalog = [],
  languagesCatalog = [],
  onClose,
  onApply,
}) => {
  const [draft, setDraft] = useState<UnifiedScoutFilters>(() =>
    cloneUnifiedFilters(filters)
  );
  const [draftQuery, setDraftQuery] = useState<string>(query);
  const [activeTab, setActiveTab] = useState<ModalTab>("overview");
  const [attrSearch, setAttrSearch] = useState<string>("");
  const saveKey = String(saveGuid ?? "default");
  const [fetchedLanguages, setFetchedLanguages] = useState<RamLanguageEntry[]>(
    () =>
      cachedModalLanguagesSaveKey === saveKey ? cachedModalLanguages ?? [] : []
  );

  // Reset fetched RAM language cache cleanly when switching saves
  useEffect(() => {
    setFetchedLanguages(
      cachedModalLanguagesSaveKey === saveKey ? cachedModalLanguages ?? [] : []
    );
  }, [saveKey]);

  // Sync draft cleanly every time modal opens
  useEffect(() => {
    if (!open) return;
    setDraft(cloneUnifiedFilters(filters));
    setDraftQuery(query);
    setAttrSearch("");
  }, [open, filters, query]);

  // Lazy-fetch RAM language catalog if parent did not pass it yet (scoped per saveGuid)
  useEffect(() => {
    if (!open) return;
    if (languagesCatalog.length > 0) return;
    if (
      cachedModalLanguagesSaveKey === saveKey &&
      (cachedModalLanguages?.length ?? 0) > 0
    ) {
      setFetchedLanguages(cachedModalLanguages ?? []);
      return;
    }
    let cancelled = false;
    bridgeApi
      .getRamLanguages()
      .then((res) => {
        if (cancelled) return;
        if (res.ok && Array.isArray(res.languages) && res.languages.length > 0) {
          const clean = normalizeLanguageCatalog(res.languages);
          cachedModalLanguagesSaveKey = saveKey;
          cachedModalLanguages = clean;
          setFetchedLanguages(clean);
        }
      })
      .catch(() => {
        // Silent fallback
      });
    return () => {
      cancelled = true;
    };
  }, [open, languagesCatalog.length, saveKey]);

  const effectiveLanguages = useMemo(
    () =>
      languagesCatalog.length > 0
        ? normalizeLanguageCatalog(languagesCatalog)
        : fetchedLanguages,
    [languagesCatalog, fetchedLanguages]
  );

  const selectedNationValue = useMemo(() => {
    const trimmed = draft.nationality.trim();
    if (!trimmed) return "";
    const match = nationsCatalog.find(
      (n) => n.name.toLowerCase() === trimmed.toLowerCase()
    );
    return match ? match.name : draft.nationality;
  }, [nationsCatalog, draft.nationality]);

  const selectedLanguageValue = useMemo(() => {
    const trimmed = draft.language.trim();
    if (!trimmed) return "";
    const match = effectiveLanguages.find(
      (l) => l.name.toLowerCase() === trimmed.toLowerCase()
    );
    return match ? match.name : draft.language;
  }, [effectiveLanguages, draft.language]);

  const nationOptions = useMemo<AppSelectOption[]>(() => {
    const current = selectedNationValue.trim();
    const opts: AppSelectOption[] = [
      {
        value: "",
        label: "Tất cả quốc tịch",
        triggerLabel: <span className="ink-muted">Tất cả quốc tịch</span>,
      },
    ];
    if (
      current &&
      !nationsCatalog.some((n) => n.name === selectedNationValue)
    ) {
      opts.push({ value: selectedNationValue, label: current });
    }
    for (const n of nationsCatalog) {
      opts.push({
        value: n.name,
        label: n.name,
        searchText: `${n.name} ${n.shortName ?? ""} ${n.threeLetter ?? ""}`,
        hint: n.threeLetter || undefined,
      });
    }
    return opts;
  }, [nationsCatalog, selectedNationValue]);

  const languageOptions = useMemo<AppSelectOption[]>(() => {
    const current = selectedLanguageValue.trim();
    const opts: AppSelectOption[] = [
      {
        value: "",
        label: "Tất cả ngôn ngữ",
        triggerLabel: <span className="ink-muted">Tất cả ngôn ngữ</span>,
      },
    ];
    if (
      current &&
      !effectiveLanguages.some((l) => l.name === selectedLanguageValue)
    ) {
      opts.push({ value: selectedLanguageValue, label: current });
    }
    for (const l of effectiveLanguages) {
      opts.push({ value: l.name, label: l.name });
    }
    return opts;
  }, [effectiveLanguages, selectedLanguageValue]);

  const attrValueMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const rule of draft.attrRules) {
      map.set(rule.attrKey, rule.min);
    }
    return map;
  }, [draft.attrRules]);

  const { pitchCodes, extraTokens } = useMemo(
    () => parsePositionTokens(draft.position),
    [draft.position]
  );

  const filteredAttrGroups = useMemo(() => {
    const needle = attrSearch.trim();
    return ATTR_GROUPS.map((grp) => ({
      ...grp,
      items: SCOUT_ATTR_OPTIONS.filter((opt) => {
        if (opt.category !== grp.category) return false;
        if (!needle) return true;
        return matchesQuery(
          `${opt.label} ${opt.enLabel} ${opt.aliases.join(" ")}`,
          needle
        );
      }),
    })).filter((grp) => grp.items.length > 0);
  }, [attrSearch]);

  const totalActiveCount = useMemo(
    () =>
      countAllActiveUnifiedFilters(draft) + (draftQuery.trim() ? 1 : 0),
    [draft, draftQuery]
  );

  const hiddenContractCount = useMemo(() => {
    let n = 0;
    if (parseOptionalBound(draft.minConsistency, 1, 20) !== undefined) n += 1;
    if (parseOptionalBound(draft.minImportantMatches, 1, 20) !== undefined)
      n += 1;
    if (parseOptionalBound(draft.minProfessionalism, 1, 20) !== undefined)
      n += 1;
    if (parseOptionalBound(draft.maxInjuryProneness, 1, 20) !== undefined)
      n += 1;
    if (draft.freeAgent) n += 1;
    if (parseOptionalBound(draft.contractExpiringMonths, 1, 60) !== undefined)
      n += 1;
    if (parseOptionalBound(draft.maxWage, 1, 50_000_000) !== undefined) n += 1;
    if (draft.language.trim()) n += 1;
    if (draft.club.trim()) n += 1;
    if (draft.injuredOnly) n += 1;
    return n;
  }, [draft]);

  const handleApply = () => {
    onApply(normalizeUnifiedFilters(draft), draftQuery.trim());
    onClose();
  };

  const hasStaffPlayerConflict =
    draft.role === "staff" &&
    Boolean(
      draft.position.trim() ||
        draft.attrRules.length > 0 ||
        parseOptionalBound(draft.minConsistency, 1, 20) !== undefined ||
        parseOptionalBound(draft.minImportantMatches, 1, 20) !== undefined ||
        parseOptionalBound(draft.maxInjuryProneness, 1, 20) !== undefined
    );

  const atAttrCap = draft.attrRules.length >= MAX_BRIDGE_ATTR_FILTERS;

  // Keyboard shortcuts: Escape closes, Ctrl+Enter applies (safe with IME & open AppSelect)
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
        if (document.querySelector('[role="listbox"]')) return;
        e.preventDefault();
        onApply(normalizeUnifiedFilters(draft), draftQuery.trim());
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose, onApply, draft, draftQuery]);

  if (!open) return null;

  const patch = <K extends keyof UnifiedScoutFilters>(
    key: K,
    value: UnifiedScoutFilters[K]
  ) => {
    setDraft((prev) => ({ ...prev, [key]: value }));
  };

  const setAttrMinValue = (attrKey: string, rawVal: string) => {
    const digits = sanitizeDigits(rawVal, 2);
    setDraft((prev) => {
      const exists = prev.attrRules.some((r) => r.attrKey === attrKey);
      const rest = prev.attrRules.filter((r) => r.attrKey !== attrKey);
      if (!digits) {
        return { ...prev, attrRules: rest };
      }
      const parsed = parseInt(digits, 10);
      if (!Number.isFinite(parsed) || parsed <= 0) {
        return { ...prev, attrRules: rest };
      }
      if (!exists && prev.attrRules.length >= MAX_BRIDGE_ATTR_FILTERS) {
        return prev;
      }
      const n = Math.max(1, Math.min(20, parsed));
      return { ...prev, attrRules: [...rest, { attrKey, min: n }] };
    });
  };

  const handleResetDraft = () => {
    setDraft(cloneUnifiedFilters(EMPTY_UNIFIED_FILTERS));
    setDraftQuery("");
  };

  const accent =
    typeof document !== "undefined"
      ? document.querySelector("[data-accent]")?.getAttribute("data-accent") ??
        "emerald"
      : "emerald";

  return createPortal(
    <div
      data-accent={accent}
      role="dialog"
      aria-modal="true"
      aria-label="Bộ lọc chi tiết Genie Scout FM27"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[55] flex items-center justify-center p-3 sm:p-5 bg-black/60 backdrop-blur-sm"
    >
      <div
        className="surface-modal rounded-2xl w-full max-w-4xl max-h-[88vh] flex flex-col overflow-hidden animate-enter"
      >
        {/* Top Header */}
        <div className="px-5 pt-4 pb-3 flex flex-wrap items-center justify-between gap-3 surface-elevated">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-accent-soft text-accent flex items-center justify-center shrink-0">
              <SlidersHorizontal className="w-4.5 h-4.5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="text-[15px] font-bold ink-primary leading-tight">
                  Bộ lọc chi tiết Genie Scout
                </h2>
                {totalActiveCount > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-accent-soft text-accent text-[10.5px] font-bold tabular-nums">
                    {totalActiveCount} đang bật
                  </span>
                )}
              </div>
              <p className="text-[11px] ink-muted truncate mt-0.5">
                Một bộ lọc thống nhất duy nhất — mọi tiêu chí đều đồng bộ 100% với thanh tìm kiếm &amp; RAM FM27
              </p>
            </div>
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

        {/* 3 Crisp Functional Tabs */}
        <div
          role="tablist"
          aria-label="Nhóm bộ lọc chi tiết"
          className="px-5 py-2.5 surface-card flex flex-wrap items-center gap-1.5"
        >
          {(
            [
              {
                id: "overview" as const,
                label: "Tổng quan & Sân vị trí",
                badge: pitchCodes.length > 0 ? `${pitchCodes.length} VT` : null,
              },
              {
                id: "attributes" as const,
                label: "Chỉ số RAM (27)",
                badge:
                  draft.attrRules.length > 0
                    ? String(draft.attrRules.length)
                    : null,
              },
              {
                id: "hidden_contract" as const,
                label: "Chỉ số ẩn, HĐ & Sau quét",
                badge:
                  hiddenContractCount > 0 ? String(hiddenContractCount) : null,
              },
            ] as const
          ).map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-xl text-[12px] font-semibold transition cursor-pointer ${
                  active
                    ? "bg-accent text-[var(--accent-fg)]"
                    : "surface-well ink-secondary hover:ink-primary"
                }`}
              >
                <span>{tab.label}</span>
                {tab.badge && (
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold leading-none tabular-nums ${
                      active
                        ? "bg-black/20 text-current"
                        : "bg-accent-soft text-accent"
                    }`}
                  >
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Scrollable Content Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {hasStaffPlayerConflict && (
            <div
              className={`rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[11.5px] ${
                dark
                  ? "bg-amber-500/15 text-amber-200"
                  : "bg-amber-500/14 text-amber-800"
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>
                  Đang chọn <strong>HLV / Nhân sự</strong> kèm tiêu chí chỉ dành cho cầu thủ (Vị trí / Chỉ số cầu thủ) — kết quả có thể bằng 0.
                </span>
              </div>
              <button
                type="button"
                onClick={() =>
                  setDraft((prev) => ({
                    ...prev,
                    position: "",
                    attrRules: [],
                    minConsistency: "",
                    minImportantMatches: "",
                    maxInjuryProneness: "",
                  }))
                }
                className="h-7 px-2.5 rounded-lg bg-amber-500/25 font-semibold cursor-pointer hover:bg-amber-500/35 whitespace-nowrap"
              >
                Gỡ lọc cầu thủ
              </button>
            </div>
          )}

          {activeTab === "overview" && (
            <div className="grid grid-cols-1 lg:grid-cols-[1.1fr_0.9fr] gap-4">
              {/* Left Column: Core Criteria */}
              <div className="space-y-3.5">
                <div className="surface-card rounded-xl p-3.5 space-y-3">
                  <h3 className="text-[11px] font-bold uppercase tracking-wider ink-secondary">
                    Phân loại &amp; Nhận diện
                  </h3>

                  <div className="space-y-1">
                    <label className="text-[11px] ink-muted">Tên hoặc UID</label>
                    <input
                      type="text"
                      value={draftQuery}
                      onChange={(e) => setDraftQuery(e.target.value)}
                      placeholder="VD: Yamal, Haaland, 2000123..."
                      className="w-full h-8 px-2.5 rounded-lg surface-well text-[12px] ink-primary outline-none placeholder:text-[var(--ink-muted)]"
                    />
                  </div>

                  {/* Role */}
                  <div className="space-y-1">
                    <span className="text-[11px] ink-muted block">Nhóm nhân sự</span>
                    <div className="surface-well inline-flex flex-wrap p-0.5 rounded-lg gap-0.5 w-full">
                      {(
                        [
                          { id: "", label: "Tất cả" },
                          { id: "player", label: "Cầu thủ" },
                          { id: "staff", label: "HLV / Nhân sự" },
                          { id: "gk", label: "Thủ môn (GK)" },
                        ] as Array<{ id: UnifiedScoutRole; label: string }>
                      ).map((opt) => {
                        const active = draft.role === opt.id;
                        return (
                          <button
                            key={opt.id || "all"}
                            type="button"
                            aria-pressed={active}
                            onClick={() => patch("role", opt.id)}
                            className={`flex-1 h-7.5 px-2.5 rounded-[7px] text-[11.5px] font-semibold transition cursor-pointer whitespace-nowrap ${
                              active
                                ? "bg-accent text-[var(--accent-fg)]"
                                : "ink-secondary hover:ink-primary"
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Gender + Newgen Row */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div className="space-y-1">
                      <span className="text-[11px] ink-muted block">Giới tính</span>
                      <div className="surface-well inline-flex p-0.5 rounded-lg gap-0.5 w-full">
                        {(
                          [
                            { id: "all", label: "Nam & Nữ" },
                            { id: "male", label: "Nam" },
                            { id: "female", label: "Nữ" },
                          ] as Array<{ id: UnifiedScoutGender; label: string }>
                        ).map((g) => {
                          const active = draft.gender === g.id;
                          return (
                            <button
                              key={g.id}
                              type="button"
                              aria-pressed={active}
                              onClick={() => patch("gender", g.id)}
                              className={`flex-1 h-7.5 px-2 rounded-[7px] text-[11px] font-semibold transition cursor-pointer ${
                                active
                                  ? g.id === "female"
                                    ? getWomenBadgeClass(dark)
                                    : "surface-card ink-primary"
                                  : "ink-secondary hover:ink-primary"
                              }`}
                            >
                              {g.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="space-y-1">
                      <span className="text-[11px] ink-muted block">Newgen (Cầu thủ trẻ tạo mới)</span>
                      <div className="surface-well inline-flex p-0.5 rounded-lg gap-0.5 w-full">
                        {(
                          [
                            { id: "all", label: "Tất cả" },
                            { id: "only", label: "Chỉ Newgen" },
                            { id: "exclude", label: "Trừ Newgen" },
                          ] as Array<{ id: UnifiedNewgenMode; label: string }>
                        ).map((ng) => {
                          const active = draft.newgen === ng.id;
                          return (
                            <button
                              key={ng.id}
                              type="button"
                              aria-pressed={active}
                              onClick={() => patch("newgen", ng.id)}
                              className={`flex-1 h-7.5 px-2 rounded-[7px] text-[11px] font-semibold transition cursor-pointer whitespace-nowrap ${
                                active
                                  ? ng.id === "only"
                                    ? "bg-accent-soft text-accent"
                                    : ng.id === "exclude"
                                    ? dark
                                      ? "bg-rose-500/18 text-rose-300"
                                      : "bg-rose-500/14 text-rose-700"
                                    : "surface-card ink-primary"
                                  : "ink-secondary hover:ink-primary"
                              }`}
                            >
                              {ng.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Ability & Nationality */}
                <div className="surface-card rounded-xl p-3.5 space-y-2.5">
                  <h3 className="text-[11px] font-bold uppercase tracking-wider ink-secondary">
                    Tuổi, Năng lực &amp; Quốc tịch
                  </h3>

                  <RangePairInput
                    label="Tuổi (14–65)"
                    minValue={draft.minAge}
                    maxValue={draft.maxAge}
                    onMinChange={(v) => patch("minAge", v)}
                    onMaxChange={(v) => patch("maxAge", v)}
                    minPlaceholder="15"
                    maxPlaceholder="21"
                    maxDigits={2}
                  />
                  <RangePairInput
                    label="Chỉ số hiện tại (CA)"
                    minValue={draft.minCa}
                    maxValue={draft.maxCa}
                    onMinChange={(v) => patch("minCa", v)}
                    onMaxChange={(v) => patch("maxCa", v)}
                    minPlaceholder="120"
                    maxPlaceholder="200"
                  />
                  <RangePairInput
                    label="Tiềm năng (PA)"
                    minValue={draft.minPa}
                    maxValue={draft.maxPa}
                    onMinChange={(v) => patch("minPa", v)}
                    onMaxChange={(v) => patch("maxPa", v)}
                    minPlaceholder="155"
                    maxPlaceholder="200"
                  />

                  <div className="grid grid-cols-[1fr_158px] items-center gap-2 pt-0.5">
                    <span className="text-[12px] font-medium ink-secondary">
                      Dư địa phát triển (PA − CA ≥)
                    </span>
                      <input
                        type="text"
                        inputMode="numeric"
                        aria-label="Dư địa phát triển PA trừ CA tối thiểu"
                        value={draft.minGap}
                        onChange={(e) =>
                          patch("minGap", sanitizeDigits(e.target.value, 3))
                        }
                        placeholder="VD: 25"
                        className="h-8 w-full px-2.5 rounded-lg surface-well text-[12px] font-semibold ink-primary text-right tabular-nums outline-none placeholder:text-[var(--ink-muted)] placeholder:opacity-60"
                      />
                    </div>

                    <div className="space-y-1 pt-1">
                      <label className="text-[11px] ink-muted block">Quốc tịch</label>
                      {nationsCatalog.length > 0 ? (
                        <AppSelect
                          value={selectedNationValue}
                          onChange={(v) => patch("nationality", v)}
                          options={nationOptions}
                          searchable
                          searchPlaceholder="Tìm quốc gia (Brazil, Vietnam, France)..."
                          emptyText="Không thấy quốc gia phù hợp"
                          aria-label="Quốc tịch"
                          className="w-full h-8 px-2.5 rounded-lg surface-well text-[12px] font-medium ink-primary outline-none"
                        />
                      ) : (
                        <input
                          type="text"
                          aria-label="Quốc tịch"
                          value={draft.nationality}
                          onChange={(e) => patch("nationality", e.target.value)}
                          placeholder="VD: Brazil, Spain, Vietnam..."
                          className="w-full h-8 px-2.5 rounded-lg surface-well text-[12px] ink-primary outline-none placeholder:text-[var(--ink-muted)]"
                        />
                      )}
                    </div>
                </div>
              </div>

              {/* Right Column: Interactive 14-Position Mini-Pitch */}
              <div className="surface-card rounded-xl p-3.5 flex flex-col justify-between space-y-2.5">
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-[11px] font-bold uppercase tracking-wider ink-secondary">
                      Sân vị trí trực quan ({pitchCodes.length}/14)
                    </h3>
                    {draft.position.trim() && (
                      <button
                        type="button"
                        onClick={() => patch("position", "")}
                        className="text-[11px] font-semibold text-accent hover:underline cursor-pointer"
                      >
                        Bỏ chọn hết
                      </button>
                    )}
                  </div>

                  {/* Quick Line Selection */}
                  <div className="flex flex-wrap items-center gap-1">
                    {POSITION_LINE_PRESETS.map((line) => {
                      const allSelected = line.codes.every((c) =>
                        pitchCodes.includes(c)
                      );
                      return (
                        <button
                          key={line.label}
                          type="button"
                          aria-pressed={allSelected}
                          onClick={() => {
                            const next = allSelected
                              ? pitchCodes.filter((c) => !line.codes.includes(c))
                              : Array.from(new Set([...pitchCodes, ...line.codes]));
                            patch(
                              "position",
                              setPitchPositionsInString(draft.position, next)
                            );
                          }}
                          className={`h-6.5 px-2.5 rounded-full text-[10.5px] font-semibold transition cursor-pointer ${
                            allSelected
                              ? "bg-accent-soft text-accent"
                              : "surface-well ink-secondary hover:ink-primary"
                          }`}
                        >
                          {line.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Stadium Turf Mini-Pitch */}
                <div
                  className="relative w-full h-[276px] rounded-xl overflow-hidden select-none"
                  style={{
                    background:
                      "radial-gradient(125% 85% at 50% 0%, #1d4e38 0%, #133627 52%, #0b2219 100%)",
                    boxShadow: dark
                      ? "0 12px 28px -12px rgba(0,0,0,0.68), inset 0 1px 0 rgba(255,255,255,0.08)"
                      : "0 12px 26px -12px rgba(10,38,25,0.28), inset 0 1px 0 rgba(255,255,255,0.16)",
                  }}
                >
                  <div
                    className="absolute inset-0 pointer-events-none"
                    style={{
                      background:
                        "repeating-linear-gradient(180deg, rgba(255,255,255,0.04) 0px, rgba(255,255,255,0.04) 24px, rgba(0,0,0,0.03) 24px, rgba(0,0,0,0.03) 48px)",
                    }}
                  />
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

                  {MINI_PITCH_NODES.map((node) => {
                    const selected = pitchCodes.includes(node.code);
                    return (
                      <button
                        key={node.code}
                        type="button"
                        aria-pressed={selected}
                        title={node.label}
                        onClick={() =>
                          patch(
                            "position",
                            togglePitchPositionInString(draft.position, node.code)
                          )
                        }
                        style={{
                          left: `${node.x}%`,
                          top: `${node.y}%`,
                          transform: "translate(-50%, -50%)",
                        }}
                        className={`absolute h-7 min-w-[40px] px-2 rounded-full text-[10.5px] font-extrabold tracking-wide transition cursor-pointer flex items-center justify-center ${
                          selected
                            ? "bg-accent text-[var(--accent-fg)] shadow-[0_0_0_3px_rgba(255,255,255,0.22)] scale-105"
                            : "bg-black/55 text-white/85 hover:bg-black/75 hover:text-white"
                        }`}
                      >
                        {node.code}
                      </button>
                    );
                  })}
                </div>

                {/* Live synced position input */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[10.5px] ink-muted">
                    <span>Chuỗi vị trí gửi sang FM27 RAM</span>
                    {extraTokens.length > 0 && (
                      <span className="text-accent font-semibold">
                        +{extraTokens.join(", ")}
                      </span>
                    )}
                  </div>
                  <input
                    type="text"
                    aria-label="Chuỗi vị trí cầu thủ"
                    value={draft.position}
                    onChange={(e) => patch("position", e.target.value)}
                    placeholder="VD: ST, AMC, DL, DC (khớp bất kỳ vị trí đã chọn)"
                    className="w-full h-8 px-2.5 rounded-lg surface-well text-[12px] font-semibold ink-primary outline-none placeholder:text-[var(--ink-muted)] placeholder:opacity-60"
                  />
                </div>
              </div>
            </div>
          )}

          {activeTab === "attributes" && (
            <div className="space-y-3.5">
              {/* Attribute Search & Clear Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="surface-well flex items-center gap-2 flex-1 min-w-[220px] h-9 px-3 rounded-xl">
                  <Search className="w-3.5 h-3.5 ink-muted shrink-0" />
                  <input
                    type="text"
                    value={attrSearch}
                    onChange={(e) => setAttrSearch(e.target.value)}
                    placeholder="Tìm nhanh chỉ số: Tốc độ, Pace, Dứt điểm, Bật nhảy, Phản xạ..."
                    className="flex-1 bg-transparent outline-none text-[12px] ink-primary placeholder:text-[var(--ink-muted)]"
                  />
                  {attrSearch && (
                    <button
                      type="button"
                      onClick={() => setAttrSearch("")}
                      className="p-0.5 rounded btn-ghost cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>

                <span
                  className={`h-9 px-3 rounded-xl inline-flex items-center text-[11px] font-semibold tabular-nums whitespace-nowrap ${
                    atAttrCap
                      ? dark
                        ? "bg-amber-500/18 text-amber-200"
                        : "bg-amber-500/14 text-amber-800"
                      : "surface-well ink-secondary"
                  }`}
                >
                  {draft.attrRules.length}/{MAX_BRIDGE_ATTR_FILTERS} chỉ số RAM
                </span>

                {draft.attrRules.length > 0 && (
                  <button
                    type="button"
                    onClick={() => patch("attrRules", [])}
                    className="btn-tonal h-9 px-3 rounded-xl text-[11.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Xóa {draft.attrRules.length} chỉ số
                  </button>
                )}
              </div>

              {atAttrCap && (
                <div
                  className={`rounded-xl px-3.5 py-2 text-[11.5px] flex items-center gap-2 ${
                    dark
                      ? "bg-amber-500/15 text-amber-200"
                      : "bg-amber-500/14 text-amber-800"
                  }`}
                >
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    Đã đạt giới hạn tối đa {MAX_BRIDGE_ATTR_FILTERS} chỉ số RAM trong một lần quét FM27 — bỏ bớt một chỉ số nếu muốn thêm chỉ số khác.
                  </span>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {filteredAttrGroups.map((grp) => (
                  <div
                    key={grp.category}
                    className="surface-card rounded-xl p-3.5 space-y-2"
                  >
                    <h4 className="text-[11px] font-bold uppercase tracking-wider ink-secondary">
                      {grp.label}
                    </h4>
                    <div className="space-y-1.5">
                      {grp.items.map((opt) => {
                        const val = attrValueMap.get(opt.key);
                        const hasVal = val !== undefined;
                        return (
                          <div
                            key={opt.key}
                            className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg transition ${
                              hasVal ? "bg-accent-soft" : "surface-well"
                            }`}
                          >
                            <div className="min-w-0">
                              <div
                                className={`text-[12px] font-semibold truncate ${
                                  hasVal ? "text-accent" : "ink-primary"
                                }`}
                              >
                                {opt.label}
                              </div>
                              <div className="text-[10px] ink-muted truncate">
                                {opt.enLabel}
                              </div>
                            </div>

                            <div className="flex items-center gap-1 shrink-0">
                              {[14, 16].map((preset) => {
                                const disabledByCap = atAttrCap && !hasVal;
                                return (
                                  <button
                                    key={preset}
                                    type="button"
                                    aria-pressed={val === preset}
                                    disabled={disabledByCap}
                                    onClick={() =>
                                      setAttrMinValue(
                                        opt.key,
                                        val === preset ? "" : String(preset)
                                      )
                                    }
                                    className={`h-6 px-1.5 rounded-md text-[10px] font-bold tabular-nums cursor-pointer transition disabled:opacity-40 disabled:cursor-not-allowed ${
                                      val === preset
                                        ? "bg-accent text-[var(--accent-fg)]"
                                        : "surface-card ink-muted hover:ink-primary"
                                    }`}
                                  >
                                    ≥{preset}
                                  </button>
                                );
                              })}

                              <div className="surface-well flex items-center gap-1 h-7 px-2 rounded-lg">
                                <span className="text-[10.5px] font-bold ink-muted">
                                  ≥
                                </span>
                                <input
                                  type="text"
                                  inputMode="numeric"
                                  disabled={atAttrCap && !hasVal}
                                  value={val !== undefined ? String(val) : ""}
                                  placeholder="—"
                                  onChange={(e) =>
                                    setAttrMinValue(opt.key, e.target.value)
                                  }
                                  aria-label={`${opt.label} tối thiểu`}
                                  className="w-7 bg-transparent outline-none text-[12px] font-bold tabular-nums text-right ink-primary placeholder:text-[var(--ink-muted)] disabled:opacity-40"
                                />
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeTab === "hidden_contract" && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Left: Hidden Attributes (Server RAM Turbo) */}
              <div className="surface-card rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-[11px] font-bold uppercase tracking-wider ink-secondary inline-flex items-center gap-1.5">
                    <Shield className="w-3.5 h-3.5 text-accent" />
                    Chỉ số ẩn (Quét trực tiếp RAM FM27)
                  </h3>
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-accent-soft text-accent">
                    1–20
                  </span>
                </div>

                <div className="space-y-2">
                  {(
                    [
                      {
                        key: "minConsistency",
                        label: "Ổn định (Consistency)",
                        op: "≥",
                        placeholder: "14",
                      },
                      {
                        key: "minImportantMatches",
                        label: "Trận đấu lớn (Important Matches)",
                        op: "≥",
                        placeholder: "14",
                      },
                      {
                        key: "minProfessionalism",
                        label: "Chuyên nghiệp (Professionalism)",
                        op: "≥",
                        placeholder: "15",
                      },
                      {
                        key: "maxInjuryProneness",
                        label: "Dễ chấn thương (Injury Proneness)",
                        op: "≤",
                        placeholder: "8",
                      },
                    ] as const
                  ).map((item) => (
                    <div
                      key={item.key}
                      className={`flex items-center justify-between gap-3 px-2.5 py-1.5 rounded-lg transition ${
                        parseOptionalBound(draft[item.key], 1, 20) !== undefined
                          ? "bg-accent-soft"
                          : "surface-well"
                      }`}
                    >
                      <span className="text-[12px] font-medium ink-primary">
                        {item.label}
                      </span>
                      <div className="surface-card flex items-center gap-1.5 h-7.5 px-2.5 rounded-lg shrink-0">
                        <span className="text-[11px] font-bold ink-muted">
                          {item.op}
                        </span>
                        <input
                          type="text"
                          inputMode="numeric"
                          aria-label={item.label}
                          value={draft[item.key]}
                          placeholder={item.placeholder}
                          onChange={(e) =>
                            patch(item.key, sanitizeDigits(e.target.value, 2))
                          }
                          className="w-8 bg-transparent outline-none text-[12px] font-bold tabular-nums text-right ink-primary placeholder:text-[var(--ink-muted)] placeholder:opacity-55"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Right: Contract + Post-Scan Instant Filters */}
              <div className="space-y-4">
                <div className="surface-card rounded-xl p-4 space-y-3">
                  <h3 className="text-[11px] font-bold uppercase tracking-wider ink-secondary">
                    Hợp đồng &amp; Lương (Quét trực tiếp RAM FM27)
                  </h3>

                  <button
                    type="button"
                    onClick={() => patch("freeAgent", !draft.freeAgent)}
                    aria-pressed={draft.freeAgent}
                    className={`w-full h-9 px-3 rounded-xl flex items-center justify-between text-[12px] font-semibold transition cursor-pointer ${
                      draft.freeAgent
                        ? "bg-accent-soft text-accent"
                        : "surface-well ink-secondary hover:ink-primary"
                    }`}
                  >
                    <span>Chỉ cầu thủ Tự do (Free Agent — chưa có CLB)</span>
                    <span
                      className={`w-4 h-4 rounded flex items-center justify-center ${
                        draft.freeAgent
                          ? "bg-accent text-[var(--accent-fg)]"
                          : "surface-card"
                      }`}
                    >
                      {draft.freeAgent && <Check className="w-3 h-3 stroke-[3]" />}
                    </span>
                  </button>

                  <div className="space-y-1.5">
                    <span className="text-[11px] ink-muted block">
                      Hạn hợp đồng còn tối đa
                    </span>
                    <div className="flex flex-wrap items-center gap-1">
                      {EXPIRY_PRESETS.map((opt) => {
                        const active =
                          draft.contractExpiringMonths.trim() === opt.value;
                        return (
                          <button
                            key={opt.value || "any"}
                            type="button"
                            aria-pressed={active}
                            onClick={() =>
                              patch("contractExpiringMonths", opt.value)
                            }
                            className={`h-7 px-2.5 rounded-lg text-[11px] font-semibold transition cursor-pointer ${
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

                  <div className="space-y-1">
                    <span className="text-[11px] ink-muted block">
                      Lương tối đa mỗi tuần ({currencySymbol})
                    </span>
                    <div className="surface-well flex items-center gap-1.5 h-8.5 px-2.5 rounded-lg">
                      <span className="text-[11.5px] font-semibold ink-muted">
                        ≤ {currencySymbol}
                      </span>
                      <MoneyInput
                        value={draft.maxWage}
                        maxDigits={8}
                        aria-label="Lương tối đa mỗi tuần"
                        onValueChange={(raw) => patch("maxWage", raw)}
                        placeholder="VD: 50,000"
                        className="flex-1 bg-transparent outline-none text-[12px] font-semibold tabular-nums ink-primary placeholder:text-[var(--ink-muted)]"
                      />
                    </div>
                  </div>
                </div>

                {/* Post-scan verified filters */}
                <div className="surface-card rounded-xl p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-[11px] font-bold uppercase tracking-wider ink-secondary inline-flex items-center gap-1.5">
                      <Filter className="w-3.5 h-3.5 text-accent" />
                      Lọc bổ sung sau quét
                    </h3>
                    <span className="text-[10px] ink-muted">
                      Tự động mở rộng 150 ứng viên
                    </span>
                  </div>

                  <p className="text-[10.5px] ink-muted leading-snug">
                    Mẹo: Khi lọc theo Ngôn ngữ hoặc CLB, hãy kết hợp thêm Quốc tịch / Tuổi / CA để thu hẹp nhóm 150 ứng viên từ RAM.
                  </p>

                  <div className="space-y-1">
                    <label className="text-[11px] ink-muted inline-flex items-center gap-1">
                      <Languages className="w-3 h-3 text-accent" />
                      <span>Ngôn ngữ nói (RAM &lt;5ms)</span>
                    </label>
                    {effectiveLanguages.length > 0 ? (
                      <AppSelect
                        value={selectedLanguageValue}
                        onChange={(v) => patch("language", v)}
                        options={languageOptions}
                        searchable
                        searchPlaceholder="Tìm ngôn ngữ (Vietnamese, English, Spanish)..."
                        emptyText="Không thấy ngôn ngữ phù hợp"
                        aria-label="Ngôn ngữ nói"
                        className="w-full h-8 px-2.5 rounded-lg surface-well text-[12px] font-medium ink-primary outline-none"
                      />
                    ) : (
                      <input
                        type="text"
                        aria-label="Ngôn ngữ nói"
                        value={draft.language}
                        onChange={(e) => patch("language", e.target.value)}
                        placeholder="VD: Vietnamese, English, Spanish..."
                        className="w-full h-8 px-2.5 rounded-lg surface-well text-[12px] ink-primary outline-none placeholder:text-[var(--ink-muted)]"
                      />
                    )}
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] ink-muted block">
                      Câu lạc bộ hiện tại
                    </label>
                    <input
                      type="text"
                      aria-label="Câu lạc bộ hiện tại"
                      value={draft.club}
                      onChange={(e) => patch("club", e.target.value)}
                      placeholder="VD: Ajax, Benfica, Real Madrid..."
                      className="w-full h-8 px-2.5 rounded-lg surface-well text-[12px] ink-primary outline-none placeholder:text-[var(--ink-muted)]"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={() => patch("injuredOnly", !draft.injuredOnly)}
                    aria-pressed={draft.injuredOnly}
                    className={`w-full h-8.5 px-3 rounded-xl flex items-center justify-between text-[12px] font-semibold transition cursor-pointer ${
                      draft.injuredOnly
                        ? dark
                          ? "bg-rose-500/18 text-rose-300"
                          : "bg-rose-500/14 text-rose-700"
                        : "surface-well ink-secondary hover:ink-primary"
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <HeartPulse className="w-3.5 h-3.5" />
                      Chỉ cầu thủ đang chấn thương
                    </span>
                    <span
                      className={`w-4 h-4 rounded flex items-center justify-center ${
                        draft.injuredOnly
                          ? "bg-rose-500 text-white"
                          : "surface-card"
                      }`}
                    >
                      {draft.injuredOnly && (
                        <Check className="w-3 h-3 stroke-[3]" />
                      )}
                    </span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 surface-elevated flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={handleResetDraft}
            disabled={totalActiveCount === 0}
            className="inline-flex items-center gap-1.5 h-8.5 px-3 rounded-xl btn-ghost text-[12px] font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Đặt lại form</span>
          </button>

          <div className="flex items-center gap-2">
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
              <Sparkles className="w-3.5 h-3.5" />
              <span>Áp dụng &amp; Quét FM27</span>
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
