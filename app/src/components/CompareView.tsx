import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeftRight,
  Check,
  ChevronDown,
  Copy,
  ExternalLink,
  Loader2,
  RefreshCw,
  Scale,
  Search,
  Sparkles,
  User,
  Users,
  X,
} from "lucide-react";
import { bridgeApi } from "../api";
import type {
  EntityResponse,
  FieldItem,
  SquadPlayer,
  ToastMsg,
} from "../types";
import {
  classifyEditorTab,
  computeRadarAxes,
  detectAttributeColumn,
  effectivePotential,
  formatPotentialBadge,
  isCorePlayerAttr20,
  isGoalkeeperEntity,
} from "../utils/fieldMeta";
import { cleanPathLabel, matchesQuery, normalizeSearch } from "../utils/text";
import { AttributeRadar } from "./AttributeRadar";

export interface CompareViewProps {
  squad: SquadPlayer[];
  initialPlayers: SquadPlayer[];
  connected?: boolean;
  saveGuid?: number;
  onOpenPlayer: (p: SquadPlayer) => void;
  onCloneAttributes: (
    source: EntityResponse,
    target: EntityResponse
  ) => Promise<void>;
  onToast: (title: string, detail?: string, tone?: ToastMsg["tone"]) => void;
  dark: boolean;
  onLoadEntity?: (refKey: string) => Promise<EntityResponse>;
  cacheVersion?: number;
}

type CompareCategory = "core" | "hidden" | "positions" | "fitness" | "diff";

interface CompareRow {
  key: string;
  name: string;
  path: string;
  sectionLabel: string;
  category: Exclude<CompareCategory, "diff">;
  subGroup: string;
  valA: number;
  valB: number;
  displayA: string;
  displayB: string;
  subDisplayA?: string;
  subDisplayB?: string;
  tooltipA?: string;
  tooltipB?: string;
  isDynamicPa?: boolean;
  delta: number;
  lowerIsBetter: boolean;
  maxScale: number;
  orderWeight: number;
}

const LOWER_IS_BETTER_RX =
  /\b(fatigue|met moi|injury proneness|kha nang chan thuong|de chan thuong|dirtiness|do choi ban|choi ban|controversy|gay tranh cai|tranh cai)\b/i;

const POTENTIAL_ABILITY_RX = /\b(potential|tiem nang|pa)\b/i;

function isLowerBetterField(f: FieldItem): boolean {
  return (
    f.semanticType === "fatigue" ||
    LOWER_IS_BETTER_RX.test(normalizeSearch(f.name))
  );
}

const COMPARE_TABS: Array<{ id: CompareCategory; label: string }> = [
  { id: "core", label: "Chỉ số chính" },
  { id: "hidden", label: "Chỉ số ẩn" },
  { id: "positions", label: "Vị trí" },
  { id: "fitness", label: "Thể lực" },
  { id: "diff", label: "Chỉ khác biệt (Diff)" },
];

const SUBGROUP_LABELS: Record<string, { label: string; weight: number }> = {
  ability: { label: "Năng lực", weight: 0 },
  gk: { label: "Thủ môn", weight: 1 },
  tech: { label: "Kỹ thuật", weight: 2 },
  mental: { label: "Tinh thần", weight: 3 },
  physical: { label: "Thể chất", weight: 4 },
  hidden: { label: "Chỉ số ẩn", weight: 5 },
  positions: { label: "Vị trí & Chân thuận", weight: 6 },
  fitness: { label: "Thể lực & Thể trạng", weight: 7 },
  other: { label: "Khác", weight: 8 },
};

function getShortName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return fullName || "—";
  return parts[parts.length - 1];
}

function classifyCompareCategory(
  f: FieldItem
): Exclude<CompareCategory, "diff"> | null {
  if (
    f.kind !== "number" &&
    f.semanticType !== "attr20" &&
    f.semanticType !== "ability200" &&
    f.semanticType !== "fitness10k" &&
    f.semanticType !== "fatigue" &&
    f.semanticType !== "reputation10k"
  ) {
    return null;
  }

  const parsed = Number(f.value);
  if (f.value.trim() === "" || Number.isNaN(parsed)) return null;

  const normPath = normalizeSearch(f.path);

  // 1. Hidden & Reputation (check before core because isCorePlayerAttr20 includes hidden!)
  if (
    /(chi so an|hidden)/i.test(normPath) ||
    f.semanticType === "reputation10k"
  ) {
    return "hidden";
  }

  // 2. Positions & Preferred Foot
  const editorTab = classifyEditorTab(f, "person", true);
  if (editorTab === "positions") {
    return "positions";
  }

  // 3. Fitness / Condition / Sharpness / Fatigue / Injury
  if (
    f.semanticType === "fitness10k" ||
    f.semanticType === "fatigue" ||
    /(the luc|fitness|chan thuong|injur|the trang)/i.test(normPath) ||
    editorTab === "traits"
  ) {
    return "fitness";
  }

  // 4. Core attributes (CA/PA + visible Technical / GK / Mental / Physical)
  if (f.semanticType === "ability200" || isCorePlayerAttr20(f)) {
    return "core";
  }

  return null;
}

function inferMaxScale(f: FieldItem, a: number, b: number): number {
  if (f.semanticType === "attr20") return 20;
  if (f.semanticType === "ability200") return 200;
  if (
    f.semanticType === "fitness10k" ||
    f.semanticType === "reputation10k" ||
    f.semanticType === "fatigue"
  ) {
    return 10000;
  }
  if (f.max && f.max > 0) return f.max;
  return Math.max(20, Math.abs(a), Math.abs(b));
}

function formatNumericVal(v: number, f: FieldItem): string {
  if (Math.abs(v) >= 1000) return v.toLocaleString("en-US");
  if (f.semanticType === "percentage") return `${v}%`;
  return String(v);
}

function formatDeltaNum(n: number): string {
  const abs = Math.abs(n);
  if (abs >= 1000) return abs.toLocaleString("en-US");
  return Number.isInteger(abs) ? String(abs) : abs.toFixed(1);
}

function buildComparisonRows(
  entityA: EntityResponse,
  entityB: EntityResponse
): CompareRow[] {
  const isGkA = isGoalkeeperEntity(entityA);

  const fieldsBByStable = new Map<string, FieldItem>();
  const fieldsBByCatName = new Map<string, FieldItem>();

  for (const fb of entityB.fields) {
    const catB = classifyCompareCategory(fb);
    if (!catB) continue;
    const stableNorm = `${normalizeSearch(fb.path)}::${normalizeSearch(fb.name)}`;
    if (!fieldsBByStable.has(stableNorm)) {
      fieldsBByStable.set(stableNorm, fb);
    }
    const catNameKey = `${catB}::${normalizeSearch(fb.name)}`;
    if (!fieldsBByCatName.has(catNameKey)) {
      fieldsBByCatName.set(catNameKey, fb);
    }
  }

  const rows: CompareRow[] = [];
  const seenKeys = new Set<string>();

  for (const fa of entityA.fields) {
    const catA = classifyCompareCategory(fa);
    if (!catA) continue;

    const stableNorm = `${normalizeSearch(fa.path)}::${normalizeSearch(fa.name)}`;
    const catNameKey = `${catA}::${normalizeSearch(fa.name)}`;
    if (seenKeys.has(stableNorm)) continue;

    const fb =
      fieldsBByStable.get(stableNorm) ?? fieldsBByCatName.get(catNameKey);
    if (!fb) continue;

    const rawValA = Number(fa.value);
    const rawValB = Number(fb.value);
    if (Number.isNaN(rawValA) || Number.isNaN(rawValB)) continue;

    seenKeys.add(stableNorm);

    let subGroupKey: string = catA;
    if (catA === "core") {
      subGroupKey = detectAttributeColumn(fa, isGkA);
    }
    const subMeta = SUBGROUP_LABELS[subGroupKey] ?? SUBGROUP_LABELS.other;
    const sectionClean = cleanPathLabel(fa.path);

    const isPaField =
      fa.semanticType === "ability200" &&
      POTENTIAL_ABILITY_RX.test(normalizeSearch(fa.name));
    const paBadgeA = isPaField ? formatPotentialBadge(rawValA) : null;
    const paBadgeB = isPaField ? formatPotentialBadge(rawValB) : null;
    const valA = isPaField ? effectivePotential(rawValA) : rawValA;
    const valB = isPaField ? effectivePotential(rawValB) : rawValB;
    const isDynamicPa = Boolean(paBadgeA?.isDynamic || paBadgeB?.isDynamic);

    rows.push({
      key: `${catA}::${fa.stableKey}`,
      name: fa.name,
      path: fa.path,
      sectionLabel: sectionClean || subMeta.label,
      category: catA,
      subGroup: subMeta.label,
      valA,
      valB,
      displayA: isPaField
        ? paBadgeA?.isDynamic
          ? String(rawValA)
          : paBadgeA?.label ?? formatNumericVal(rawValA, fa)
        : formatNumericVal(rawValA, fa),
      displayB: isPaField
        ? paBadgeB?.isDynamic
          ? String(rawValB)
          : paBadgeB?.label ?? formatNumericVal(rawValB, fb)
        : formatNumericVal(rawValB, fb),
      subDisplayA: paBadgeA?.isDynamic ? paBadgeA.rangeText : undefined,
      subDisplayB: paBadgeB?.isDynamic ? paBadgeB.rangeText : undefined,
      tooltipA: paBadgeA?.isDynamic ? `PA động ${paBadgeA.label}` : undefined,
      tooltipB: paBadgeB?.isDynamic ? `PA động ${paBadgeB.label}` : undefined,
      isDynamicPa,
      delta: valA - valB,
      lowerIsBetter: isLowerBetterField(fa),
      maxScale: inferMaxScale(fa, valA, valB),
      orderWeight: subMeta.weight,
    });
  }

  rows.sort((a, b) => {
    if (a.orderWeight !== b.orderWeight) return a.orderWeight - b.orderWeight;
    return a.name.localeCompare(b.name, "vi");
  });

  return rows;
}

function computeCoreAverage(entity: EntityResponse | null): number | null {
  if (!entity) return null;
  const visible = entity.fields.filter(
    (f) =>
      isCorePlayerAttr20(f) && !/(chi so an|hidden)/i.test(normalizeSearch(f.path))
  );
  if (visible.length === 0) return null;
  const sum = visible.reduce((acc, f) => acc + (Number(f.value) || 0), 0);
  return sum / visible.length;
}

interface PlayerPickerProps {
  label: string;
  slotTone: "accent" | "sky";
  selected: SquadPlayer | null;
  otherRefKey: string;
  players: SquadPlayer[];
  disabled?: boolean;
  onSelect: (p: SquadPlayer) => void;
  onSwap: () => void;
  dark: boolean;
}

const PlayerPicker: React.FC<PlayerPickerProps> = ({
  label,
  slotTone,
  selected,
  otherRefKey,
  players,
  disabled = false,
  onSelect,
  onSwap,
  dark,
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [highlightIdx, setHighlightIdx] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    if (disabled && open) {
      setOpen(false);
    }
  }, [disabled, open]);

  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKey);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setHighlightIdx(0);
    const timer = setTimeout(() => inputRef.current?.focus(), 20);
    return () => clearTimeout(timer);
  }, [open]);

  const filtered = useMemo(() => {
    if (!query.trim()) return players;
    return players.filter((p) => {
      const numPart =
        p.squadNumber > 0 ? `#${p.squadNumber} ${p.squadNumber}` : "";
      return matchesQuery(
        `${p.name} ${p.sortName} ${p.position} ${p.uid} ${numPart}`,
        query
      );
    });
  }, [players, query]);

  useEffect(() => {
    setHighlightIdx(0);
  }, [query]);

  const safeHighlight = filtered.length
    ? Math.min(highlightIdx, filtered.length - 1)
    : 0;

  useEffect(() => {
    if (!open || filtered.length === 0) return;
    optionRefs.current[safeHighlight]?.scrollIntoView({ block: "nearest" });
  }, [open, safeHighlight, filtered.length]);

  const choosePlayer = useCallback(
    (p: SquadPlayer) => {
      if (otherRefKey && p.refKey === otherRefKey) {
        onSwap();
      } else {
        onSelect(p);
      }
      setOpen(false);
    },
    [otherRefKey, onSwap, onSelect]
  );

  const handleDropdownKeyDown = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setHighlightIdx((i) => {
        if (!filtered.length) return 0;
        const cur = Math.min(i, filtered.length - 1);
        return (cur + 1) % filtered.length;
      });
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlightIdx((i) => {
        if (!filtered.length) return 0;
        const cur = Math.min(i, filtered.length - 1);
        return (cur - 1 + filtered.length) % filtered.length;
      });
    } else if (e.key === "Enter") {
      const target = filtered[safeHighlight];
      if (target) {
        e.preventDefault();
        choosePlayer(target);
      }
    } else if (e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
    }
  };

  const badgeTone =
    slotTone === "accent"
      ? "bg-accent-soft text-accent"
      : dark
      ? "bg-sky-500/14 text-sky-400"
      : "bg-sky-600/12 text-sky-700";

  const dotTone = slotTone === "accent" ? "bg-accent" : "bg-sky-400";

  return (
    <div ref={containerRef} className="relative flex-1 min-w-[230px]">
      <button
        type="button"
        disabled={disabled}
        onClick={() => {
          if (disabled) return;
          setOpen((o) => !o);
        }}
        className="w-full surface-well hover:bg-[var(--bg-well-focus)] rounded-[12px] px-3.5 py-2.5 flex items-center justify-between gap-3 text-left transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
      >
        <div className="flex items-center gap-3 min-w-0">
          <span
            className={`px-2 py-0.5 rounded-[7px] text-[11px] font-bold uppercase tracking-wider inline-flex items-center gap-1.5 shrink-0 ${badgeTone}`}
          >
            <span className={`w-1.5 h-1.5 rounded-full ${dotTone}`} />
            {label}
          </span>

          {selected ? (
            <div className="min-w-0">
              <div className="text-[13.5px] font-bold ink-primary truncate">
                {selected.name}
              </div>
              <div className="flex items-center gap-2 text-[11px] ink-muted tabular-nums">
                {selected.position && (
                  <span className="font-semibold">{selected.position}</span>
                )}
                <span>
                  CA {selected.ca} · PA {formatPotentialBadge(selected.pa).label}
                </span>
              </div>
            </div>
          ) : (
            <span className="text-[13px] ink-muted">Chọn cầu thủ...</span>
          )}
        </div>

        <ChevronDown
          className={`w-4 h-4 ink-muted shrink-0 transition-transform ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>

      {open && !disabled && (
        <div
          onKeyDown={handleDropdownKeyDown}
          className="surface-modal rounded-[14px] p-2 absolute left-0 right-0 top-[calc(100%+6px)] z-40 animate-enter"
        >
          <div className="surface-well flex items-center gap-2 h-8 px-2.5 rounded-[9px] mb-1.5">
            <Search className="w-3.5 h-3.5 ink-muted shrink-0" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Tìm tên, vị trí, UID..."
              className="flex-1 bg-transparent outline-none text-[12px] ink-primary placeholder:opacity-60 min-w-0"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                className="ink-muted hover:text-[var(--ink-primary)] cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          <div className="max-h-64 overflow-y-auto space-y-0.5 pr-0.5">
            {filtered.length === 0 ? (
              <div className="py-6 text-center text-[12px] ink-muted">
                Không tìm thấy cầu thủ phù hợp
              </div>
            ) : (
              filtered.map((p, idx) => {
                const isSelected = selected?.refKey === p.refKey;
                const isOther = otherRefKey === p.refKey;
                const isHighlighted = idx === safeHighlight;
                return (
                  <button
                    key={p.refKey}
                    ref={(el) => {
                      optionRefs.current[idx] = el;
                    }}
                    type="button"
                    onMouseEnter={() => setHighlightIdx(idx)}
                    onFocus={() => setHighlightIdx(idx)}
                    onClick={() => choosePlayer(p)}
                    className={`w-full px-3 py-2 rounded-[9px] flex items-center justify-between gap-2 text-left transition-colors cursor-pointer ${
                      isSelected
                        ? "bg-accent-soft"
                        : isHighlighted
                        ? "surface-elevated"
                        : "row-interactive"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span
                          className={`text-[13px] font-semibold truncate ${
                            isSelected ? "text-accent" : "ink-primary"
                          }`}
                        >
                          {p.name}
                        </span>
                        {isOther && (
                          <span className="surface-well px-1.5 py-0.5 rounded-[5px] text-[10px] ink-muted shrink-0">
                            Đang chọn bên kia · Hoán đổi
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] ink-muted tabular-nums">
                        {p.position || "Cầu thủ"}
                        {p.squadNumber > 0 ? ` · #${p.squadNumber}` : ""} · UID #
                        {p.uid}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0 font-mono-code text-[11.5px] tabular-nums">
                      <span className="bg-accent-soft text-accent px-1.5 py-0.5 rounded-[6px] font-bold">
                        {p.ca}
                      </span>
                      <span
                        title={
                          formatPotentialBadge(p.pa).isDynamic
                            ? `PA động ${formatPotentialBadge(p.pa).label}`
                            : undefined
                        }
                        className={`px-1.5 py-0.5 rounded-[6px] font-semibold ${
                          dark
                            ? "bg-sky-500/14 text-sky-400"
                            : "bg-sky-600/12 text-sky-700"
                        }`}
                      >
                        {formatPotentialBadge(p.pa).label}
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export const CompareView: React.FC<CompareViewProps> = ({
  squad,
  initialPlayers,
  connected = true,
  saveGuid,
  onOpenPlayer,
  onCloneAttributes,
  onToast,
  dark,
  onLoadEntity,
  cacheVersion,
}) => {
  // Build allPlayers with fresh `squad` FIRST (up-to-date CA/PA wins!) and `initialPlayers` only as fallback.
  // Deduplicate by `uid` (when uid > 0) alongside `refKey` so stale/alternate refKeys never duplicate rows.
  const { allPlayers, uidToRefKey } = useMemo(() => {
    const map = new Map<string, SquadPlayer>();
    const byUid = new Map<number, string>();
    for (const p of squad) {
      if (!p?.refKey) continue;
      if (p.uid > 0 && byUid.has(p.uid)) continue;
      map.set(p.refKey, p);
      if (p.uid > 0) byUid.set(p.uid, p.refKey);
    }
    for (const p of initialPlayers) {
      if (!p?.refKey) continue;
      if (map.has(p.refKey)) continue;
      if (p.uid > 0 && byUid.has(p.uid)) continue;
      map.set(p.refKey, p);
      if (p.uid > 0) byUid.set(p.uid, p.refKey);
    }
    const sorted = Array.from(map.values()).sort(
      (a, b) =>
        b.ca - a.ca ||
        effectivePotential(b.pa) - effectivePotential(a.pa) ||
        a.name.localeCompare(b.name, "vi")
    );
    return { allPlayers: sorted, uidToRefKey: byUid };
  }, [squad, initialPlayers]);

  const resolveCanonicalRef = useCallback(
    (p?: SquadPlayer): string => {
      if (!p?.refKey) return "";
      if (p.uid > 0) {
        const canonical = uidToRefKey.get(p.uid);
        if (canonical) return canonical;
      }
      return p.refKey;
    },
    [uidToRefKey]
  );

  const hasEnoughPlayers = allPlayers.length >= 2;

  const [refA, setRefA] = useState<string>(() => {
    if (initialPlayers[0]?.refKey) {
      return resolveCanonicalRef(initialPlayers[0]);
    }
    return allPlayers[0]?.refKey ?? "";
  });

  const [refB, setRefB] = useState<string>(() => {
    const first = initialPlayers[0]?.refKey
      ? resolveCanonicalRef(initialPlayers[0])
      : allPlayers[0]?.refKey ?? "";
    if (initialPlayers[1]?.refKey) {
      const second = resolveCanonicalRef(initialPlayers[1]);
      if (second && second !== first) return second;
    }
    return allPlayers.find((p) => p.refKey !== first)?.refKey ?? "";
  });

  const refBRef = useRef(refB);
  refBRef.current = refB;

  const saveGuidRef = useRef(saveGuid);
  saveGuidRef.current = saveGuid;

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const prevInitialSigRef = useRef<string>(
    initialPlayers.map((p) => p.refKey).join("|")
  );

  // Sync if parent pushes a new initialPlayers pair (e.g., from Squad compare selection)
  useEffect(() => {
    const sig = initialPlayers.map((p) => p.refKey).join("|");
    if (sig && sig !== prevInitialSigRef.current) {
      prevInitialSigRef.current = sig;
      const firstKey = resolveCanonicalRef(initialPlayers[0]);
      const secondKey = resolveCanonicalRef(initialPlayers[1]);
      if (firstKey) setRefA(firstKey);
      if (secondKey && secondKey !== firstKey) {
        setRefB(secondKey);
      } else if (firstKey) {
        const alt = allPlayers.find((p) => p.refKey !== firstKey);
        if (alt) setRefB(alt.refKey);
      }
    }
  }, [initialPlayers, allPlayers, resolveCanonicalRef]);

  // Auto-pick top 2 by CA if squad arrives after initial mount
  useEffect(() => {
    if (allPlayers.length === 0) return;
    if (!refA || !allPlayers.some((p) => p.refKey === refA)) {
      const first = allPlayers[0]?.refKey ?? "";
      setRefA(first);
      if (!refB || refB === first) {
        const second =
          allPlayers.find((p) => p.refKey !== first)?.refKey ?? "";
        setRefB(second);
      }
    } else if (!refB || !allPlayers.some((p) => p.refKey === refB)) {
      const second = allPlayers.find((p) => p.refKey !== refA)?.refKey ?? "";
      if (second) setRefB(second);
    }
  }, [allPlayers, refA, refB]);

  const playerA = useMemo(
    () => allPlayers.find((p) => p.refKey === refA) ?? null,
    [allPlayers, refA]
  );
  const playerB = useMemo(
    () => allPlayers.find((p) => p.refKey === refB) ?? null,
    [allPlayers, refB]
  );

  const cacheRef = useRef<Map<string, EntityResponse>>(new Map());
  const prevSaveGuidRef = useRef(saveGuid);
  const prevCacheVersionRef = useRef(cacheVersion);
  const cloningRef = useRef(false);
  const onLoadEntityRef = useRef(onLoadEntity);
  onLoadEntityRef.current = onLoadEntity;
  const onToastRef = useRef(onToast);
  onToastRef.current = onToast;
  const [entityA, setEntityA] = useState<EntityResponse | null>(null);
  const [entityB, setEntityB] = useState<EntityResponse | null>(null);
  const [loadingA, setLoadingA] = useState(false);
  const [loadingB, setLoadingB] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  const [activeTab, setActiveTab] = useState<CompareCategory>("core");
  const [attrSearch, setAttrSearch] = useState("");
  const [confirmClone, setConfirmClone] = useState(false);
  const [cloning, setCloning] = useState(false);

  const loadEntityByRef = useCallback(
    (refKey: string): Promise<EntityResponse> =>
      onLoadEntityRef.current
        ? onLoadEntityRef.current(refKey)
        : bridgeApi.loadEntity({ refKey }),
    []
  );

  // Clear in-memory cache cleanly whenever active save changes
  useEffect(() => {
    if (prevSaveGuidRef.current !== saveGuid) {
      prevSaveGuidRef.current = saveGuid;
      cacheRef.current.clear();
      setEntityA(null);
      setEntityB(null);
      setLoadingA(false);
      setLoadingB(false);
      setLoadError(null);
      setConfirmClone(false);
    }
  }, [saveGuid]);

  // Fix [C3]/[M3]: Invalidate stale cached entities whenever App bumps cacheVersion
  useEffect(() => {
    if (
      cacheVersion !== undefined &&
      prevCacheVersionRef.current !== cacheVersion
    ) {
      prevCacheVersionRef.current = cacheVersion;
      cacheRef.current.clear();
      if (!cloningRef.current) {
        setReloadNonce((n) => n + 1);
      }
    }
  }, [cacheVersion]);

  // Reset confirm when players change
  useEffect(() => {
    setConfirmClone(false);
  }, [refA, refB]);

  // Load both entities SEQUENTIALLY with in-memory ref cache via parent Bridge job queue
  useEffect(() => {
    if (!hasEnoughPlayers || !connected) {
      setLoadingA(false);
      setLoadingB(false);
      return;
    }

    let cancelled = false;
    setLoadError(null);

    const run = async () => {
      let loadedA: EntityResponse | null = null;

      if (refA) {
        const cachedA = cacheRef.current.get(refA);
        if (cachedA) {
          loadedA = cachedA;
          if (!cancelled) {
            setEntityA(cachedA);
            setLoadingA(false);
          }
        } else {
          if (!cancelled) {
            setEntityA(null);
            setLoadingA(true);
          }
          try {
            const resA = await loadEntityByRef(refA);
            if (cancelled) return;
            cacheRef.current.set(refA, resA);
            loadedA = resA;
            setEntityA(resA);
            setLoadingA(false);
          } catch (err) {
            if (!cancelled) {
              setLoadingA(false);
              setLoadingB(false);
              const msg =
                err instanceof Error
                  ? err.message
                  : "Lỗi tải dữ liệu cầu thủ A";
              setLoadError(msg);
              onToastRef.current("Không thể tải Cầu thủ A", msg, "error");
            }
            return;
          }
        }
      } else if (!cancelled) {
        setEntityA(null);
        setLoadingA(false);
      }

      if (cancelled) return;

      if (refB) {
        if (refB === refA && loadedA) {
          if (!cancelled) {
            setEntityB(loadedA);
            setLoadingB(false);
          }
        } else {
          const cachedB = cacheRef.current.get(refB);
          if (cachedB) {
            if (!cancelled) {
              setEntityB(cachedB);
              setLoadingB(false);
            }
          } else {
            if (!cancelled) {
              setEntityB(null);
              setLoadingB(true);
            }
            try {
              const resB = await loadEntityByRef(refB);
              if (cancelled) return;
              cacheRef.current.set(refB, resB);
              setEntityB(resB);
              setLoadingB(false);
            } catch (err) {
              if (!cancelled) {
                setLoadingA(false);
                setLoadingB(false);
                const msg =
                  err instanceof Error
                    ? err.message
                    : "Lỗi tải dữ liệu cầu thủ B";
                setLoadError(msg);
                onToastRef.current("Không thể tải Cầu thủ B", msg, "error");
              }
            }
          }
        }
      } else if (!cancelled) {
        setEntityB(null);
        setLoadingB(false);
      }
    };

    run();
    return () => {
      cancelled = true;
      setLoadingA(false);
      setLoadingB(false);
    };
  }, [
    hasEnoughPlayers,
    connected,
    refA,
    refB,
    saveGuid,
    reloadNonce,
    loadEntityByRef,
  ]);

  const handleSwap = useCallback(() => {
    if (cloning) return;
    setRefA(refB);
    setRefB(refA);
  }, [refA, refB, cloning]);

  const handleForceRefresh = useCallback(() => {
    if (cloning || !connected) return;
    if (refA) cacheRef.current.delete(refA);
    if (refB) cacheRef.current.delete(refB);
    setReloadNonce((n) => n + 1);
  }, [refA, refB, cloning, connected]);

  const handleCloneConfirmed = async () => {
    if (
      !connected ||
      !entityA ||
      !entityB ||
      entityA.refKey === entityB.refKey ||
      cloning
    ) {
      return;
    }
    const targetRefKey = entityB.refKey;
    const cloneSaveGuid = saveGuidRef.current;
    setConfirmClone(false);
    cloningRef.current = true;
    setCloning(true);
    try {
      let cloneSucceeded = false;
      try {
        await onCloneAttributes(entityA, entityB);
        cloneSucceeded = true;
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : "Không thể sao chép chỉ số";
        onToast("Sao chép chỉ số thất bại", msg, "error");
      }

      if (cloneSucceeded) {
        // Invalidate target B cache and reload fresh values in its own try/catch
        cacheRef.current.delete(targetRefKey);
        try {
          const freshB = await loadEntityByRef(targetRefKey);
          if (mountedRef.current && saveGuidRef.current === cloneSaveGuid) {
            cacheRef.current.set(targetRefKey, freshB);
            if (refBRef.current === targetRefKey) {
              setEntityB(freshB);
            }
          }
        } catch (reloadErr) {
          if (mountedRef.current) {
            const msg =
              reloadErr instanceof Error
                ? reloadErr.message
                : "Bấm nút làm mới để tải lại bảng đối chiếu.";
            onToast(
              "Đã sao chép chỉ số — chưa làm mới được bảng so sánh",
              msg,
              "warning"
            );
          }
        }
      }
    } finally {
      cloningRef.current = false;
      if (mountedRef.current) {
        setCloning(false);
      }
    }
  };

  const isGkA = useMemo(
    () => (entityA ? isGoalkeeperEntity(entityA) : false),
    [entityA]
  );
  const isGkB = useMemo(
    () => (entityB ? isGoalkeeperEntity(entityB) : false),
    [entityB]
  );

  // Align Player B's radar polygon strictly to Player A's 6 axis roles so GK vs Outfield never overlaps mismatched axes
  const radarRole: "gk" | "outfield" = isGkA ? "gk" : "outfield";

  const radarA = useMemo(
    () => (entityA ? computeRadarAxes(entityA, (f) => f.value, radarRole) : []),
    [entityA, radarRole]
  );
  const radarB = useMemo(
    () => (entityB ? computeRadarAxes(entityB, (f) => f.value, radarRole) : []),
    [entityB, radarRole]
  );

  const avgA = useMemo(() => computeCoreAverage(entityA), [entityA]);
  const avgB = useMemo(() => computeCoreAverage(entityB), [entityB]);

  const allCompareRows = useMemo(() => {
    if (!entityA || !entityB) return [];
    return buildComparisonRows(entityA, entityB);
  }, [entityA, entityB]);

  const tabCounts = useMemo(() => {
    const counts: Record<CompareCategory, number> = {
      core: 0,
      hidden: 0,
      positions: 0,
      fitness: 0,
      diff: 0,
    };
    for (const row of allCompareRows) {
      counts[row.category] += 1;
      if (row.delta !== 0) counts.diff += 1;
    }
    return counts;
  }, [allCompareRows]);

  const visibleRows = useMemo(() => {
    let list =
      activeTab === "diff"
        ? allCompareRows
            .filter((r) => r.delta !== 0)
            .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))
        : allCompareRows.filter((r) => r.category === activeTab);

    if (attrSearch.trim()) {
      list = list.filter((r) =>
        matchesQuery(`${r.name} ${r.sectionLabel} ${r.subGroup}`, attrSearch)
      );
    }
    return list;
  }, [allCompareRows, activeTab, attrSearch]);

  const scoreSummary = useMemo(() => {
    let winsA = 0;
    let ties = 0;
    let winsB = 0;
    for (const r of visibleRows) {
      const aWins = r.lowerIsBetter ? r.delta < 0 : r.delta > 0;
      const bWins = r.lowerIsBetter ? r.delta > 0 : r.delta < 0;
      if (aWins) winsA += 1;
      else if (bWins) winsB += 1;
      else ties += 1;
    }
    const total = Math.max(1, winsA + ties + winsB);
    return {
      winsA,
      ties,
      winsB,
      pctA: (winsA / total) * 100,
      pctTie: (ties / total) * 100,
      pctB: (winsB / total) * 100,
    };
  }, [visibleRows]);

  const isLoadingEither = loadingA || loadingB;
  const samePlayerSelected = Boolean(refA && refB && refA === refB);

  const skyBadge = dark
    ? "bg-sky-500/14 text-sky-400"
    : "bg-sky-600/12 text-sky-700";
  const emeraldBadge = dark
    ? "bg-emerald-500/14 text-emerald-400"
    : "bg-emerald-600/12 text-emerald-700";
  const emeraldStrong = dark
    ? "bg-emerald-500/16 text-emerald-400"
    : "bg-emerald-600/14 text-emerald-700";
  const skyStrong = dark
    ? "bg-sky-500/16 text-sky-400"
    : "bg-sky-600/14 text-sky-700";

  if (allPlayers.length < 2) {
    return (
      <div className="space-y-5 animate-enter">
        <div className="surface-hero rounded-[18px] p-6">
          <div className="flex items-start gap-4">
            <div className="w-12 h-12 rounded-[14px] bg-accent-soft text-accent flex items-center justify-center shrink-0">
              <Scale className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-[22px] font-bold tracking-tight ink-primary">
                So Sánh Cầu Thủ Trực Diện
              </h1>
              <p className="text-[13.5px] ink-secondary mt-1">
                Đặt hai cầu thủ cạnh nhau trên biểu đồ Radar chồng lớp, phân tích
                từng chỉ số và sao chép nguyên bộ chỉ số chỉ với 1 click.
              </p>
            </div>
          </div>
        </div>

        <div className="surface-card rounded-[18px] py-14 px-6 text-center">
          <div className="w-14 h-14 rounded-[16px] surface-elevated mx-auto flex items-center justify-center mb-4">
            <Users className="w-7 h-7 ink-muted" />
          </div>
          <h2 className="text-[16px] font-bold ink-primary">
            Cần tối thiểu 2 cầu thủ để so sánh
          </h2>
          <p className="text-[13px] ink-secondary mt-1.5 max-w-md mx-auto">
            Hãy kết nối với FM27 và nạp danh sách Đội hình (Squad) hoặc chọn 2
            cầu thủ từ mục Đội hình để bắt đầu so sánh trực diện.
          </p>
        </div>
      </div>
    );
  }

  const nameA = entityA?.name ?? playerA?.name ?? "Cầu thủ A";
  const nameB = entityB?.name ?? playerB?.name ?? "Cầu thủ B";
  const shortA = getShortName(nameA);
  const shortB = getShortName(nameB);

  const caA = entityA?.ca ?? playerA?.ca ?? 0;
  const paA = entityA?.pa ?? playerA?.pa ?? 0;
  const paBadgeA = formatPotentialBadge(paA);
  const heightA = entityA?.height ?? playerA?.height ?? 0;

  const caB = entityB?.ca ?? playerB?.ca ?? 0;
  const paB = entityB?.pa ?? playerB?.pa ?? 0;
  const paBadgeB = formatPotentialBadge(paB);
  const heightB = entityB?.height ?? playerB?.height ?? 0;

  return (
    <div className="space-y-5 animate-enter">
      {/* 2-Player Picker Bar */}
      <div className="surface-card rounded-[16px] p-4 flex flex-col md:flex-row items-stretch md:items-center gap-3">
        <PlayerPicker
          label="Cầu thủ A"
          slotTone="accent"
          selected={playerA}
          otherRefKey={refB}
          players={allPlayers}
          disabled={cloning}
          onSelect={(p) => setRefA(p.refKey)}
          onSwap={handleSwap}
          dark={dark}
        />

        <div className="flex items-center justify-center gap-2 shrink-0">
          <button
            type="button"
            disabled={cloning}
            onClick={handleSwap}
            title="Hoán đổi Cầu thủ A và B"
            aria-label="Hoán đổi Cầu thủ A và B"
            className="btn-tonal w-10 h-10 rounded-[11px] flex items-center justify-center cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
          >
            <ArrowLeftRight className="w-4 h-4 text-accent" />
          </button>

          <button
            type="button"
            onClick={handleForceRefresh}
            disabled={!connected || isLoadingEither || cloning}
            title={
              !connected
                ? "Chưa kết nối FM27"
                : "Tải lại dữ liệu mới nhất từ FM27"
            }
            aria-label="Tải lại dữ liệu mới nhất từ FM27"
            className="btn-ghost w-10 h-10 rounded-[11px] flex items-center justify-center cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <RefreshCw
              className={`w-4 h-4 ${isLoadingEither ? "animate-spin" : ""}`}
            />
          </button>
        </div>

        <PlayerPicker
          label="Cầu thủ B"
          slotTone="sky"
          selected={playerB}
          otherRefKey={refA}
          players={allPlayers}
          disabled={cloning}
          onSelect={(p) => setRefB(p.refKey)}
          onSwap={handleSwap}
          dark={dark}
        />
      </div>

      {/* Error Banner */}
      {loadError && (
        <div
          className={`rounded-[14px] p-4 flex flex-wrap items-center justify-between gap-3 ${
            dark
              ? "bg-rose-500/12 text-rose-300"
              : "bg-rose-600/10 text-rose-700"
          }`}
        >
          <div className="flex items-center gap-2.5 text-[13px] font-medium">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{loadError}</span>
          </div>
          <button
            type="button"
            onClick={handleForceRefresh}
            className="btn-tonal h-8 px-3 rounded-[8px] text-[12px] cursor-pointer"
          >
            Thử lại
          </button>
        </div>
      )}

      {/* Top Visual Comparison Hero */}
      <div className="surface-hero rounded-[18px] p-6">
        {isLoadingEither || !entityA || !entityB ? (
          <div className="grid grid-cols-1 lg:grid-cols-[1fr_240px_1fr] gap-6 items-center">
            <div className="space-y-3">
              <div className="skeleton h-5 w-28 rounded-[7px]" />
              <div className="skeleton h-7 w-48 rounded-[9px]" />
              <div className="grid grid-cols-3 gap-2.5 pt-2">
                <div className="skeleton h-16 rounded-[12px]" />
                <div className="skeleton h-16 rounded-[12px]" />
                <div className="skeleton h-16 rounded-[12px]" />
              </div>
              <div className="skeleton h-9 w-36 rounded-[10px]" />
            </div>

            <div className="flex flex-col items-center gap-3">
              <div className="skeleton w-[220px] h-[220px] rounded-full" />
              <div className="skeleton h-4 w-40 rounded-full" />
            </div>

            <div className="space-y-3 lg:items-end flex flex-col">
              <div className="skeleton h-5 w-28 rounded-[7px]" />
              <div className="skeleton h-7 w-48 rounded-[9px]" />
              <div className="grid grid-cols-3 gap-2.5 pt-2 w-full">
                <div className="skeleton h-16 rounded-[12px]" />
                <div className="skeleton h-16 rounded-[12px]" />
                <div className="skeleton h-16 rounded-[12px]" />
              </div>
              <div className="skeleton h-9 w-36 rounded-[10px]" />
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-[1fr_auto_1fr] gap-6 items-center">
            {/* Player A Card */}
            <div className="p-1 space-y-4">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-accent-soft text-accent text-[11px] font-bold uppercase tracking-wider">
                    <span className="w-1.5 h-1.5 rounded-full bg-accent" />
                    Cầu thủ A
                  </span>
                  <span className="surface-well px-2.5 py-0.5 rounded-full text-[11px] font-semibold ink-secondary">
                    {isGkA
                      ? "Thủ môn"
                      : playerA?.position || "Cầu thủ sân"}
                  </span>
                  {playerA && playerA.squadNumber > 0 && (
                    <span className="font-mono-code text-[11.5px] ink-muted tabular-nums">
                      #{playerA.squadNumber}
                    </span>
                  )}
                </div>

                <h2 className="text-[21px] font-bold tracking-tight ink-primary mt-2 leading-tight">
                  {nameA}
                </h2>
                <div className="text-[11.5px] font-mono-code ink-muted mt-0.5 tabular-nums">
                  UID #{entityA.uid}
                  {avgA !== null && (
                    <span className="ml-2 ink-secondary">
                      · TB chỉ số {avgA.toFixed(1)}
                    </span>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div className="surface-well rounded-[12px] px-3 py-2.5">
                  <div className="text-[10.5px] font-semibold uppercase tracking-wider ink-muted">
                    CA
                  </div>
                  <div className="text-[20px] font-bold tabular-nums text-accent leading-tight mt-0.5">
                    {caA}
                  </div>
                </div>
                <div
                  className="surface-well rounded-[12px] px-3 py-2.5"
                  title={paBadgeA.isDynamic ? `PA động ${paBadgeA.label}` : undefined}
                >
                  <div className="text-[10.5px] font-semibold uppercase tracking-wider ink-muted">
                    PA
                  </div>
                  <div
                    className={`text-[20px] font-bold tabular-nums leading-tight mt-0.5 ${
                      dark ? "text-amber-400" : "text-amber-600"
                    }`}
                  >
                    {paA}
                  </div>
                  {paBadgeA.isDynamic && paBadgeA.rangeText && (
                    <div className="text-[10px] font-mono-code ink-muted tabular-nums">
                      {paBadgeA.rangeText}
                    </div>
                  )}
                </div>
                <div className="surface-well rounded-[12px] px-3 py-2.5">
                  <div className="text-[10.5px] font-semibold uppercase tracking-wider ink-muted">
                    Chiều cao
                  </div>
                  <div className="text-[18px] font-bold tabular-nums ink-primary leading-tight mt-1">
                    {heightA > 0 ? `${heightA} cm` : "—"}
                  </div>
                </div>
              </div>

              {playerA && (
                <button
                  type="button"
                  onClick={() => onOpenPlayer(playerA)}
                  className="btn-tonal h-9 px-3.5 rounded-[10px] text-[12.5px] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <ExternalLink className="w-3.5 h-3.5 ink-secondary" />
                  <span>Mở Trình sửa</span>
                </button>
              )}
            </div>

            {/* Center Overlaid Dual-Polygon Radar + Legend + Clone Button */}
            <div className="flex flex-col items-center justify-center gap-3.5 py-1">
              <AttributeRadar
                axes={radarA}
                compareAxes={radarB}
                size={220}
                dark={dark}
              />

              {/* Clear Color Legend */}
              <div className="flex flex-wrap items-center justify-center gap-3 text-[12px]">
                <span className="inline-flex items-center gap-1.5 font-semibold ink-primary">
                  <span className="w-2.5 h-2.5 rounded-full bg-accent shrink-0" />
                  <span className="max-w-[120px] truncate">{shortA}</span>
                </span>
                <span className="ink-muted text-[11px]">vs</span>
                <span className="inline-flex items-center gap-1.5 font-semibold ink-primary">
                  <span className="w-2.5 h-2.5 rounded-full bg-sky-400 shrink-0" />
                  <span className="max-w-[120px] truncate">{shortB}</span>
                </span>
              </div>

              {isGkA !== isGkB && (
                <div
                  className={`px-3 py-1.5 rounded-[10px] text-[11px] font-medium inline-flex items-center gap-1.5 max-w-[290px] text-center leading-snug ${
                    dark
                      ? "bg-amber-500/15 text-amber-300"
                      : "bg-amber-500/14 text-amber-700"
                  }`}
                >
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    So sánh chéo Thủ môn &amp; Cầu thủ sân — các chỉ số đặc thù
                    sẽ lệch vai trò
                  </span>
                </div>
              )}

              {/* 1-Click Clone Attributes A -> B (Inline 2-Step Confirm) */}
              {!confirmClone ? (
                <button
                  type="button"
                  disabled={!connected || cloning || samePlayerSelected}
                  title={!connected ? "Chưa kết nối FM27" : undefined}
                  onClick={() => setConfirmClone(true)}
                  className="btn-primary h-9 px-4 rounded-[10px] text-[12.5px] inline-flex items-center gap-2 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  {cloning ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>Sao chép chỉ số A → B</span>
                </button>
              ) : (
                <div className="surface-elevated rounded-[12px] px-3 py-2.5 flex flex-col items-center gap-2 max-w-[290px] text-center">
                  <span className="text-[11.5px] font-semibold ink-primary leading-snug">
                    Ghi đè chỉ số từ {shortA} sang {shortB}?
                    <span className="block text-[10.5px] font-normal ink-muted mt-0.5">
                      Giá trị gốc của {shortB} sẽ tự động lưu vào Vault.
                    </span>
                  </span>
                  {isGkA !== isGkB && (
                    <div
                      className={`w-full rounded-[8px] px-2.5 py-1.5 text-[10.5px] font-medium flex items-start gap-1.5 text-left leading-snug ${
                        dark
                          ? "bg-amber-500/16 text-amber-300"
                          : "bg-amber-500/14 text-amber-700"
                      }`}
                    >
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>
                        Cảnh báo: {shortA} là {isGkA ? "Thủ môn" : "Cầu thủ sân"}{" "}
                        còn {shortB} là {isGkB ? "Thủ môn" : "Cầu thủ sân"} — chỉ
                        những chỉ số chung mới được ghi đè.
                      </span>
                    </div>
                  )}
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={cloning}
                      onClick={handleCloneConfirmed}
                      className="btn-primary h-7 px-3 rounded-[8px] text-[12px] inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>Xác nhận sao chép</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClone(false)}
                      className="btn-ghost h-7 px-2.5 rounded-[8px] text-[12px] cursor-pointer"
                    >
                      Hủy
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Player B Card */}
            <div className="p-1 space-y-4 lg:text-right">
              <div>
                <div className="flex flex-wrap items-center lg:justify-end gap-2">
                  {playerB && playerB.squadNumber > 0 && (
                    <span className="font-mono-code text-[11.5px] ink-muted tabular-nums">
                      #{playerB.squadNumber}
                    </span>
                  )}
                  <span className="surface-well px-2.5 py-0.5 rounded-full text-[11px] font-semibold ink-secondary">
                    {isGkB
                      ? "Thủ môn"
                      : playerB?.position || "Cầu thủ sân"}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wider ${skyBadge}`}
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-sky-400" />
                    Cầu thủ B
                  </span>
                </div>

                <h2 className="text-[21px] font-bold tracking-tight ink-primary mt-2 leading-tight">
                  {nameB}
                </h2>
                <div className="text-[11.5px] font-mono-code ink-muted mt-0.5 tabular-nums">
                  UID #{entityB.uid}
                  {avgB !== null && (
                    <span className="ml-2 ink-secondary">
                      · TB chỉ số {avgB.toFixed(1)}
                    </span>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2.5 text-left">
                <div className="surface-well rounded-[12px] px-3 py-2.5">
                  <div className="text-[10.5px] font-semibold uppercase tracking-wider ink-muted">
                    CA
                  </div>
                  <div
                    className={`text-[20px] font-bold tabular-nums leading-tight mt-0.5 ${
                      dark ? "text-sky-400" : "text-sky-600"
                    }`}
                  >
                    {caB}
                  </div>
                </div>
                <div
                  className="surface-well rounded-[12px] px-3 py-2.5"
                  title={paBadgeB.isDynamic ? `PA động ${paBadgeB.label}` : undefined}
                >
                  <div className="text-[10.5px] font-semibold uppercase tracking-wider ink-muted">
                    PA
                  </div>
                  <div
                    className={`text-[20px] font-bold tabular-nums leading-tight mt-0.5 ${
                      dark ? "text-amber-400" : "text-amber-600"
                    }`}
                  >
                    {paB}
                  </div>
                  {paBadgeB.isDynamic && paBadgeB.rangeText && (
                    <div className="text-[10px] font-mono-code ink-muted tabular-nums">
                      {paBadgeB.rangeText}
                    </div>
                  )}
                </div>
                <div className="surface-well rounded-[12px] px-3 py-2.5">
                  <div className="text-[10.5px] font-semibold uppercase tracking-wider ink-muted">
                    Chiều cao
                  </div>
                  <div className="text-[18px] font-bold tabular-nums ink-primary leading-tight mt-1">
                    {heightB > 0 ? `${heightB} cm` : "—"}
                  </div>
                </div>
              </div>

              {playerB && (
                <div className="flex lg:justify-end">
                  <button
                    type="button"
                    onClick={() => onOpenPlayer(playerB)}
                    className="btn-tonal h-9 px-3.5 rounded-[10px] text-[12.5px] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <ExternalLink className="w-3.5 h-3.5 ink-secondary" />
                    <span>Mở Trình sửa</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Head-to-Head Category Tabs + Search */}
      <div className="surface-card rounded-[16px] p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {COMPARE_TABS.map((tab) => {
            const active = activeTab === tab.id;
            const count = tabCounts[tab.id];
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`h-8 px-3.5 rounded-[9px] text-[12.5px] font-semibold inline-flex items-center gap-1.5 transition-all cursor-pointer ${
                  active
                    ? "bg-accent"
                    : "surface-well ink-secondary hover:text-[var(--ink-primary)]"
                }`}
              >
                <span>{tab.label}</span>
                {entityA && entityB && (
                  <span
                    className={`font-mono-code text-[11px] tabular-nums ${
                      active ? "opacity-90" : "opacity-70"
                    }`}
                  >
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="surface-well flex items-center gap-2 h-8 px-3 rounded-[9px] w-full sm:w-60">
          <Search className="w-3.5 h-3.5 ink-muted shrink-0" />
          <input
            type="text"
            value={attrSearch}
            onChange={(e) => setAttrSearch(e.target.value)}
            placeholder="Lọc tên chỉ số..."
            className="flex-1 bg-transparent outline-none text-[12px] ink-primary placeholder:opacity-60 min-w-0"
          />
          {attrSearch && (
            <button
              type="button"
              onClick={() => setAttrSearch("")}
              className="ink-muted hover:text-[var(--ink-primary)] cursor-pointer"
              aria-label="Xóa lọc chỉ số"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      {/* Crisp Borderless Head-to-Head Comparison Table */}
      <div className="surface-card rounded-[16px] overflow-hidden">
        {isLoadingEither || !entityA || !entityB ? (
          <div className="p-5 space-y-3">
            <div className="skeleton h-10 rounded-[10px]" />
            {Array.from({ length: 8 }).map((_, idx) => (
              <div key={idx} className="skeleton h-11 rounded-[9px]" />
            ))}
          </div>
        ) : (
          <>
            {/* Summary Score Row */}
            <div className="px-5 py-4 surface-elevated space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
                <div className="flex flex-wrap items-center gap-2 font-semibold tabular-nums">
                  <span
                    className={`px-2.5 py-0.5 rounded-[7px] ${emeraldBadge}`}
                  >
                    {shortA} thắng {scoreSummary.winsA} chỉ số
                  </span>
                  <span className="ink-muted">·</span>
                  <span className="surface-well px-2.5 py-0.5 rounded-[7px] ink-secondary">
                    Hòa {scoreSummary.ties}
                  </span>
                  <span className="ink-muted">·</span>
                  <span className={`px-2.5 py-0.5 rounded-[7px] ${skyBadge}`}>
                    {shortB} thắng {scoreSummary.winsB} chỉ số
                  </span>
                </div>

                <span className="text-[11.5px] font-mono-code ink-muted tabular-nums">
                  Tổng {visibleRows.length} chỉ số đối chiếu
                </span>
              </div>

              {/* Split Tug-of-War Ratio Bar */}
              {visibleRows.length > 0 && (
                <div className="h-2 rounded-full surface-well overflow-hidden flex gap-0.5">
                  {scoreSummary.winsA > 0 && (
                    <div
                      className="h-full bg-emerald-500 rounded-l-full transition-all duration-300"
                      style={{ width: `${scoreSummary.pctA}%` }}
                    />
                  )}
                  {scoreSummary.ties > 0 && (
                    <div
                      className={`h-full transition-all duration-300 ${
                        dark ? "bg-slate-600/70" : "bg-slate-400/50"
                      }`}
                      style={{ width: `${scoreSummary.pctTie}%` }}
                    />
                  )}
                  {scoreSummary.winsB > 0 && (
                    <div
                      className="h-full bg-sky-400 rounded-r-full transition-all duration-300"
                      style={{ width: `${scoreSummary.pctB}%` }}
                    />
                  )}
                </div>
              )}
            </div>

            {visibleRows.length === 0 ? (
              <div className="py-12 px-6 text-center">
                <div className="w-11 h-11 rounded-[13px] surface-elevated mx-auto flex items-center justify-center mb-3">
                  {activeTab === "diff" ? (
                    <Sparkles className="w-5 h-5 text-accent" />
                  ) : (
                    <User className="w-5 h-5 ink-muted" />
                  )}
                </div>
                <p className="text-[14px] font-semibold ink-primary">
                  {activeTab === "diff"
                    ? "Hai cầu thủ có chỉ số hoàn toàn giống nhau"
                    : "Không có chỉ số đối chiếu trong mục này"}
                </p>
                <p className="text-[12px] ink-muted mt-1">
                  {attrSearch.trim()
                    ? "Thử xóa từ khóa lọc tên chỉ số."
                    : "Thử chọn tab chỉ số khác hoặc đổi cặp cầu thủ."}
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <div className="min-w-[568px]">
                  {/* Table Header Strip (Zero Borders) */}
                  <div className="px-5 py-2.5 surface-well grid grid-cols-[minmax(140px,1.5fr)_76px_minmax(120px,1.4fr)_76px_76px] items-center gap-3 text-[11px] font-bold uppercase tracking-wider ink-muted">
                    <div>Chỉ số</div>
                    <div className="text-right truncate text-accent">
                      {shortA}
                    </div>
                    <div className="text-center">Biểu đồ đối chiếu</div>
                    <div className="text-center">Chênh lệch</div>
                    <div
                      className={`text-left truncate ${
                        dark ? "text-sky-400" : "text-sky-600"
                      }`}
                    >
                      {shortB}
                    </div>
                  </div>

                  {/* Comparison Rows */}
                  <div className="pb-1">
                    {visibleRows.map((row) => {
                      const aWins = row.lowerIsBetter
                        ? row.delta < 0
                        : row.delta > 0;
                      const bWins = row.lowerIsBetter
                        ? row.delta > 0
                        : row.delta < 0;
                      const deltaSign = row.delta > 0 ? "+" : "−";
                      const pctA = Math.max(
                        0,
                        Math.min(100, (Math.max(0, row.valA) / row.maxScale) * 100)
                      );
                      const pctB = Math.max(
                        0,
                        Math.min(100, (Math.max(0, row.valB) / row.maxScale) * 100)
                      );

                      return (
                        <div
                          key={row.key}
                          className="row-zebra row-interactive px-5 py-2.5 grid grid-cols-[minmax(140px,1.5fr)_76px_minmax(120px,1.4fr)_76px_76px] items-center gap-3"
                        >
                          {/* Attribute Name + Section */}
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="text-[13px] font-semibold ink-primary truncate">
                                {row.name}
                              </span>
                              {row.lowerIsBetter && (
                                <span
                                  className={`px-1.5 py-0.5 rounded-[5px] text-[9.5px] font-semibold shrink-0 ${
                                    dark
                                      ? "bg-amber-500/14 text-amber-300"
                                      : "bg-amber-500/14 text-amber-700"
                                  }`}
                                >
                                  Thấp hơn tốt hơn
                                </span>
                              )}
                              {row.isDynamicPa && (
                                <span
                                  className={`px-1.5 py-0.5 rounded-[5px] text-[9.5px] font-semibold shrink-0 ${
                                    dark
                                      ? "bg-amber-500/14 text-amber-300"
                                      : "bg-amber-500/14 text-amber-700"
                                  }`}
                                >
                                  PA động
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] ink-muted truncate">
                              {row.subGroup}
                            </div>
                          </div>

                          {/* Val A */}
                          <div className="flex justify-end">
                            <span
                              title={row.tooltipA}
                              className={`min-w-[44px] text-center px-2 py-1 rounded-[7px] font-mono-code text-[13px] font-bold tabular-nums leading-tight ${
                                aWins ? emeraldStrong : "ink-secondary"
                              }`}
                            >
                              <span className="block">{row.displayA}</span>
                              {row.subDisplayA && (
                                <span className="block text-[9.5px] font-medium opacity-75">
                                  {row.subDisplayA}
                                </span>
                              )}
                            </span>
                          </div>

                          {/* Visual Comparative Bar (Dual Stacked Proportional Bars) */}
                          <div className="space-y-1.5 px-1">
                            <div className="surface-well h-1.5 rounded-full overflow-hidden">
                              <div
                                className={`h-full rounded-full transition-all duration-300 ${
                                  aWins
                                    ? "bg-emerald-500"
                                    : dark
                                    ? "bg-emerald-500/45"
                                    : "bg-emerald-500/50"
                                }`}
                                style={{ width: `${pctA}%` }}
                              />
                            </div>
                            <div className="surface-well h-1.5 rounded-full overflow-hidden">
                              <div
                                className={`h-full rounded-full transition-all duration-300 ${
                                  bWins
                                    ? "bg-sky-400"
                                    : dark
                                    ? "bg-sky-400/45"
                                    : "bg-sky-500/50"
                                }`}
                                style={{ width: `${pctB}%` }}
                              />
                            </div>
                          </div>

                          {/* Delta Pill */}
                          <div className="flex justify-center">
                            {aWins ? (
                              <span
                                title={
                                  row.isDynamicPa
                                    ? `${shortA} ước tính cao hơn (PA động)`
                                    : row.lowerIsBetter
                                    ? `${shortA} tốt hơn (thấp hơn tốt hơn)`
                                    : `${shortA} tốt hơn`
                                }
                                className={`px-2.5 py-0.5 rounded-full font-mono-code text-[11.5px] font-bold tabular-nums ${emeraldBadge}`}
                              >
                                {deltaSign}
                                {formatDeltaNum(row.delta)}
                              </span>
                            ) : bWins ? (
                              <span
                                title={
                                  row.isDynamicPa
                                    ? `${shortB} ước tính cao hơn (PA động)`
                                    : row.lowerIsBetter
                                    ? `${shortB} tốt hơn (thấp hơn tốt hơn)`
                                    : `${shortB} tốt hơn`
                                }
                                className={`px-2.5 py-0.5 rounded-full font-mono-code text-[11.5px] font-bold tabular-nums ${skyBadge}`}
                              >
                                {deltaSign}
                                {formatDeltaNum(row.delta)}
                              </span>
                            ) : (
                              <span className="surface-well px-2.5 py-0.5 rounded-full font-mono-code text-[11.5px] font-semibold ink-muted">
                                =
                              </span>
                            )}
                          </div>

                          {/* Val B */}
                          <div className="flex justify-start">
                            <span
                              title={row.tooltipB}
                              className={`min-w-[44px] text-center px-2 py-1 rounded-[7px] font-mono-code text-[13px] font-bold tabular-nums leading-tight ${
                                bWins ? skyStrong : "ink-secondary"
                              }`}
                            >
                              <span className="block">{row.displayB}</span>
                              {row.subDisplayB && (
                                <span className="block text-[9.5px] font-medium opacity-75">
                                  {row.subDisplayB}
                                </span>
                              )}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};
