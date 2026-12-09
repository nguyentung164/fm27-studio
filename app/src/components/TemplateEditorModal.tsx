import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronRight,
  Eraser,
  Loader2,
  MapPin,
  Plus,
  Save,
  Search,
  Shield,
  SlidersHorizontal,
  Sparkles,
  UserCheck,
  X,
} from "lucide-react";
import type { EntityResponse, GlobalSearchResult } from "../types";
import {
  COMMON_PLAYER_TRAITS,
  TEMPLATE_ATTR_GROUPS,
  TEMPLATE_POSITIONS,
  computeRecommendedCa,
  createBlankPlayerTemplate,
  extractTemplateFromEntity,
  getAttrInputTierClass,
  getPositionNodeTierClass,
  type PlayerTemplate,
  type TemplateAttrSpec,
} from "../utils/playerTemplates";
import { matchesQuery, normalizeSearch } from "../utils/text";

export interface TemplateEditorModalProps {
  open: boolean;
  dark: boolean;
  initialTemplate?: PlayerTemplate | null;
  onClose: () => void;
  onSave: (template: PlayerTemplate) => void;
  onSearchPlayers?: (query: string) => Promise<GlobalSearchResult[]>;
  onLoadPlayerEntity?: (
    refKey: string,
    uid?: number,
    name?: string
  ) => Promise<EntityResponse | null>;
}

type EditorTab = "attributes" | "positions_traits";

function clampAttrInput(raw: string): number {
  const trimmed = raw.trim();
  if (!trimmed) return 0;
  const parsed = parseInt(trimmed, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return 0;
  return Math.min(20, parsed);
}

function clampAbilityInput(raw: string, fallback = 1): number {
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  const parsed = parseInt(trimmed, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(1, Math.min(200, parsed));
}

export const TemplateEditorModal: React.FC<TemplateEditorModalProps> = ({
  open,
  dark,
  initialTemplate,
  onClose,
  onSave,
  onSearchPlayers,
  onLoadPlayerEntity,
}) => {
  const [draftId, setDraftId] = useState("");
  const [name, setName] = useState("");
  const [isGoalkeeper, setIsGoalkeeper] = useState(false);
  const [ca, setCa] = useState(140);
  const [pa, setPa] = useState(170);
  const [syncCaToRca, setSyncCaToRca] = useState(true);
  const [attributes, setAttributes] = useState<Record<string, number>>({});
  const [positions, setPositions] = useState<Record<string, number>>({});
  const [traits, setTraits] = useState<string[]>([]);
  const [sourcePlayerName, setSourcePlayerName] = useState<string | undefined>(
    undefined
  );
  const [createdAt, setCreatedAt] = useState<string>("");

  const [activeTab, setActiveTab] = useState<EditorTab>("attributes");
  const [hiddenOpen, setHiddenOpen] = useState(false);
  const [selectedPosKey, setSelectedPosKey] = useState<string>("pos_mc");
  const [traitQuery, setTraitQuery] = useState("");
  const [nameError, setNameError] = useState<string | null>(null);

  // "Start from player" live search state
  const [playerQuery, setPlayerQuery] = useState("");
  const [searchResults, setSearchResults] = useState<GlobalSearchResult[]>([]);
  const [searchingPlayers, setSearchingPlayers] = useState(false);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [hydratingPlayer, setHydratingPlayer] = useState(false);
  const [hydrateError, setHydrateError] = useState<string | null>(null);

  const searchBoxRef = useRef<HTMLDivElement | null>(null);
  const searchSeqRef = useRef(0);
  const hydrateSeqRef = useRef(0);
  const posInputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  // Hydrate draft state whenever modal opens or target template changes
  useEffect(() => {
    if (!open) return;
    const base = initialTemplate
      ? {
          ...initialTemplate,
          attributes: { ...initialTemplate.attributes },
          positions: { ...initialTemplate.positions },
          traits: [...initialTemplate.traits],
        }
      : createBlankPlayerTemplate(false);

    setDraftId(base.id);
    setName(base.name);
    setIsGoalkeeper(base.isGoalkeeper);
    setCa(base.ca);
    setPa(base.pa);
    setSyncCaToRca(base.syncCaToRca);
    setAttributes(base.attributes);
    setPositions(base.positions);
    setTraits(base.traits);
    setSourcePlayerName(base.sourcePlayerName);
    setCreatedAt(base.createdAt);
    setActiveTab("attributes");
    setHiddenOpen(
      TEMPLATE_ATTR_GROUPS.hidden.some((h) => (base.attributes[h.key] ?? 0) > 0)
    );
    setSelectedPosKey(base.isGoalkeeper ? "pos_gk" : "pos_mc");
    setTraitQuery("");
    setNameError(null);
    setPlayerQuery("");
    setSearchResults([]);
    setDropdownOpen(false);
    setHydrateError(null);
    setHydratingPlayer(false);
  }, [open, initialTemplate]);

  // Escape closes modal safely (IME-safe)
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        if (dropdownOpen) {
          setDropdownOpen(false);
          return;
        }
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [open, dropdownOpen, onClose]);

  // Outside click closes player search dropdown
  useEffect(() => {
    if (!open || !dropdownOpen) return;
    const onMouseDown = (e: MouseEvent) => {
      if (
        searchBoxRef.current &&
        !searchBoxRef.current.contains(e.target as Node)
      ) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", onMouseDown);
    return () => document.removeEventListener("mousedown", onMouseDown);
  }, [open, dropdownOpen]);

  // Debounced player search for "Start from player"
  useEffect(() => {
    if (!open || !onSearchPlayers) return;
    const trimmed = playerQuery.trim();
    if (trimmed.length < 2) {
      setSearchResults([]);
      setSearchingPlayers(false);
      return;
    }

    const seq = ++searchSeqRef.current;
    setSearchingPlayers(true);
    setHydrateError(null);

    const timer = window.setTimeout(() => {
      void onSearchPlayers(trimmed)
        .then((hits) => {
          if (searchSeqRef.current !== seq) return;
          const playersOnly = (Array.isArray(hits) ? hits : []).filter(
            (h) => h.kind === "person"
          );
          setSearchResults(playersOnly.slice(0, 12));
          setDropdownOpen(true);
        })
        .catch(() => {
          if (searchSeqRef.current !== seq) return;
          setSearchResults([]);
        })
        .finally(() => {
          if (searchSeqRef.current === seq) {
            setSearchingPlayers(false);
          }
        });
    }, 240);

    return () => window.clearTimeout(timer);
  }, [open, playerQuery, onSearchPlayers]);

  // Live RCA calculation
  const liveRca = useMemo(
    () => computeRecommendedCa(attributes, positions, isGoalkeeper),
    [attributes, positions, isGoalkeeper]
  );

  // Auto-sync CA to live RCA whenever checkbox is active
  useEffect(() => {
    if (syncCaToRca) {
      setCa(liveRca);
    }
  }, [syncCaToRca, liveRca]);

  const effectiveCa = syncCaToRca ? liveRca : ca;

  const primaryColAttrs = isGoalkeeper
    ? TEMPLATE_ATTR_GROUPS.goalkeeping
    : TEMPLATE_ATTR_GROUPS.technical;

  const activeAttrCount = useMemo(() => {
    const visibleKeys = new Set<string>([
      ...primaryColAttrs.map((a) => a.key),
      ...TEMPLATE_ATTR_GROUPS.mental.map((a) => a.key),
      ...TEMPLATE_ATTR_GROUPS.physical.map((a) => a.key),
      ...TEMPLATE_ATTR_GROUPS.hidden.map((a) => a.key),
    ]);
    let count = 0;
    for (const key of visibleKeys) {
      if ((attributes[key] ?? 0) > 0) count += 1;
    }
    return count;
  }, [attributes, primaryColAttrs]);

  const totalVisibleAttrSlots =
    primaryColAttrs.length +
    TEMPLATE_ATTR_GROUPS.mental.length +
    TEMPLATE_ATTR_GROUPS.physical.length +
    TEMPLATE_ATTR_GROUPS.hidden.length;

  const activePosCount = useMemo(
    () =>
      TEMPLATE_POSITIONS.reduce(
        (acc, p) => acc + ((positions[p.ramKey] ?? 0) > 0 ? 1 : 0),
        0
      ),
    [positions]
  );

  const selectedTraitsSet = useMemo(
    () => new Set(traits.map((t) => normalizeSearch(t))),
    [traits]
  );

  const mergedTraitCatalog = useMemo(() => {
    const items: Array<{ name: string; enName: string; category: string }> =
      COMMON_PLAYER_TRAITS.map((t) => ({
        name: t.name,
        enName: t.enName,
        category: t.category,
      }));
    const existingNorms = new Set(items.map((i) => normalizeSearch(i.name)));
    for (const t of traits) {
      const norm = normalizeSearch(t);
      if (norm && !existingNorms.has(norm)) {
        existingNorms.add(norm);
        items.unshift({ name: t, enName: "", category: "Tùy chỉnh" });
      }
    }
    return items;
  }, [traits]);

  const filteredTraits = useMemo(() => {
    const q = traitQuery.trim();
    if (!q) return mergedTraitCatalog;
    return mergedTraitCatalog.filter((item) =>
      matchesQuery(`${item.name} ${item.enName} ${item.category}`, q)
    );
  }, [mergedTraitCatalog, traitQuery]);

  const canAddCustomTrait = useMemo(() => {
    const q = traitQuery.trim();
    if (q.length < 2) return false;
    const norm = normalizeSearch(q);
    return !mergedTraitCatalog.some((t) => normalizeSearch(t.name) === norm);
  }, [traitQuery, mergedTraitCatalog]);

  if (!open) return null;

  const handleSelectSourcePlayer = async (hit: GlobalSearchResult) => {
    if (!onLoadPlayerEntity) return;
    setDropdownOpen(false);
    setPlayerQuery(hit.name);
    setHydratingPlayer(true);
    setHydrateError(null);
    const seq = ++hydrateSeqRef.current;

    try {
      const entity = await onLoadPlayerEntity(hit.refKey, hit.uid, hit.name);
      if (hydrateSeqRef.current !== seq) return;
      if (!entity) {
        setHydrateError(`Không thể nạp dữ liệu cầu thủ "${hit.name}".`);
        return;
      }
      const extracted = extractTemplateFromEntity(
        entity,
        name.trim() ? name.trim() : undefined
      );
      if (!name.trim()) {
        setName(extracted.name);
      }
      setIsGoalkeeper(extracted.isGoalkeeper);
      setAttributes(extracted.attributes);
      setPositions(extracted.positions);
      setTraits(extracted.traits);
      setSourcePlayerName(extracted.sourcePlayerName ?? hit.name);
      setPa(extracted.pa);
      if (!syncCaToRca) {
        setCa(extracted.ca);
      }
      if (
        TEMPLATE_ATTR_GROUPS.hidden.some(
          (h) => (extracted.attributes[h.key] ?? 0) > 0
        )
      ) {
        setHiddenOpen(true);
      }
      setNameError(null);
    } catch {
      if (hydrateSeqRef.current !== seq) return;
      setHydrateError(`Lỗi khi tải dữ liệu từ cầu thủ "${hit.name}".`);
    } finally {
      if (hydrateSeqRef.current === seq) {
        setHydratingPlayer(false);
      }
    }
  };

  const handleAttrChange = (key: string, nextVal: number) => {
    setAttributes((prev) => {
      if (nextVal <= 0) {
        const copy = { ...prev };
        delete copy[key];
        return copy;
      }
      return { ...prev, [key]: Math.min(20, Math.max(1, Math.round(nextVal))) };
    });
  };

  const handlePositionChange = (ramKey: string, nextVal: number) => {
    setPositions((prev) => {
      if (nextVal <= 0) {
        const copy = { ...prev };
        delete copy[ramKey];
        return copy;
      }
      return {
        ...prev,
        [ramKey]: Math.min(20, Math.max(1, Math.round(nextVal))),
      };
    });
  };

  const handleQuickFillVisible = (val: number) => {
    setAttributes((prev) => {
      const next = { ...prev };
      const allVisible = [
        ...primaryColAttrs,
        ...TEMPLATE_ATTR_GROUPS.mental,
        ...TEMPLATE_ATTR_GROUPS.physical,
      ];
      for (const spec of allVisible) {
        if (val <= 0) {
          delete next[spec.key];
        } else {
          next[spec.key] = val;
        }
      }
      if (val <= 0) {
        for (const h of TEMPLATE_ATTR_GROUPS.hidden) {
          delete next[h.key];
        }
      }
      return next;
    });
  };

  const handleToggleTrait = (traitName: string) => {
    const clean = traitName.trim();
    if (!clean) return;
    const norm = normalizeSearch(clean);
    setTraits((prev) => {
      if (prev.some((t) => normalizeSearch(t) === norm)) {
        return prev.filter((t) => normalizeSearch(t) !== norm);
      }
      return [...prev, clean];
    });
  };

  const handleAddCustomTrait = () => {
    const clean = traitQuery.trim();
    if (!clean) return;
    handleToggleTrait(clean);
    setTraitQuery("");
  };

  const handleRoleSwitch = (nextGk: boolean) => {
    setIsGoalkeeper(nextGk);
    if (nextGk && (positions.pos_gk ?? 0) === 0) {
      setPositions((prev) => ({ ...prev, pos_gk: 20 }));
      setSelectedPosKey("pos_gk");
    }
  };

  const handleSubmitSave = () => {
    const cleanName = name.trim();
    if (!cleanName) {
      setNameError("Vui lòng nhập tên mẫu cầu thủ trước khi lưu.");
      return;
    }
    const nowIso = new Date().toISOString();
    const cleanAttrs: Record<string, number> = {};
    for (const [k, v] of Object.entries(attributes)) {
      if (Number.isFinite(v) && v > 0) {
        cleanAttrs[k] = Math.min(20, Math.max(1, Math.round(v)));
      }
    }
    const cleanPos: Record<string, number> = {};
    for (const [k, v] of Object.entries(positions)) {
      if (Number.isFinite(v) && v > 0) {
        cleanPos[k] = Math.min(20, Math.max(1, Math.round(v)));
      }
    }

    const savedTemplate: PlayerTemplate = {
      id:
        draftId ||
        `tpl_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      name: cleanName,
      isGoalkeeper,
      ca: effectiveCa,
      pa: Math.max(1, Math.min(200, Math.round(pa))),
      syncCaToRca,
      attributes: cleanAttrs,
      positions: cleanPos,
      traits: [...traits],
      ...(sourcePlayerName ? { sourcePlayerName } : {}),
      createdAt: createdAt || nowIso,
      updatedAt: nowIso,
    };

    onSave(savedTemplate);
  };

  const renderAttrColumn = (
    title: string,
    specs: readonly TemplateAttrSpec[]
  ) => {
    const filledCount = specs.reduce(
      (sum, s) => sum + ((attributes[s.key] ?? 0) > 0 ? 1 : 0),
      0
    );

    return (
      <div className="surface-card rounded-xl p-3 flex flex-col gap-1.5 min-w-0">
        <div className="flex items-center justify-between px-1.5 pb-1">
          <span className="text-[11.5px] font-bold uppercase tracking-wider ink-secondary">
            {title}
          </span>
          <span className="text-[11px] font-semibold tabular-nums ink-muted">
            {filledCount}/{specs.length}
          </span>
        </div>

        <div className="flex flex-col gap-0.5">
          {specs.map((spec) => {
            const val = attributes[spec.key] ?? 0;
            const tierClass = getAttrInputTierClass(
              val,
              dark,
              Boolean(spec.inverted)
            );
            return (
              <div
                key={spec.key}
                className={`flex items-center justify-between gap-2 px-2 py-1 rounded-lg row-interactive ${
                  val > 0 ? "bg-[var(--bg-row-alt)]" : ""
                }`}
              >
                <span
                  className={`text-[12.5px] truncate ${
                    val > 0 ? "ink-primary font-medium" : "ink-secondary"
                  }`}
                  title={`${spec.labelVi} (${spec.labelEn})`}
                >
                  {spec.labelVi}
                </span>
                <div className="flex items-center gap-1 shrink-0">
                  <input
                    type="number"
                    min={0}
                    max={20}
                    step={1}
                    value={val}
                    aria-label={spec.labelVi}
                    onFocus={(e) => e.currentTarget.select()}
                    onChange={(e) =>
                      handleAttrChange(spec.key, clampAttrInput(e.target.value))
                    }
                    className={`w-12 h-7 rounded-lg text-center text-[12.5px] font-bold tabular-nums outline-none transition ${tierClass}`}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  const canSearchRealPlayers = Boolean(onSearchPlayers && onLoadPlayerEntity);
  const accent =
    typeof document !== "undefined"
      ? document.querySelector("[data-accent]")?.getAttribute("data-accent") ?? "emerald"
      : "emerald";

  return createPortal(
    <div
      data-accent={accent}
      className="fixed inset-0 z-[60] bg-black/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Trình tạo Mẫu Cầu Thủ"
    >
      <div className="surface-modal rounded-2xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden animate-enter min-w-0">
        {/* ==================== HEADER ==================== */}
        <div className="px-5 pt-4 pb-3 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={onClose}
              className="btn-tonal w-8 h-8 rounded-xl inline-flex items-center justify-center shrink-0 cursor-pointer"
              title="Quay lại"
              aria-label="Quay lại"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-[15.5px] font-bold ink-primary truncate">
                  Trình tạo Mẫu Cầu Thủ
                </h2>
                <span className="px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-accent-soft text-accent">
                  Template Editor
                </span>
              </div>
              <p className="text-[11.5px] ink-muted truncate">
                Thiết lập chỉ số, vị trí &amp; thói quen chuẩn RAM FM27 · Để 0 nếu
                muốn bỏ qua chỉ số đó
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="btn-ghost w-8 h-8 rounded-xl inline-flex items-center justify-center shrink-0 cursor-pointer"
            title="Đóng"
            aria-label="Đóng"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* ==================== TOP CONTROLS BAR ==================== */}
        <div className="px-5 pb-3 flex flex-col gap-2.5 shrink-0">
          {/* Row 1: Template Name + Start from player */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
            <div className="md:col-span-6 flex flex-col gap-1">
              <label className="text-[11px] font-semibold ink-secondary px-1">
                Tên mẫu cầu thủ
              </label>
              <div className="surface-well rounded-xl px-3 h-9 flex items-center gap-2">
                <Sparkles className="w-3.5 h-3.5 text-accent shrink-0" />
                <input
                  type="text"
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    if (nameError) setNameError(null);
                  }}
                  placeholder="VD: Tiền vệ kiến thiết đẳng cấp..."
                  className="w-full bg-transparent text-[13px] font-medium ink-primary placeholder:ink-muted outline-none"
                />
                {name && (
                  <button
                    type="button"
                    onClick={() => setName("")}
                    className="btn-ghost w-5 h-5 rounded-md inline-flex items-center justify-center shrink-0 cursor-pointer"
                    aria-label="Xóa tên"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
              {nameError && (
                <span className="text-[11px] text-rose-400 px-1 font-medium">
                  {nameError}
                </span>
              )}
            </div>

            <div className="md:col-span-6 flex flex-col gap-1" ref={searchBoxRef}>
              <label className="text-[11px] font-semibold ink-secondary px-1 flex items-center justify-between gap-2">
                <span>Bắt đầu từ cầu thủ có sẵn</span>
                {sourcePlayerName && (
                  <span className="text-[10.5px] font-semibold text-accent inline-flex items-center gap-1 truncate">
                    <UserCheck className="w-3 h-3 shrink-0" />
                    {sourcePlayerName}
                  </span>
                )}
              </label>
              <div className="relative">
                <div className="surface-well rounded-xl px-3 h-9 flex items-center gap-2">
                  {searchingPlayers || hydratingPlayer ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-accent shrink-0" />
                  ) : (
                    <Search className="w-3.5 h-3.5 ink-muted shrink-0" />
                  )}
                  <input
                    type="text"
                    value={playerQuery}
                    disabled={!canSearchRealPlayers || hydratingPlayer}
                    onFocus={() => {
                      if (searchResults.length > 0) setDropdownOpen(true);
                    }}
                    onChange={(e) => setPlayerQuery(e.target.value)}
                    placeholder={
                      canSearchRealPlayers
                        ? "Tìm cầu thủ trong save để nạp chỉ số..."
                        : "Tìm kiếm cầu thủ chưa khả dụng"
                    }
                    className="w-full bg-transparent text-[12.5px] ink-primary placeholder:ink-muted outline-none disabled:opacity-60"
                  />
                  {playerQuery && !hydratingPlayer && (
                    <button
                      type="button"
                      onClick={() => {
                        setPlayerQuery("");
                        setSearchResults([]);
                        setDropdownOpen(false);
                      }}
                      className="btn-ghost w-5 h-5 rounded-md inline-flex items-center justify-center shrink-0 cursor-pointer"
                      aria-label="Xóa tìm kiếm"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>

                {dropdownOpen && searchResults.length > 0 && (
                  <div className="absolute left-0 right-0 top-[calc(100%+6px)] z-30 surface-modal rounded-xl p-1.5 max-h-56 overflow-y-auto">
                    {searchResults.map((hit) => (
                      <button
                        key={`${hit.refKey}_${hit.uid}`}
                        type="button"
                        onClick={() => void handleSelectSourcePlayer(hit)}
                        className="w-full px-2.5 py-2 rounded-lg row-interactive flex items-center justify-between gap-2 text-left cursor-pointer"
                      >
                        <div className="min-w-0">
                          <div className="text-[12.5px] font-semibold ink-primary truncate">
                            {hit.name}
                          </div>
                          <div className="text-[10.5px] ink-muted truncate">
                            UID #{hit.uid}
                            {hit.category ? ` · ${hit.category}` : ""}
                          </div>
                        </div>
                        <span className="px-2 py-0.5 rounded-md text-[10.5px] font-semibold bg-accent-soft text-accent shrink-0">
                          Nạp mẫu
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
              {hydrateError && (
                <span className="text-[11px] text-rose-400 px-1 font-medium">
                  {hydrateError}
                </span>
              )}
            </div>
          </div>

          {/* Row 2: CA, CA=RCA, PA, Outfield/GK toggle */}
          <div className="surface-card rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              {/* CA */}
              <div className="flex items-center gap-1.5">
                <span className="text-[11.5px] font-bold ink-secondary">CA</span>
                <input
                  type="number"
                  min={1}
                  max={200}
                  value={effectiveCa}
                  disabled={syncCaToRca}
                  aria-label="Năng lực hiện tại (CA)"
                  onFocus={(e) => e.currentTarget.select()}
                  onChange={(e) => setCa(clampAbilityInput(e.target.value, 1))}
                  className={`w-16 h-8 rounded-lg text-center text-[13px] font-bold tabular-nums outline-none transition ${
                    syncCaToRca
                      ? "bg-accent-soft text-accent opacity-90 cursor-not-allowed"
                      : "surface-well ink-primary"
                  }`}
                />
              </div>

              {/* CA = RCA Toggle */}
              <button
                type="button"
                role="checkbox"
                aria-checked={syncCaToRca}
                onClick={() => setSyncCaToRca((prev) => !prev)}
                className={`h-8 px-2.5 rounded-lg inline-flex items-center gap-2 text-[12px] font-semibold transition cursor-pointer ${
                  syncCaToRca
                    ? "bg-accent-soft text-accent"
                    : "btn-tonal ink-secondary"
                }`}
                title="Tự động tính CA theo chỉ số đề xuất (Recommended Current Ability)"
              >
                <span
                  className={`w-4 h-4 rounded-md inline-flex items-center justify-center transition ${
                    syncCaToRca
                      ? "bg-accent"
                      : "surface-well ink-muted"
                  }`}
                >
                  {syncCaToRca && <Check className="w-3 h-3" />}
                </span>
                <span>CA = RCA</span>
                <span
                  className={`px-1.5 py-0.5 rounded-md text-[10.5px] font-bold tabular-nums ${
                    dark
                      ? "bg-white/[0.08] text-emerald-300"
                      : "bg-slate-900/[0.07] text-emerald-700"
                  }`}
                >
                  {liveRca}
                </span>
              </button>

              {/* PA */}
              <div className="flex items-center gap-1.5">
                <span className="text-[11.5px] font-bold ink-secondary">PA</span>
                <input
                  type="number"
                  min={1}
                  max={200}
                  value={pa}
                  aria-label="Tiềm năng (PA)"
                  onFocus={(e) => e.currentTarget.select()}
                  onChange={(e) => setPa(clampAbilityInput(e.target.value, 1))}
                  className="surface-well w-16 h-8 rounded-lg text-center text-[13px] font-bold tabular-nums ink-primary outline-none"
                />
                {pa < effectiveCa && (
                  <button
                    type="button"
                    onClick={() => setPa(effectiveCa)}
                    className={`h-7 px-2 rounded-lg text-[10.5px] font-semibold cursor-pointer ${
                      dark
                        ? "bg-amber-500/18 text-amber-300 hover:bg-amber-500/26"
                        : "bg-amber-500/16 text-amber-800 hover:bg-amber-500/24"
                    }`}
                    title="Đặt PA bằng CA hiện tại"
                  >
                    PA &lt; CA · Đồng bộ
                  </button>
                )}
              </div>
            </div>

            {/* Segmented Toggle: Outfield vs Goalkeeper */}
            <div className="surface-well p-1 rounded-xl inline-flex items-center gap-1">
              <button
                type="button"
                onClick={() => handleRoleSwitch(false)}
                className={`h-7 px-3 rounded-lg text-[12px] font-semibold transition cursor-pointer ${
                  !isGoalkeeper
                    ? "bg-accent text-[var(--accent-fg)]"
                    : "ink-secondary hover:ink-primary"
                }`}
              >
                Cầu thủ sân
              </button>
              <button
                type="button"
                onClick={() => handleRoleSwitch(true)}
                className={`h-7 px-3 rounded-lg text-[12px] font-semibold transition cursor-pointer inline-flex items-center gap-1.5 ${
                  isGoalkeeper
                    ? "bg-accent text-[var(--accent-fg)]"
                    : "ink-secondary hover:ink-primary"
                }`}
              >
                <Shield className="w-3.5 h-3.5" />
                Thủ môn
              </button>
            </div>
          </div>

          {/* Tabs Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="surface-well p-1 rounded-xl inline-flex items-center gap-1">
              <button
                type="button"
                onClick={() => setActiveTab("attributes")}
                className={`h-8 px-3.5 rounded-lg text-[12.5px] font-semibold inline-flex items-center gap-2 transition cursor-pointer ${
                  activeTab === "attributes"
                    ? "surface-card ink-primary"
                    : "ink-secondary hover:ink-primary"
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5 text-accent" />
                <span>Chỉ số</span>
                <span className="px-1.5 py-0.5 rounded-full text-[10.5px] tabular-nums bg-accent-soft text-accent">
                  {activeAttrCount}/{totalVisibleAttrSlots}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("positions_traits")}
                className={`h-8 px-3.5 rounded-lg text-[12.5px] font-semibold inline-flex items-center gap-2 transition cursor-pointer ${
                  activeTab === "positions_traits"
                    ? "surface-card ink-primary"
                    : "ink-secondary hover:ink-primary"
                }`}
              >
                <MapPin className="w-3.5 h-3.5 text-accent" />
                <span>Vị trí &amp; Thói quen</span>
                <span className="px-1.5 py-0.5 rounded-full text-[10.5px] tabular-nums bg-accent-soft text-accent">
                  {activePosCount} · {traits.length}
                </span>
              </button>
            </div>

            {activeTab === "attributes" && (
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-[11px] ink-muted mr-0.5">Điền nhanh:</span>
                {[12, 15, 18].map((presetVal) => (
                  <button
                    key={presetVal}
                    type="button"
                    onClick={() => handleQuickFillVisible(presetVal)}
                    className="btn-tonal h-7 px-2.5 rounded-lg text-[11.5px] font-semibold tabular-nums cursor-pointer"
                  >
                    Tất cả {presetVal}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => handleQuickFillVisible(0)}
                  className="btn-ghost h-7 px-2 rounded-lg text-[11.5px] font-medium inline-flex items-center gap-1 cursor-pointer"
                  title="Đặt tất cả chỉ số về 0 (bỏ qua)"
                >
                  <Eraser className="w-3.5 h-3.5" />
                  Đặt 0
                </button>
              </div>
            )}
          </div>
        </div>

        {/* ==================== SCROLLABLE BODY ==================== */}
        <div className="flex-1 overflow-y-auto px-5 pb-4 min-h-0">
          {activeTab === "attributes" ? (
            <div className="flex flex-col gap-3">
              {/* 3-Column Core Attribute Grid */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {renderAttrColumn(
                  isGoalkeeper ? "Thủ môn" : "Kỹ thuật",
                  primaryColAttrs
                )}
                {renderAttrColumn("Tinh thần", TEMPLATE_ATTR_GROUPS.mental)}
                {renderAttrColumn("Thể chất", TEMPLATE_ATTR_GROUPS.physical)}
              </div>

              {/* Collapsible Hidden Attributes Card */}
              <div className="surface-card rounded-xl overflow-hidden">
                <button
                  type="button"
                  onClick={() => setHiddenOpen((prev) => !prev)}
                  className="w-full px-4 py-2.5 flex items-center justify-between gap-2 row-interactive cursor-pointer text-left"
                >
                  <div className="flex items-center gap-2">
                    {hiddenOpen ? (
                      <ChevronDown className="w-4 h-4 ink-secondary" />
                    ) : (
                      <ChevronRight className="w-4 h-4 ink-secondary" />
                    )}
                    <span className="text-[12.5px] font-bold ink-primary">
                      Chỉ số ẩn (Hidden Attributes)
                    </span>
                    <span className="text-[11px] ink-muted">
                      Không tiêu tốn CA · Bỏ qua nếu đặt 0
                    </span>
                  </div>
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold tabular-nums bg-accent-soft text-accent">
                    {
                      TEMPLATE_ATTR_GROUPS.hidden.filter(
                        (h) => (attributes[h.key] ?? 0) > 0
                      ).length
                    }
                    /{TEMPLATE_ATTR_GROUPS.hidden.length}
                  </span>
                </button>

                {hiddenOpen && (
                  <div className="px-3.5 pb-3.5 pt-1 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                    {TEMPLATE_ATTR_GROUPS.hidden.map((spec) => {
                      const val = attributes[spec.key] ?? 0;
                      const tierClass = getAttrInputTierClass(
                        val,
                        dark,
                        Boolean(spec.inverted)
                      );
                      return (
                        <div
                          key={spec.key}
                          className="surface-elevated rounded-xl px-3 py-2 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div
                              className="text-[12.5px] font-medium ink-primary truncate"
                              title={`${spec.labelVi} (${spec.labelEn})`}
                            >
                              {spec.labelVi}
                            </div>
                            {spec.inverted && (
                              <div className="text-[10px] ink-muted">
                                Thấp càng tốt
                              </div>
                            )}
                          </div>
                          <input
                            type="number"
                            min={0}
                            max={20}
                            step={1}
                            value={val}
                            aria-label={spec.labelVi}
                            onFocus={(e) => e.currentTarget.select()}
                            onChange={(e) =>
                              handleAttrChange(
                                spec.key,
                                clampAttrInput(e.target.value)
                              )
                            }
                            className={`w-12 h-7 rounded-lg text-center text-[12.5px] font-bold tabular-nums outline-none transition ${tierClass}`}
                          />
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5">
              {/* Left: Interactive Mini-Pitch + 14 Position Inputs */}
              <div className="lg:col-span-7 surface-card rounded-xl p-3.5 flex flex-col gap-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-[13px] font-bold ink-primary">
                      Sơ đồ 14 vị trí (1–20)
                    </h3>
                    <p className="text-[11px] ink-muted">
                      Nhấp lên sân để chọn nhanh · Đặt 0 để giữ nguyên vị trí cầu thủ
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPositions({})}
                    className="btn-ghost h-7 px-2 rounded-lg text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Eraser className="w-3 h-3" />
                    Xóa vị trí
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-start">
                  {/* Mini-Pitch Surface */}
                  <div className="sm:col-span-6">
                    <div
                      className="relative w-full aspect-[3/4] rounded-xl overflow-hidden select-none"
                      style={{
                        background: dark
                          ? "linear-gradient(180deg, #102b1e 0%, #0d3322 50%, #0a2619 100%)"
                          : "linear-gradient(180deg, #18633e 0%, #1c7247 50%, #155937 100%)",
                      }}
                    >
                      {/* Pitch SVG Lines */}
                      <svg
                        viewBox="0 0 100 133"
                        className="absolute inset-0 w-full h-full pointer-events-none opacity-30"
                        preserveAspectRatio="none"
                      >
                        <rect
                          x="5"
                          y="5"
                          width="90"
                          height="123"
                          fill="none"
                          stroke="#ffffff"
                          strokeWidth="0.9"
                        />
                        <line
                          x1="5"
                          y1="66.5"
                          x2="95"
                          y2="66.5"
                          stroke="#ffffff"
                          strokeWidth="0.9"
                        />
                        <circle
                          cx="50"
                          cy="66.5"
                          r="12"
                          fill="none"
                          stroke="#ffffff"
                          strokeWidth="0.9"
                        />
                        <rect
                          x="25"
                          y="5"
                          width="50"
                          height="18"
                          fill="none"
                          stroke="#ffffff"
                          strokeWidth="0.9"
                        />
                        <rect
                          x="25"
                          y="110"
                          width="50"
                          height="18"
                          fill="none"
                          stroke="#ffffff"
                          strokeWidth="0.9"
                        />
                      </svg>

                      {/* 14 Interactive Position Nodes */}
                      {TEMPLATE_POSITIONS.map((pos) => {
                        const val = positions[pos.ramKey] ?? 0;
                        const isSelected = selectedPosKey === pos.ramKey;
                        const nodeTone = getPositionNodeTierClass(val, dark);

                        return (
                          <button
                            key={pos.ramKey}
                            type="button"
                            onClick={() => {
                              setSelectedPosKey(pos.ramKey);
                              const inputEl = posInputRefs.current[pos.ramKey];
                              if (inputEl) {
                                inputEl.focus();
                                inputEl.select();
                              }
                            }}
                            style={{
                              left: `${pos.x}%`,
                              top: `${pos.y}%`,
                              transform: isSelected
                                ? "translate(-50%, -50%) scale(1.12)"
                                : "translate(-50%, -50%)",
                            }}
                            className={`absolute rounded-lg px-1.5 py-0.5 min-w-[40px] flex flex-col items-center justify-center transition cursor-pointer shadow-md ${nodeTone}`}
                            title={`${pos.labelVi} (${pos.code}): ${
                              val > 0 ? `${val}/20` : "Bỏ qua (0)"
                            }`}
                          >
                            <span className="text-[9.5px] font-extrabold leading-tight tracking-tight">
                              {pos.code}
                            </span>
                            <span className="text-[10px] font-bold tabular-nums leading-tight opacity-95">
                              {val > 0 ? val : "—"}
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    {/* Quick Rating Strip for Selected Pitch Node */}
                    {(() => {
                      const activePos = TEMPLATE_POSITIONS.find(
                        (p) => p.ramKey === selectedPosKey
                      );
                      if (!activePos) return null;
                      const activeVal = positions[activePos.ramKey] ?? 0;
                      return (
                        <div className="mt-2 surface-elevated rounded-xl px-2.5 py-2 flex items-center justify-between gap-2">
                          <span className="text-[11.5px] font-bold ink-primary truncate">
                            {activePos.code} · {activePos.labelVi}
                          </span>
                          <div className="flex items-center gap-1 shrink-0">
                            {[0, 12, 15, 18, 20].map((v) => (
                              <button
                                key={v}
                                type="button"
                                onClick={() =>
                                  handlePositionChange(activePos.ramKey, v)
                                }
                                className={`h-6 px-1.5 rounded-md text-[10.5px] font-bold tabular-nums cursor-pointer transition ${
                                  activeVal === v
                                    ? "bg-accent text-[var(--accent-fg)]"
                                    : "surface-well ink-secondary hover:ink-primary"
                                }`}
                              >
                                {v}
                              </button>
                            ))}
                          </div>
                        </div>
                      );
                    })()}
                  </div>

                  {/* 14 Compact Position Numeric Inputs */}
                  <div className="sm:col-span-6 grid grid-cols-2 gap-1.5">
                    {TEMPLATE_POSITIONS.map((pos) => {
                      const val = positions[pos.ramKey] ?? 0;
                      const isSelected = selectedPosKey === pos.ramKey;
                      const tierClass = getAttrInputTierClass(val, dark, false);
                      return (
                        <div
                          key={pos.ramKey}
                          onClick={() => setSelectedPosKey(pos.ramKey)}
                          className={`rounded-lg px-2 py-1.5 flex items-center justify-between gap-1.5 cursor-pointer transition ${
                            isSelected
                              ? "bg-accent-soft"
                              : "surface-elevated row-interactive"
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="text-[11.5px] font-bold ink-primary leading-tight">
                              {pos.code}
                            </div>
                            <div className="text-[10px] ink-muted truncate">
                              {pos.labelVi}
                            </div>
                          </div>
                          <input
                            ref={(el) => {
                              posInputRefs.current[pos.ramKey] = el;
                            }}
                            type="number"
                            min={0}
                            max={20}
                            step={1}
                            value={val}
                            aria-label={`Vị trí ${pos.code}`}
                            onFocus={(e) => {
                              setSelectedPosKey(pos.ramKey);
                              e.currentTarget.select();
                            }}
                            onChange={(e) =>
                              handlePositionChange(
                                pos.ramKey,
                                clampAttrInput(e.target.value)
                              )
                            }
                            className={`w-11 h-7 rounded-lg text-center text-[12px] font-bold tabular-nums outline-none shrink-0 ${tierClass}`}
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Right: Searchable Player Traits Chip List */}
              <div className="lg:col-span-5 surface-card rounded-xl p-3.5 flex flex-col gap-2.5 min-h-[340px]">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-[13px] font-bold ink-primary">
                      Thói quen thi đấu (Traits)
                    </h3>
                    <p className="text-[11px] ink-muted">
                      Đã chọn {traits.length} thói quen
                    </p>
                  </div>
                  {traits.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setTraits([])}
                      className="btn-ghost h-7 px-2 rounded-lg text-[11px] font-medium cursor-pointer"
                    >
                      Bỏ chọn hết
                    </button>
                  )}
                </div>

                {/* Search Traits Input */}
                <div className="surface-well rounded-xl px-3 h-9 flex items-center gap-2">
                  <Search className="w-3.5 h-3.5 ink-muted shrink-0" />
                  <input
                    type="text"
                    value={traitQuery}
                    onChange={(e) => setTraitQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && canAddCustomTrait) {
                        e.preventDefault();
                        handleAddCustomTrait();
                      }
                    }}
                    placeholder="Tìm thói quen (VN / EN) hoặc nhập mới..."
                    className="w-full bg-transparent text-[12.5px] ink-primary placeholder:ink-muted outline-none"
                  />
                  {traitQuery && (
                    <button
                      type="button"
                      onClick={() => setTraitQuery("")}
                      className="btn-ghost w-5 h-5 rounded-md inline-flex items-center justify-center shrink-0 cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>

                {/* Active Selected Traits Pills */}
                {traits.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {traits.map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => handleToggleTrait(t)}
                        className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-accent-soft text-accent inline-flex items-center gap-1 cursor-pointer hover:opacity-85 transition"
                        title="Nhấp để bỏ thói quen này"
                      >
                        <Check className="w-3 h-3 shrink-0" />
                        <span>{t}</span>
                        <X className="w-3 h-3 opacity-75 shrink-0" />
                      </button>
                    ))}
                  </div>
                )}

                {canAddCustomTrait && (
                  <button
                    type="button"
                    onClick={handleAddCustomTrait}
                    className="btn-tonal px-3 py-2 rounded-xl text-[12px] font-semibold inline-flex items-center gap-2 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5 text-accent" />
                    <span>Thêm thói quen &ldquo;{traitQuery.trim()}&rdquo;</span>
                  </button>
                )}

                {/* Searchable Chips Catalog */}
                <div className="flex-1 overflow-y-auto max-h-[290px] pr-0.5 flex flex-wrap content-start gap-1.5">
                  {filteredTraits.length === 0 ? (
                    <div className="w-full py-6 text-center text-[12px] ink-muted">
                      Không tìm thấy thói quen khớp từ khóa.
                    </div>
                  ) : (
                    filteredTraits.map((item) => {
                      const active = selectedTraitsSet.has(
                        normalizeSearch(item.name)
                      );
                      return (
                        <button
                          key={item.name}
                          type="button"
                          onClick={() => handleToggleTrait(item.name)}
                          title={item.enName || item.name}
                          className={`px-2.5 py-1.5 rounded-lg text-[11.5px] font-medium inline-flex items-center gap-1.5 transition cursor-pointer text-left ${
                            active
                              ? "bg-accent-soft text-accent font-semibold"
                              : "surface-elevated ink-secondary hover:ink-primary"
                          }`}
                        >
                          {active && <Check className="w-3 h-3 shrink-0" />}
                          <span>{item.name}</span>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* ==================== FOOTER ==================== */}
        <div className="px-5 py-3.5 surface-elevated flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="text-[12px] ink-secondary flex items-center gap-2 flex-wrap tabular-nums">
            <span className="font-semibold ink-primary">
              CA {effectiveCa} / PA {pa}
            </span>
            <span>·</span>
            <span>{activeAttrCount} chỉ số</span>
            <span>·</span>
            <span>{activePosCount} vị trí</span>
            <span>·</span>
            <span>{traits.length} thói quen</span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="btn-ghost h-9 px-4 rounded-xl text-[13px] font-semibold cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="button"
              onClick={handleSubmitSave}
              className="btn-primary h-9 px-4 rounded-xl text-[13px] inline-flex items-center gap-2 cursor-pointer"
            >
              <Save className="w-4 h-4" />
              <span>Lưu mẫu</span>
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
