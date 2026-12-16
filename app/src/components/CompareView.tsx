import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeftRight,
  ArrowUpRight,
  BarChart3,
  Check,
  ChevronDown,
  Copy,
  Flame,
  Globe,
  Layers,
  Loader2,
  RefreshCw,
  Scale,
  Search,
  SlidersHorizontal,
  Sparkles,
  TrendingUp,
  User,
  Users,
  X,
  Zap,
} from "lucide-react";
import { bridgeApi } from "../api";
import type {
  CustomWeightProfile,
  EntityKind,
  EntityResponse,
  FieldItem,
  GlobalSearchResult,
  HeightUnit,
  ScanItem,
  SquadPlayer,
  ToastMsg,
  WagePeriod,
  WeightUnit,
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
import {
  cleanPathLabel,
  extractCurrencySymbol,
  matchesQuery,
  normalizeSearch,
} from "../utils/text";
import {
  formatHeightByUnit,
  formatWageByPeriod,
  formatWeightByUnit,
} from "../utils/displayUnits";
import {
  getWomenBadgeClass,
  inferIsWomenEntity,
  matchesGenderFilter,
  type GenderFilter,
} from "../utils/gender";
import { AttributeRadar } from "./AttributeRadar";
import {
  AttributePizzaChart,
  computePizzaData,
} from "./charts/AttributePizzaChart";
import { PercentileProfileCard } from "./charts/PercentileProfileCard";
import { GameAvatar } from "./GameAvatar";
import { PeakCaProjectionCard } from "./entity/PeakCaProjectionCard";
import { PersonIntelCard } from "./entity/PersonIntelCard";
import {
  computePlayerPercentileProfile,
  parseWageNumeric,
  resolvePercentilePeers,
  type PercentilePlayerInput,
} from "../utils/customAnalytics";
import {
  computePlayerMetaScore,
  extractNumericAttrsFromFields,
  getMetaVerdictBadgeClass,
} from "../utils/metaScore";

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
  onGlobalSearch?: (query: string) => Promise<GlobalSearchResult[]>;
  scoutedPlayers?: ScanItem[];
  cacheVersion?: number;
  currencySymbol?: string;
  wagePeriod?: WagePeriod;
  heightUnit?: HeightUnit;
  weightUnit?: WeightUnit;
  onOpenRelatedEntity?: (
    refKey: string,
    kind: EntityKind,
    name: string,
    uid?: number
  ) => void;
  customWeightProfile?: CustomWeightProfile | null;
  onOpenRoleWeightEditor?: () => void;
  squadPool?: SquadPlayer[];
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
  { id: "diff", label: "Chỉ khác biệt" },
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

const RADAR_AXIS_VI_LABELS: Record<string, string> = {
  TEC: "Kỹ thuật",
  ATT: "Tấn công",
  SPD: "Tốc độ",
  PHY: "Thể chất",
  DEF: "Phòng ngự",
  MEN: "Tinh thần",
  REF: "Phản xạ",
  HAN: "Bắt bóng",
  AER: "Bóng bổng",
  COM: "Chỉ huy",
  KIC: "Phát bóng",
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

interface CompareDisplayUnits {
  wagePeriod: WagePeriod;
  heightUnit: HeightUnit;
  weightUnit: WeightUnit;
  currencySymbol: string;
}

function formatNumericVal(
  v: number,
  f: FieldItem,
  units?: CompareDisplayUnits
): string {
  if (units) {
    if (f.semanticType === "wage") {
      const formatted = formatWageByPeriod(
        v,
        units.currencySymbol,
        units.wagePeriod
      );
      if (formatted) return formatted;
    }
    if (f.semanticType === "measurement") {
      const unitLower = (f.unit || "").toLowerCase();
      const normName = normalizeSearch(f.name);
      if (unitLower === "cm" || /\b(chieu cao|height)\b/i.test(normName)) {
        return formatHeightByUnit(v, units.heightUnit);
      }
      if (unitLower === "kg" || /\b(can nang|weight)\b/i.test(normName)) {
        return formatWeightByUnit(v, units.weightUnit);
      }
    }
  }
  if (Math.abs(v) >= 1000) return v.toLocaleString("en-US");
  if (f.semanticType === "percentage") return `${v}%`;
  return String(v);
}

function formatDeltaNum(n: number): string {
  const abs = Math.abs(n);
  if (abs >= 1000) return abs.toLocaleString("en-US");
  return Number.isInteger(abs) ? String(abs) : abs.toFixed(1);
}

function extractEntityWeightKg(entity: EntityResponse | null): number {
  if (!entity) return 0;
  for (const f of entity.fields) {
    const isWeight =
      (f.semanticType === "measurement" &&
        (f.unit || "").toLowerCase() === "kg") ||
      /\b(can nang|weight)\b/i.test(normalizeSearch(f.name));
    if (!isWeight) continue;
    const n = Number(f.value);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return 0;
}

function extractEntityWeeklyWage(
  entity: EntityResponse | null,
  fallbackWage?: string | number
): string | number | undefined {
  if (entity) {
    for (const f of entity.fields) {
      const norm = normalizeSearch(f.name);
      if (
        f.semanticType === "wage" ||
        /^(luong|muc luong|luong tuan|luong co ban|wage|weekly wage|salary)$/i.test(
          norm
        )
      ) {
        const raw = f.value?.trim() || f.displayValue?.trim();
        if (raw) return raw;
      }
    }
  }
  return fallbackWage;
}

function extractEntityAge(
  entity: EntityResponse | null,
  fallbackAge?: number
): number | undefined {
  if (
    typeof fallbackAge === "number" &&
    Number.isFinite(fallbackAge) &&
    fallbackAge > 0
  ) {
    return Math.round(fallbackAge);
  }
  if (!entity) return undefined;
  for (const f of entity.fields) {
    const norm = normalizeSearch(f.name);
    if (/^(age|tuoi)$/i.test(norm)) {
      const val = Number(f.value);
      if (Number.isFinite(val) && val >= 14 && val <= 60) {
        return Math.round(val);
      }
    }
  }
  return undefined;
}

function toCleanAttrRecord(
  attrs: Partial<Record<string, number>>
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(attrs)) {
    if (typeof v === "number" && Number.isFinite(v)) {
      out[k] = v;
    }
  }
  return out;
}

function buildComparisonRows(
  entityA: EntityResponse,
  entityB: EntityResponse,
  units?: CompareDisplayUnits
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
          : paBadgeA?.label ?? formatNumericVal(rawValA, fa, units)
        : formatNumericVal(rawValA, fa, units),
      displayB: isPaField
        ? paBadgeB?.isDynamic
          ? String(rawValB)
          : paBadgeB?.label ?? formatNumericVal(rawValB, fb, units)
        : formatNumericVal(rawValB, fb, units),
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

function inferEntityPosition(entity: EntityResponse | null, fallbackPos?: string): string {
  if (fallbackPos && fallbackPos.trim()) return fallbackPos.trim();
  if (!entity) return "";
  for (const f of entity.fields) {
    const n = normalizeSearch(f.name);
    if (
      (f.kind === "string" || f.kind === "enum") &&
      /\b(position|vi tri)\b/.test(n) &&
      f.value.trim()
    ) {
      return f.value.trim();
    }
  }
  const posRatings: Array<{ label: string; rating: number }> = [];
  for (const f of entity.fields) {
    if (classifyEditorTab(f, "person", true) !== "positions") continue;
    const n = normalizeSearch(f.name);
    if (/\b(foot|chan|thuan)\b/.test(n)) continue;
    const v = Number(f.value);
    if (Number.isFinite(v) && v >= 15) {
      posRatings.push({ label: f.name.trim(), rating: v });
    }
  }
  if (posRatings.length === 0) return "";
  posRatings.sort((a, b) => b.rating - a.rating);
  const topRating = posRatings[0].rating;
  return posRatings
    .filter((p) => p.rating >= Math.max(18, topRating - 1))
    .slice(0, 2)
    .map((p) => p.label)
    .join(", ");
}

function scanItemToComparePlayer(
  item: ScanItem
): SquadPlayer & { clubName?: string; isFemale?: boolean } {
  return {
    refKey: item.refKey,
    uid: item.uid,
    name: item.name,
    sortName: item.name,
    ca: item.ca ?? 0,
    pa: item.pa ?? 0,
    height: 0,
    squadNumber: 0,
    position: item.position ?? "",
    age: item.age,
    nationality: item.nationality,
    wage: item.wage,
    clubName: item.clubName,
    isFemale: item.isFemale,
  };
}

function globalResultToComparePlayer(
  r: GlobalSearchResult
): SquadPlayer & { clubName?: string; isGlobalStub?: boolean; isFemale?: boolean } {
  return {
    refKey: r.refKey,
    uid: r.uid,
    name: r.name,
    sortName: r.name,
    ca: 0,
    pa: 0,
    height: 0,
    squadNumber: 0,
    position: "",
    clubName: r.category && !/^person$/i.test(r.category) ? r.category : undefined,
    isGlobalStub: true,
    isFemale: r.isFemale,
  };
}

type PickerOptionItem = {
  player: SquadPlayer & {
    clubName?: string;
    isGlobalStub?: boolean;
    isFemale?: boolean;
  };
  source: "squad" | "scout" | "global";
};

interface PlayerPickerProps {
  label: string;
  slotTone: "accent" | "sky";
  selected: (SquadPlayer & { clubName?: string; isFemale?: boolean }) | null;
  otherRefKey: string;
  squadPlayers: SquadPlayer[];
  scoutPlayers: Array<SquadPlayer & { clubName?: string; isFemale?: boolean }>;
  connected?: boolean;
  onGlobalSearch?: (query: string) => Promise<GlobalSearchResult[]>;
  disabled?: boolean;
  onSelect: (p: SquadPlayer & { clubName?: string; isFemale?: boolean }) => void;
  onSwap: () => void;
  dark: boolean;
}

const PlayerPicker: React.FC<PlayerPickerProps> = ({
  label,
  slotTone,
  selected,
  otherRefKey,
  squadPlayers,
  scoutPlayers,
  connected = true,
  onGlobalSearch,
  disabled = false,
  onSelect,
  onSwap,
  dark,
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [genderFilter, setGenderFilter] = useState<GenderFilter>("all");
  const [highlightIdx, setHighlightIdx] = useState(0);
  const [globalResults, setGlobalResults] = useState<GlobalSearchResult[]>([]);
  const [globalLoading, setGlobalLoading] = useState(false);
  const [globalError, setGlobalError] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const searchSeqRef = useRef(0);
  const onGlobalSearchRef = useRef(onGlobalSearch);
  onGlobalSearchRef.current = onGlobalSearch;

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
    setGlobalResults([]);
    setGlobalLoading(false);
    setGlobalError(null);
    const timer = setTimeout(() => inputRef.current?.focus(), 20);
    return () => clearTimeout(timer);
  }, [open]);

  // Debounced native FM27 Global Search across ALL players in save when query >= 2 chars
  const triggerGlobalSearch = useCallback(
    async (raw: string) => {
      const fn = onGlobalSearchRef.current;
      const trimmed = raw.trim();
      if (!fn || !connected || trimmed.length < 2) {
        setGlobalResults([]);
        setGlobalLoading(false);
        setGlobalError(null);
        return;
      }
      const seq = ++searchSeqRef.current;
      setGlobalLoading(true);
      setGlobalError(null);
      try {
        const res = await fn(trimmed);
        if (searchSeqRef.current !== seq) return;
        const people = (Array.isArray(res) ? res : []).filter(
          (r) => r && r.kind === "person" && Boolean(r.refKey)
        );
        setGlobalResults(people);
      } catch (err) {
        if (searchSeqRef.current !== seq) return;
        setGlobalResults([]);
        setGlobalError(
          err instanceof Error ? err.message : "Không thể tìm kiếm toàn save."
        );
      } finally {
        if (searchSeqRef.current === seq) {
          setGlobalLoading(false);
        }
      }
    },
    [connected]
  );

  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (!onGlobalSearch || !connected || trimmed.length < 2) {
      searchSeqRef.current += 1;
      setGlobalResults([]);
      setGlobalLoading(false);
      setGlobalError(null);
      return;
    }
    const timer = setTimeout(() => {
      void triggerGlobalSearch(trimmed);
    }, 240);
    return () => clearTimeout(timer);
  }, [open, query, connected, onGlobalSearch, triggerGlobalSearch]);

  const { squadMatches, scoutMatches, globalMatches, flatOptions } = useMemo(() => {
    const trimmed = query.trim();
    const seenKeys = new Set<string>();
    const seenUids = new Set<number>();

    const register = (p: { refKey: string; uid: number }) => {
      if (p.refKey) seenKeys.add(p.refKey);
      if (p.uid > 0) seenUids.add(p.uid);
    };
    const isSeen = (p: { refKey: string; uid: number }) =>
      (p.refKey && seenKeys.has(p.refKey)) || (p.uid > 0 && seenUids.has(p.uid));

    const matchLocal = (p: SquadPlayer & { clubName?: string }) => {
      if (!trimmed) return true;
      const numPart = p.squadNumber > 0 ? `#${p.squadNumber} ${p.squadNumber}` : "";
      return matchesQuery(
        `${p.name} ${p.sortName} ${p.position} ${p.clubName ?? ""} ${p.uid} ${numPart}`,
        trimmed
      );
    };

    const sMatches: PickerOptionItem[] = [];
    for (const p of squadPlayers) {
      if (
        !matchLocal(p) ||
        !matchesGenderFilter(
          { name: p.name, kind: "person", isFemale: (p as { isFemale?: boolean }).isFemale },
          genderFilter
        ) ||
        isSeen(p)
      ) {
        continue;
      }
      register(p);
      sMatches.push({ player: p, source: "squad" });
    }

    const scMatches: PickerOptionItem[] = [];
    for (const p of scoutPlayers) {
      if (
        !matchLocal(p) ||
        !matchesGenderFilter(
          { name: p.name, kind: "person", isFemale: p.isFemale },
          genderFilter
        ) ||
        isSeen(p)
      ) {
        continue;
      }
      register(p);
      scMatches.push({ player: p, source: "scout" });
    }

    const gMatches: PickerOptionItem[] = [];
    for (const r of globalResults) {
      if (!matchesGenderFilter(r, genderFilter) || isSeen(r)) continue;
      register(r);
      gMatches.push({
        player: globalResultToComparePlayer(r),
        source: "global",
      });
    }

    return {
      squadMatches: sMatches,
      scoutMatches: scMatches,
      globalMatches: gMatches,
      flatOptions: [...sMatches, ...scMatches, ...gMatches],
    };
  }, [squadPlayers, scoutPlayers, globalResults, query, genderFilter]);

  useEffect(() => {
    setHighlightIdx(0);
  }, [query, genderFilter, globalResults.length]);

  const safeHighlight = flatOptions.length
    ? Math.min(highlightIdx, flatOptions.length - 1)
    : 0;

  useEffect(() => {
    if (!open || flatOptions.length === 0) return;
    optionRefs.current[safeHighlight]?.scrollIntoView({ block: "nearest" });
  }, [open, safeHighlight, flatOptions.length]);

  const choosePlayer = useCallback(
    (p: SquadPlayer & { clubName?: string }) => {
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
        if (!flatOptions.length) return 0;
        const cur = Math.min(i, flatOptions.length - 1);
        return (cur + 1) % flatOptions.length;
      });
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlightIdx((i) => {
        if (!flatOptions.length) return 0;
        const cur = Math.min(i, flatOptions.length - 1);
        return (cur - 1 + flatOptions.length) % flatOptions.length;
      });
    } else if (e.key === "Enter") {
      const target = flatOptions[safeHighlight];
      if (target) {
        e.preventDefault();
        choosePlayer(target.player);
      } else if (
        query.trim().length >= 2 &&
        onGlobalSearch &&
        connected &&
        !globalLoading
      ) {
        e.preventDefault();
        void triggerGlobalSearch(query);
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
  const hasStats = Boolean(selected && (selected.ca > 0 || selected.pa > 0));

  const renderOptionRow = (item: PickerOptionItem, flatIdx: number) => {
    const p = item.player;
    const isSelected =
      selected?.refKey === p.refKey ||
      Boolean(selected && selected.uid > 0 && p.uid > 0 && selected.uid === p.uid);
    const isOther = otherRefKey === p.refKey;
    const isHighlighted = flatIdx === safeHighlight;
    const showStats = p.ca > 0 || p.pa > 0;
    return (
      <button
        key={`${item.source}::${p.refKey}`}
        ref={(el) => {
          optionRefs.current[flatIdx] = el;
        }}
        type="button"
        onMouseEnter={() => setHighlightIdx(flatIdx)}
        onFocus={() => setHighlightIdx(flatIdx)}
        onClick={() => choosePlayer(p)}
        className={`w-full px-2.5 py-1.5 rounded-lg flex items-center justify-between gap-2 text-left transition-colors cursor-pointer ${
          isSelected
            ? "bg-accent-soft"
            : isHighlighted
            ? "surface-elevated"
            : "row-interactive"
        }`}
      >
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span
              className={`text-[12.5px] font-semibold truncate ${
                isSelected ? "text-accent" : "ink-primary"
              }`}
            >
              {p.name}
            </span>
            {inferIsWomenEntity({
              name: p.name,
              kind: "person",
              isFemale: p.isFemale,
            }) && (
              <span
                title="Cầu thủ nữ (Women's Football)"
                className={`px-1.5 py-0.5 rounded-full text-[9.5px] font-semibold leading-none shrink-0 whitespace-nowrap ${getWomenBadgeClass(
                  dark
                )}`}
              >
                Nữ
              </span>
            )}
            {isOther && (
              <span className="surface-well px-1.5 py-0.5 rounded-md text-[9.5px] ink-muted shrink-0">
                Hoán đổi
              </span>
            )}
          </div>
          <div className="text-[10.5px] ink-muted tabular-nums truncate">
            {p.position || (item.source === "global" ? "Cầu thủ / Nhân sự" : "Cầu thủ")}
            {p.clubName ? ` · ${p.clubName}` : ""}
            {p.squadNumber > 0 ? ` · #${p.squadNumber}` : ""}
            {p.uid > 0 ? ` · UID #${p.uid}` : ""}
          </div>
        </div>

        {showStats ? (
          <div className="flex items-center gap-1 shrink-0 font-mono-code text-[11px] tabular-nums">
            <span className="bg-accent-soft text-accent px-1.5 py-0.5 rounded-md font-bold">
              {p.ca}
            </span>
            <span
              title={
                formatPotentialBadge(p.pa).isDynamic
                  ? `PA động ${formatPotentialBadge(p.pa).label}`
                  : undefined
              }
              className={`px-1.5 py-0.5 rounded-md font-semibold ${
                dark
                  ? "bg-sky-500/14 text-sky-400"
                  : "bg-sky-600/12 text-sky-700"
              }`}
            >
              {formatPotentialBadge(p.pa).label}
            </span>
          </div>
        ) : (
          <span
            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-semibold shrink-0 ${
              dark
                ? "bg-sky-500/14 text-sky-300"
                : "bg-sky-600/12 text-sky-700"
            }`}
          >
            <Globe className="w-2.5 h-2.5" />
            Toàn save
          </span>
        )}
      </button>
    );
  };

  let runningIdx = 0;

  return (
    <div ref={containerRef} className="relative flex-1 min-w-0">
      <button
        type="button"
        disabled={disabled}
        title={
          selected
            ? `${selected.name}${selected.position ? ` · ${selected.position}` : ""}${
                hasStats
                  ? ` · CA ${selected.ca} / PA ${formatPotentialBadge(selected.pa).label}`
                  : ""
              }`
            : undefined
        }
        onClick={() => {
          if (disabled) return;
          setOpen((o) => !o);
        }}
        className="w-full h-9 surface-well hover:bg-[var(--bg-well-focus)] rounded-lg px-2.5 flex items-center justify-between gap-2 text-left transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed min-w-0"
      >
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <span
            className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider inline-flex items-center gap-1 shrink-0 ${badgeTone}`}
          >
            <span className={`w-1.5 h-1.5 rounded-full ${dotTone}`} />
            {label}
          </span>

          {selected ? (
            <div className="flex items-center gap-1.5 min-w-0 flex-1">
              <span className="text-[12.5px] font-bold ink-primary truncate min-w-0">
                {selected.name}
              </span>
              {inferIsWomenEntity({
                name: selected.name,
                kind: "person",
                isFemale: selected.isFemale,
              }) && (
                <span
                  title="Cầu thủ nữ (Women's Football)"
                  className={`px-1.5 py-0.5 rounded-full text-[9.5px] font-semibold leading-none shrink-0 whitespace-nowrap ${getWomenBadgeClass(
                    dark
                  )}`}
                >
                  Nữ
                </span>
              )}
              {hasStats ? (
                <span className="text-[10.5px] ink-muted tabular-nums shrink-0 hidden md:inline">
                  CA {selected.ca} · PA {formatPotentialBadge(selected.pa).label}
                </span>
              ) : selected.uid > 0 ? (
                <span className="text-[10.5px] ink-muted tabular-nums shrink-0 hidden md:inline">
                  UID #{selected.uid}
                </span>
              ) : null}
            </div>
          ) : (
            <span className="text-[12px] ink-muted">Chọn cầu thủ bất kỳ...</span>
          )}
        </div>

        <ChevronDown
          className={`w-3.5 h-3.5 ink-muted shrink-0 transition-transform ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>

      {open && !disabled && (
        <div
          onKeyDown={handleDropdownKeyDown}
          className="surface-modal rounded-xl p-1.5 absolute left-0 right-0 top-[calc(100%+5px)] z-40 shadow-[var(--shadow-float)] animate-enter"
        >
          <div className="surface-well flex items-center gap-2 h-8 px-2.5 rounded-lg mb-1.5">
            {globalLoading ? (
              <Loader2 className="w-3.5 h-3.5 text-accent animate-spin shrink-0" />
            ) : (
              <Search className="w-3.5 h-3.5 ink-muted shrink-0" />
            )}
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={
                onGlobalSearch
                  ? "Tìm toàn bộ cầu thủ trong save (tên, CLB, UID)..."
                  : "Tìm tên, vị trí, UID..."
              }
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

          <div className="px-0.5 pb-1.5 flex items-center justify-between gap-2">
            <div
              role="group"
              aria-label="Lọc giới tính cầu thủ"
              className="surface-well inline-flex p-0.5 rounded-lg items-center gap-0.5"
            >
              {(
                [
                  { id: "all", label: "Nam & Nữ" },
                  { id: "male", label: "Nam" },
                  { id: "female", label: "Nữ (Women)" },
                ] as Array<{ id: GenderFilter; label: string }>
              ).map((g) => {
                const active = genderFilter === g.id;
                return (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => setGenderFilter(g.id)}
                    className={`h-6 px-2 rounded-[6px] text-[10.5px] font-semibold transition cursor-pointer whitespace-nowrap inline-flex items-center ${
                      active
                        ? g.id === "female"
                          ? getWomenBadgeClass(dark)
                          : dark
                          ? "surface-elevated ink-primary"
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

          {onGlobalSearch && query.trim().length < 2 && (
            <div className="px-2 pb-1.5 flex items-center gap-1.5 text-[10.5px] ink-muted">
              <Globe className="w-3 h-3 text-accent shrink-0" />
              <span className="truncate">
                Gõ từ 2 ký tự để tìm cầu thủ bất kỳ trên toàn save FM27 (Mbappé, Yamal, Haaland…)
              </span>
            </div>
          )}

          <div className="max-h-72 overflow-y-auto space-y-1.5 pr-0.5">
            {squadMatches.length > 0 && (
              <div className="space-y-0.5">
                <div className="px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ink-muted flex items-center justify-between">
                  <span>Đội hình CLB</span>
                  <span className="font-mono-code tabular-nums">{squadMatches.length}</span>
                </div>
                {squadMatches.map((item) => renderOptionRow(item, runningIdx++))}
              </div>
            )}

            {scoutMatches.length > 0 && (
              <div className="space-y-0.5">
                <div className="px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-accent flex items-center justify-between">
                  <span>Genie Scout · Đã chọn</span>
                  <span className="font-mono-code tabular-nums">{scoutMatches.length}</span>
                </div>
                {scoutMatches.map((item) => renderOptionRow(item, runningIdx++))}
              </div>
            )}

            {onGlobalSearch && query.trim().length >= 2 && (
              <div className="space-y-0.5">
                <div className="px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ink-secondary flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1">
                    <Globe className="w-3 h-3 text-accent" />
                    Toàn bộ Database FM27
                  </span>
                  {globalLoading ? (
                    <span className="text-[10px] font-medium text-accent">Đang tìm...</span>
                  ) : (
                    <span className="font-mono-code tabular-nums ink-muted">
                      {globalMatches.length}
                    </span>
                  )}
                </div>

                {globalError ? (
                  <div className="px-2.5 py-2 rounded-lg surface-well text-[11px] text-rose-400">
                    {globalError}
                  </div>
                ) : globalMatches.length > 0 ? (
                  globalMatches.map((item) => renderOptionRow(item, runningIdx++))
                ) : !globalLoading ? (
                  <div className="px-2.5 py-2 text-[11px] ink-muted">
                    {connected
                      ? `Không có thêm cầu thủ nào ngoài CLB khớp "${query.trim()}".`
                      : "Chưa kết nối FM27 để tìm toàn save."}
                  </div>
                ) : null}
              </div>
            )}

            {flatOptions.length === 0 && !globalLoading && (
              <div className="py-5 text-center text-[11.5px] ink-muted">
                Không tìm thấy cầu thủ phù hợp
              </div>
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
  onGlobalSearch,
  scoutedPlayers = [],
  cacheVersion,
  currencySymbol,
  wagePeriod,
  heightUnit,
  weightUnit,
  onOpenRelatedEntity,
  customWeightProfile = null,
  onOpenRoleWeightEditor,
  squadPool,
}) => {
  const activeWagePeriod: WagePeriod = wagePeriod ?? "weekly";
  const activeHeightUnit: HeightUnit = heightUnit ?? "cm";
  const activeWeightUnit: WeightUnit = weightUnit ?? "kg";
  const [showRamIntel, setShowRamIntel] = useState(true);
  const [showPeakProjection, setShowPeakProjection] = useState(true);
  const [showPercentiles, setShowPercentiles] = useState(true);
  const [externalPlayers, setExternalPlayers] = useState<
    Array<SquadPlayer & { clubName?: string }>
  >([]);

  // Build deduplicated pools: Club squad first, then Genie Scout + externally picked global players.
  const { squadSorted, scoutPool, allPlayers, uidToRefKey } = useMemo(() => {
    const map = new Map<string, SquadPlayer & { clubName?: string }>();
    const byUid = new Map<number, string>();
    const squadList: SquadPlayer[] = [];
    const extList: Array<SquadPlayer & { clubName?: string }> = [];

    const sortByAbility = <T extends SquadPlayer>(arr: T[]) =>
      arr.sort(
        (a, b) =>
          b.ca - a.ca ||
          effectivePotential(b.pa) - effectivePotential(a.pa) ||
          a.name.localeCompare(b.name, "vi")
      );

    for (const p of squad) {
      if (!p?.refKey) continue;
      if (p.uid > 0 && byUid.has(p.uid)) continue;
      map.set(p.refKey, p);
      if (p.uid > 0) byUid.set(p.uid, p.refKey);
      squadList.push(p);
    }

    const addExternal = (p: SquadPlayer & { clubName?: string }) => {
      if (!p?.refKey) return;
      if (map.has(p.refKey)) return;
      if (p.uid > 0 && byUid.has(p.uid)) return;
      map.set(p.refKey, p);
      if (p.uid > 0) byUid.set(p.uid, p.refKey);
      extList.push(p);
    };

    for (const p of externalPlayers) addExternal(p);
    for (const p of initialPlayers) addExternal(p);
    for (const item of scoutedPlayers) {
      if (item.kind === "player" || item.kind === "staff") {
        addExternal(scanItemToComparePlayer(item));
      }
    }

    sortByAbility(squadList);
    sortByAbility(extList);
    const combined = sortByAbility(Array.from(map.values()));
    return {
      squadSorted: squadList,
      scoutPool: extList,
      allPlayers: combined,
      uidToRefKey: byUid,
    };
  }, [squad, initialPlayers, externalPlayers, scoutedPlayers]);

  const upsertExternalPlayer = useCallback(
    (candidate: SquadPlayer & { clubName?: string }) => {
      if (!candidate.refKey) return;
      setExternalPlayers((prev) => {
        const idx = prev.findIndex(
          (p) =>
            p.refKey === candidate.refKey ||
            (candidate.uid > 0 && p.uid === candidate.uid)
        );
        if (idx >= 0) {
          const cur = prev[idx];
          const merged: SquadPlayer & { clubName?: string } = {
            ...cur,
            ...candidate,
            refKey: cur.refKey || candidate.refKey,
            ca: candidate.ca > 0 ? candidate.ca : cur.ca,
            pa: candidate.pa !== 0 ? candidate.pa : cur.pa,
            height: candidate.height > 0 ? candidate.height : cur.height,
            squadNumber:
              candidate.squadNumber > 0 ? candidate.squadNumber : cur.squadNumber,
            position: candidate.position || cur.position,
            clubName: candidate.clubName || cur.clubName,
          };
          if (
            cur.refKey === merged.refKey &&
            cur.name === merged.name &&
            cur.ca === merged.ca &&
            cur.pa === merged.pa &&
            cur.height === merged.height &&
            cur.position === merged.position
          ) {
            return prev;
          }
          const next = [...prev];
          next[idx] = merged;
          return next;
        }
        return [candidate, ...prev];
      });
    },
    []
  );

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

  const defaultAutoPool = useMemo(
    () => (squadSorted.length > 0 ? squadSorted : allPlayers),
    [squadSorted, allPlayers]
  );

  const [refA, setRefA] = useState<string>(() => {
    if (initialPlayers[0]?.refKey) {
      return resolveCanonicalRef(initialPlayers[0]);
    }
    return defaultAutoPool[0]?.refKey ?? allPlayers[0]?.refKey ?? "";
  });

  const [refB, setRefB] = useState<string>(() => {
    const first = initialPlayers[0]?.refKey
      ? resolveCanonicalRef(initialPlayers[0])
      : defaultAutoPool[0]?.refKey ?? allPlayers[0]?.refKey ?? "";
    if (initialPlayers[1]?.refKey) {
      const second = resolveCanonicalRef(initialPlayers[1]);
      if (second && second !== first) return second;
    }
    return (
      defaultAutoPool.find((p) => p.refKey !== first)?.refKey ??
      allPlayers.find((p) => p.refKey !== first)?.refKey ??
      ""
    );
  });

  const hasEnoughPlayers = Boolean(refA && refB);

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

  // Auto-pick top 2 by CA from user's squad first (never hijack default pair with view-only scouted players)
  useEffect(() => {
    if (allPlayers.length === 0) return;
    if (!refA || !allPlayers.some((p) => p.refKey === refA)) {
      const first = defaultAutoPool[0]?.refKey ?? allPlayers[0]?.refKey ?? "";
      setRefA(first);
      if (!refB || refB === first) {
        const second =
          defaultAutoPool.find((p) => p.refKey !== first)?.refKey ??
          allPlayers.find((p) => p.refKey !== first)?.refKey ??
          "";
        setRefB(second);
      }
    } else if (!refB || !allPlayers.some((p) => p.refKey === refB)) {
      const second =
        defaultAutoPool.find((p) => p.refKey !== refA)?.refKey ??
        allPlayers.find((p) => p.refKey !== refA)?.refKey ??
        "";
      if (second) setRefB(second);
    }
  }, [allPlayers, defaultAutoPool, refA, refB]);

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
  const [winnerFilter, setWinnerFilter] = useState<"all" | "A" | "B" | "tie">("all");
  const [attrSearch, setAttrSearch] = useState("");
  const [confirmClone, setConfirmClone] = useState(false);
  const [cloning, setCloning] = useState(false);
  const [hoveredAxisIdx, setHoveredAxisIdx] = useState<number>(-1);
  const [chartMode, setChartMode] = useState<"radar" | "pizza">("radar");
  const [hoveredPizzaIdx, setHoveredPizzaIdx] = useState<number>(-1);
  const [showPizzaOverlay, setShowPizzaOverlay] = useState<boolean>(false);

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
      setExternalPlayers([]);
      setEntityA(null);
      setEntityB(null);
      setLoadingA(false);
      setLoadingB(false);
      setLoadError(null);
      setConfirmClone(false);
    }
  }, [saveGuid]);

  // Enrich external/global picked players with real CA/PA/Position/Height once entity loads
  useEffect(() => {
    const enrichFromEntity = (ent: EntityResponse | null, slotRef: string) => {
      if (!ent?.refKey || !slotRef) return;
      if (
        squad.some(
          (p) =>
            p.refKey === slotRef ||
            p.refKey === ent.refKey ||
            (ent.uid > 0 && p.uid === ent.uid)
        )
      ) {
        return;
      }
      upsertExternalPlayer({
        refKey: slotRef,
        uid: ent.uid,
        name: ent.name,
        sortName: ent.name,
        ca: ent.ca ?? 0,
        pa: ent.pa ?? 0,
        height: ent.height ?? 0,
        squadNumber: ent.squadNumber ?? 0,
        position: inferEntityPosition(ent),
      });
    };
    enrichFromEntity(entityA, refA);
    enrichFromEntity(entityB, refB);
  }, [entityA, entityB, refA, refB, squad, upsertExternalPlayer]);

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

  // Reset confirm & hover state when players change
  useEffect(() => {
    setConfirmClone(false);
    setHoveredAxisIdx(-1);
    setHoveredPizzaIdx(-1);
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
            const hasNamedA =
              resA.fields.length === 0 ||
              resA.fields.some((f) => Boolean(f.name?.trim()));
            if (hasNamedA) cacheRef.current.set(refA, resA);
            loadedA = resA;
            setEntityA(resA);
            setLoadingA(false);
          } catch (err) {
            if (!cancelled) {
              setLoadingA(false);
              setLoadingB(false);
              const rawMsg =
                err instanceof Error
                  ? err.message
                  : "Lỗi tải dữ liệu cầu thủ A";
              const msg = /EditorReference not available/i.test(rawMsg)
                ? "FM27 không hỗ trợ mở hồ sơ chi tiết (EditorReference) cho cầu thủ này — thường gặp ở giải đấu chỉ-xem hoặc chưa nạp đầy đủ. Hãy chọn cầu thủ khác."
                : rawMsg;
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
              const hasNamedB =
                resB.fields.length === 0 ||
                resB.fields.some((f) => Boolean(f.name?.trim()));
              if (hasNamedB) cacheRef.current.set(refB, resB);
              setEntityB(resB);
              setLoadingB(false);
            } catch (err) {
              if (!cancelled) {
                setLoadingA(false);
                setLoadingB(false);
                const rawMsg =
                  err instanceof Error
                    ? err.message
                    : "Lỗi tải dữ liệu cầu thủ B";
                const msg = /EditorReference not available/i.test(rawMsg)
                  ? "FM27 không hỗ trợ mở hồ sơ chi tiết (EditorReference) cho cầu thủ này — thường gặp ở giải đấu chỉ-xem hoặc chưa nạp đầy đủ. Hãy chọn cầu thủ khác."
                  : rawMsg;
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

  const pizzaCohort = useMemo(
    () => (scoutedPlayers ?? []).filter((item) => Boolean(item.attrValues)),
    [scoutedPlayers]
  );

  const pizzaSummaryA = useMemo(
    () =>
      entityA
        ? computePizzaData({
            entity: entityA,
            forceRole: radarRole,
            cohort: pizzaCohort,
          })
        : null,
    [entityA, radarRole, pizzaCohort]
  );
  const pizzaSummaryB = useMemo(
    () =>
      entityB
        ? computePizzaData({
            entity: entityB,
            forceRole: radarRole,
            cohort: pizzaCohort,
          })
        : null,
    [entityB, radarRole, pizzaCohort]
  );

  const effectiveCurrencySymbol = useMemo(() => {
    if (currencySymbol && currencySymbol.trim()) return currencySymbol;
    const rawA = typeof playerA?.wage === "string" ? playerA.wage : "";
    if (rawA) return extractCurrencySymbol(rawA);
    const rawB = typeof playerB?.wage === "string" ? playerB.wage : "";
    if (rawB) return extractCurrencySymbol(rawB);
    return "£";
  }, [currencySymbol, playerA?.wage, playerB?.wage]);

  const displayUnits = useMemo<CompareDisplayUnits>(
    () => ({
      wagePeriod: activeWagePeriod,
      heightUnit: activeHeightUnit,
      weightUnit: activeWeightUnit,
      currencySymbol: effectiveCurrencySymbol,
    }),
    [activeWagePeriod, activeHeightUnit, activeWeightUnit, effectiveCurrencySymbol]
  );

  const avgA = useMemo(() => computeCoreAverage(entityA), [entityA]);
  const avgB = useMemo(() => computeCoreAverage(entityB), [entityB]);

  const attrsA = useMemo(
    () => (entityA ? extractNumericAttrsFromFields(entityA.fields) : {}),
    [entityA]
  );
  const attrsB = useMemo(
    () => (entityB ? extractNumericAttrsFromFields(entityB.fields) : {}),
    [entityB]
  );

  const resolvedCaA = entityA?.ca ?? playerA?.ca ?? 0;
  const resolvedPaA = entityA?.pa ?? playerA?.pa ?? 0;
  const resolvedAgeA = useMemo(
    () => extractEntityAge(entityA, playerA?.age),
    [entityA, playerA?.age]
  );
  const resolvedPosA = useMemo(
    () =>
      isGkA
        ? "Thủ môn"
        : inferEntityPosition(entityA, playerA?.position) || "Cầu thủ sân",
    [isGkA, entityA, playerA?.position]
  );
  const resolvedWageRawA = useMemo(
    () => extractEntityWeeklyWage(entityA, playerA?.wage),
    [entityA, playerA?.wage]
  );
  const resolvedWageNumA = useMemo(
    () => parseWageNumeric(resolvedWageRawA) ?? undefined,
    [resolvedWageRawA]
  );

  const resolvedCaB = entityB?.ca ?? playerB?.ca ?? 0;
  const resolvedPaB = entityB?.pa ?? playerB?.pa ?? 0;
  const resolvedAgeB = useMemo(
    () => extractEntityAge(entityB, playerB?.age),
    [entityB, playerB?.age]
  );
  const resolvedPosB = useMemo(
    () =>
      isGkB
        ? "Thủ môn"
        : inferEntityPosition(entityB, playerB?.position) || "Cầu thủ sân",
    [isGkB, entityB, playerB?.position]
  );
  const resolvedWageRawB = useMemo(
    () => extractEntityWeeklyWage(entityB, playerB?.wage),
    [entityB, playerB?.wage]
  );
  const resolvedWageNumB = useMemo(
    () => parseWageNumeric(resolvedWageRawB) ?? undefined,
    [resolvedWageRawB]
  );

  const metaA = useMemo(
    () =>
      entityA
        ? computePlayerMetaScore(
            {
              ca: resolvedCaA,
              pa: resolvedPaA,
              age: resolvedAgeA,
              position: resolvedPosA,
              isGoalkeeper: isGkA,
              attrs: attrsA,
            },
            customWeightProfile
          )
        : null,
    [
      entityA,
      resolvedCaA,
      resolvedPaA,
      resolvedAgeA,
      resolvedPosA,
      isGkA,
      attrsA,
      customWeightProfile,
    ]
  );

  const metaB = useMemo(
    () =>
      entityB
        ? computePlayerMetaScore(
            {
              ca: resolvedCaB,
              pa: resolvedPaB,
              age: resolvedAgeB,
              position: resolvedPosB,
              isGoalkeeper: isGkB,
              attrs: attrsB,
            },
            customWeightProfile
          )
        : null,
    [
      entityB,
      resolvedCaB,
      resolvedPaB,
      resolvedAgeB,
      resolvedPosB,
      isGkB,
      attrsB,
      customWeightProfile,
    ]
  );

  const effectivePercentilePool = useMemo(
    () => squadPool ?? squad,
    [squadPool, squad]
  );

  const percentileComparison = useMemo(() => {
    if (!entityA || !entityB || effectivePercentilePool.length < 4) {
      return null;
    }

    const scoutAttrByRef = new Map<string, Record<string, number>>();
    const scoutAttrByUid = new Map<number, Record<string, number>>();
    for (const item of scoutedPlayers ?? []) {
      if (!item.attrValues) continue;
      if (item.refKey) scoutAttrByRef.set(item.refKey, item.attrValues);
      if (item.uid > 0) scoutAttrByUid.set(item.uid, item.attrValues);
    }

    const cleanAttrsA = toCleanAttrRecord(attrsA);
    const cleanAttrsB = toCleanAttrRecord(attrsB);

    const peerInputs: PercentilePlayerInput[] = effectivePercentilePool.map(
      (p) => {
        const isA =
          p.refKey === entityA.refKey || (p.uid > 0 && p.uid === entityA.uid);
        const isB =
          p.refKey === entityB.refKey || (p.uid > 0 && p.uid === entityB.uid);
        const scoutAttrs =
          (p.refKey ? scoutAttrByRef.get(p.refKey) : undefined) ??
          (p.uid > 0 ? scoutAttrByUid.get(p.uid) : undefined);

        return {
          uid: p.uid,
          refKey: p.refKey,
          ca: p.ca,
          pa: p.pa,
          age: p.age,
          position: p.position,
          isGoalkeeper: p.isGoalkeeper,
          wage: p.wage,
          attrs: isA ? cleanAttrsA : isB ? cleanAttrsB : undefined,
          attrValues: scoutAttrs,
        };
      }
    );

    const targetA: PercentilePlayerInput = {
      uid: entityA.uid,
      refKey: entityA.refKey,
      ca: resolvedCaA,
      pa: resolvedPaA,
      age: resolvedAgeA,
      position: resolvedPosA,
      isGoalkeeper: isGkA,
      wage: resolvedWageRawA,
      attrs: cleanAttrsA,
    };
    const targetB: PercentilePlayerInput = {
      uid: entityB.uid,
      refKey: entityB.refKey,
      ca: resolvedCaB,
      pa: resolvedPaB,
      age: resolvedAgeB,
      position: resolvedPosB,
      isGoalkeeper: isGkB,
      wage: resolvedWageRawB,
      attrs: cleanAttrsB,
    };

    const peersInfoA = resolvePercentilePeers(targetA, peerInputs);
    const peersInfoB = resolvePercentilePeers(targetB, peerInputs);

    return {
      metricsA: computePlayerPercentileProfile(targetA, peerInputs),
      poolLabelA: peersInfoA.poolLabel,
      poolSizeA: peersInfoA.peers.length,
      metricsB: computePlayerPercentileProfile(targetB, peerInputs),
      poolLabelB: peersInfoB.poolLabel,
      poolSizeB: peersInfoB.peers.length,
    };
  }, [
    entityA,
    entityB,
    effectivePercentilePool,
    scoutedPlayers,
    attrsA,
    attrsB,
    resolvedCaA,
    resolvedPaA,
    resolvedAgeA,
    resolvedPosA,
    isGkA,
    resolvedWageRawA,
    resolvedCaB,
    resolvedPaB,
    resolvedAgeB,
    resolvedPosB,
    isGkB,
    resolvedWageRawB,
  ]);

  const allCompareRows = useMemo(() => {
    if (!entityA || !entityB) return [];
    return buildComparisonRows(entityA, entityB, displayUnits);
  }, [entityA, entityB, displayUnits]);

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

  const baseVisibleRows = useMemo(() => {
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
    for (const r of baseVisibleRows) {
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
  }, [baseVisibleRows]);

  const visibleRows = useMemo(() => {
    if (winnerFilter === "all") return baseVisibleRows;
    return baseVisibleRows.filter((r) => {
      const aWins = r.lowerIsBetter ? r.delta < 0 : r.delta > 0;
      const bWins = r.lowerIsBetter ? r.delta > 0 : r.delta < 0;
      if (winnerFilter === "A") return aWins;
      if (winnerFilter === "B") return bWins;
      return !aWins && !bWins;
    });
  }, [baseVisibleRows, winnerFilter]);

  const coreGrouped = useMemo(() => {
    const abilityRows: CompareRow[] = [];
    const colMap = new Map<string, { label: string; weight: number; rows: CompareRow[] }>();

    for (const r of visibleRows) {
      if (r.subGroup === SUBGROUP_LABELS.ability.label) {
        abilityRows.push(r);
        continue;
      }
      const existing = colMap.get(r.subGroup);
      if (existing) {
        existing.rows.push(r);
      } else {
        colMap.set(r.subGroup, {
          label: r.subGroup,
          weight: r.orderWeight,
          rows: [r],
        });
      }
    }

    const columns = [...colMap.values()]
      .sort((a, b) => a.weight - b.weight)
      .map((col) => {
        let sumA = 0;
        let sumB = 0;
        let winsA = 0;
        let winsB = 0;
        for (const r of col.rows) {
          sumA += r.valA;
          sumB += r.valB;
          const aWins = r.lowerIsBetter ? r.delta < 0 : r.delta > 0;
          const bWins = r.lowerIsBetter ? r.delta > 0 : r.delta < 0;
          if (aWins) winsA += 1;
          else if (bWins) winsB += 1;
        }
        const n = Math.max(1, col.rows.length);
        return {
          ...col,
          avgA: sumA / n,
          avgB: sumB / n,
          winsA,
          winsB,
        };
      });

    return { abilityRows, columns };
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

  if (allPlayers.length < 2 && !(connected && onGlobalSearch)) {
    return (
      <div className="space-y-2.5 min-w-0 animate-enter">
        <div className="surface-hero rounded-xl px-4 py-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-accent-soft text-accent flex items-center justify-center shrink-0">
              <Scale className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h1 className="text-[15.5px] font-bold tracking-tight ink-primary">
                So Sánh Cầu Thủ Trực Diện
              </h1>
              <p className="text-[12px] ink-secondary truncate">
                Đặt hai cầu thủ bất kỳ trong save cạnh nhau trên biểu đồ Radar chồng lớp, phân tích từng chỉ số và sao chép chỉ số 1-click.
              </p>
            </div>
          </div>
        </div>

        <div className="surface-card rounded-xl py-8 px-5 text-center">
          <div className="w-11 h-11 rounded-xl surface-elevated mx-auto flex items-center justify-center mb-3">
            <Users className="w-5 h-5 ink-muted" />
          </div>
          <h2 className="text-[15px] font-bold ink-primary">
            Cần tối thiểu 2 cầu thủ để so sánh
          </h2>
          <p className="text-[12.5px] ink-secondary mt-1 max-w-md mx-auto">
            Hãy kết nối với FM27 để tìm và chọn bất kỳ 2 cầu thủ nào trên toàn save.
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
  const heightA = entityA?.height ?? playerA?.height ?? 0;
  const weightA = extractEntityWeightKg(entityA);
  const wageDisplayA = formatWageByPeriod(
    extractEntityWeeklyWage(entityA, playerA?.wage),
    effectiveCurrencySymbol,
    activeWagePeriod
  );
  const posA = isGkA
    ? "Thủ môn"
    : inferEntityPosition(entityA, playerA?.position) || "Cầu thủ sân";
  const squadNumA = entityA?.squadNumber ?? playerA?.squadNumber ?? 0;

  const caB = entityB?.ca ?? playerB?.ca ?? 0;
  const heightB = entityB?.height ?? playerB?.height ?? 0;
  const weightB = extractEntityWeightKg(entityB);
  const wageDisplayB = formatWageByPeriod(
    extractEntityWeeklyWage(entityB, playerB?.wage),
    effectiveCurrencySymbol,
    activeWagePeriod
  );
  const posB = isGkB
    ? "Thủ môn"
    : inferEntityPosition(entityB, playerB?.position) || "Cầu thủ sân";
  const squadNumB = entityB?.squadNumber ?? playerB?.squadNumber ?? 0;

  const handleSelectSlotA = (p: SquadPlayer & { clubName?: string }) => {
    const canonical = resolveCanonicalRef(p);
    if (!squadSorted.some((s) => s.refKey === canonical)) {
      upsertExternalPlayer({ ...p, refKey: canonical });
    }
    setRefA(canonical);
  };

  const handleSelectSlotB = (p: SquadPlayer & { clubName?: string }) => {
    const canonical = resolveCanonicalRef(p);
    if (!squadSorted.some((s) => s.refKey === canonical)) {
      upsertExternalPlayer({ ...p, refKey: canonical });
    }
    setRefB(canonical);
  };

  return (
    <div className="space-y-2.5 min-w-0 animate-enter">
      {/* Slim A/B Global Player Picker Bar */}
      <div className="surface-card rounded-xl px-3 py-2 flex flex-col sm:flex-row items-stretch sm:items-center gap-2 min-w-0">
        <PlayerPicker
          label="A"
          slotTone="accent"
          selected={playerA}
          otherRefKey={refB}
          squadPlayers={squadSorted}
          scoutPlayers={scoutPool}
          connected={connected}
          onGlobalSearch={onGlobalSearch}
          disabled={cloning}
          onSelect={handleSelectSlotA}
          onSwap={handleSwap}
          dark={dark}
        />

        <div className="flex items-center justify-center gap-1.5 shrink-0">
          <button
            type="button"
            disabled={cloning || !refA || !refB}
            onClick={handleSwap}
            title="Hoán đổi Cầu thủ A và B"
            aria-label="Hoán đổi Cầu thủ A và B"
            className="btn-tonal w-9 h-9 rounded-lg flex items-center justify-center cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
          >
            <ArrowLeftRight className="w-3.5 h-3.5 text-accent" />
          </button>

          <button
            type="button"
            onClick={handleForceRefresh}
            disabled={!connected || isLoadingEither || cloning || !refA || !refB}
            title={
              !connected
                ? "Chưa kết nối FM27"
                : "Tải lại dữ liệu mới nhất từ FM27"
            }
            aria-label="Tải lại dữ liệu mới nhất từ FM27"
            className="btn-ghost w-9 h-9 rounded-lg flex items-center justify-center cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${isLoadingEither ? "animate-spin" : ""}`}
            />
          </button>
        </div>

        <PlayerPicker
          label="B"
          slotTone="sky"
          selected={playerB}
          otherRefKey={refA}
          squadPlayers={squadSorted}
          scoutPlayers={scoutPool}
          connected={connected}
          onGlobalSearch={onGlobalSearch}
          disabled={cloning}
          onSelect={handleSelectSlotB}
          onSwap={handleSwap}
          dark={dark}
        />
      </div>

      {!hasEnoughPlayers ? (
        <div className="surface-card rounded-xl py-8 px-5 text-center">
          <div className="w-11 h-11 rounded-xl surface-elevated mx-auto flex items-center justify-center mb-3">
            <Globe className="w-5 h-5 text-accent" />
          </div>
          <h2 className="text-[14.5px] font-bold ink-primary">
            Chọn 2 cầu thủ bất kỳ trong save để so sánh
          </h2>
          <p className="text-[12px] ink-secondary mt-1 max-w-md mx-auto">
            Mở ô chọn A hoặc B ở trên và gõ tên (VD: Mbappé, Yamal, Haaland…) để tìm trực tiếp trên toàn bộ Database FM27.
          </p>
        </div>
      ) : (
        <>

      {/* Error Banner */}
      {loadError && (
        <div
          className={`rounded-xl px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 ${
            dark
              ? "bg-rose-500/12 text-rose-300"
              : "bg-rose-600/10 text-rose-700"
          }`}
        >
          <div className="flex items-center gap-2 text-[12px] font-medium">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{loadError}</span>
          </div>
          <button
            type="button"
            onClick={handleForceRefresh}
            className="btn-tonal h-8 px-3 rounded-lg text-[11.5px] cursor-pointer"
          >
            Thử lại
          </button>
        </div>
      )}

      {/* Style A (Pro Scouting Spotlight) Hero Card — Flush Aligned With Lower Panels */}
      <div className="surface-hero rounded-xl px-4 py-3.5 min-w-0">
        {isLoadingEither || !entityA || !entityB ? (
          <div className="min-w-0">
            {/* Top Header Skeleton */}
            <div className="grid grid-cols-1 md:grid-cols-[1fr_auto_1fr] gap-3 items-center pb-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="skeleton w-14 h-[46px] rounded-xl shrink-0" />
                <div className="space-y-1.5 flex-1 min-w-0">
                  <div className="skeleton h-3.5 w-48 max-w-full rounded-md" />
                  <div className="skeleton h-5 w-40 max-w-full rounded-md" />
                </div>
              </div>

              <div className="skeleton w-20 h-[46px] rounded-xl justify-self-center shrink-0" />

              <div className="flex items-center justify-end gap-3 min-w-0">
                <div className="space-y-1.5 flex-1 min-w-0 flex flex-col items-end">
                  <div className="skeleton h-3.5 w-48 max-w-full rounded-md" />
                  <div className="skeleton h-5 w-40 max-w-full rounded-md" />
                </div>
                <div className="skeleton w-14 h-[46px] rounded-xl shrink-0" />
              </div>
            </div>

            {/* Equal-Height 2-Column Body Skeleton */}
            <div className="grid grid-cols-1 lg:grid-cols-[310px_minmax(0,1fr)] gap-3 items-stretch min-w-0">
              <div className="surface-well rounded-xl p-3 flex flex-col items-center justify-center">
                <div className="skeleton w-[252px] h-[252px] rounded-full" />
              </div>

              <div className="flex flex-col justify-between gap-1.5 min-w-0">
                {Array.from({ length: 6 }).map((_, idx) => (
                  <div
                    key={idx}
                    className="surface-well rounded-lg px-3 py-1.5 flex-1 flex flex-col justify-center gap-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="skeleton h-3.5 w-9 rounded" />
                      <div className="skeleton h-3.5 w-28 rounded" />
                      <div className="skeleton h-3.5 w-9 rounded" />
                    </div>
                    <div className="skeleton h-1.5 w-full rounded-full" />
                  </div>
                ))}
              </div>
            </div>

            {/* Slim Footer Skeleton */}
            <div className="mt-3 surface-well rounded-xl px-3 py-2 flex items-center justify-between gap-2">
              <div className="skeleton h-4 w-44 rounded-md" />
              <div className="skeleton h-8 w-40 rounded-lg" />
            </div>
          </div>
        ) : (
          <div className="min-w-0">
            {/* Top Header Row: Player A | Tỷ số | Player B */}
            <div className="grid grid-cols-1 md:grid-cols-[1fr_auto_1fr] gap-3 items-center pb-3 min-w-0">
              {/* Left: Player A */}
              <div className="flex items-center gap-3 min-w-0">
                <div
                  title={`Năng lực hiện tại (CA): ${caA}`}
                  className="w-14 h-[46px] rounded-xl bg-accent-soft flex flex-col items-center justify-center shrink-0 font-mono-code tabular-nums"
                >
                  <span className="text-[9px] font-bold uppercase tracking-wider text-accent opacity-75 leading-none">
                    CA
                  </span>
                  <span className="text-[19px] font-extrabold text-accent leading-none mt-1 tracking-tight">
                    {caA}
                  </span>
                </div>

                <GameAvatar
                  uid={entityA.uid}
                  refKey={entityA.refKey}
                  name={nameA}
                  kind="person"
                  size="lg"
                  dark={dark}
                  enabled={connected}
                />

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[10.5px] leading-none">
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-accent-soft text-accent text-[10px] font-bold uppercase tracking-wider shrink-0">
                      <span className="w-1.5 h-1.5 rounded-full bg-accent" />
                      A
                    </span>
                    <span className="surface-well px-1.5 py-0.5 rounded-md text-[10.5px] font-semibold ink-secondary shrink-0">
                      {posA}
                    </span>
                    {squadNumA > 0 && (
                      <>
                        <span className="ink-muted opacity-45">·</span>
                        <span className="font-mono-code ink-muted tabular-nums">
                          #{squadNumA}
                        </span>
                      </>
                    )}
                    {heightA > 0 && (
                      <>
                        <span className="ink-muted opacity-45">·</span>
                        <span className="font-mono-code ink-secondary tabular-nums">
                          {formatHeightByUnit(heightA, activeHeightUnit)}
                        </span>
                      </>
                    )}
                    {weightA > 0 && (
                      <>
                        <span className="ink-muted opacity-45">·</span>
                        <span className="font-mono-code ink-secondary tabular-nums">
                          {formatWeightByUnit(weightA, activeWeightUnit)}
                        </span>
                      </>
                    )}
                    {wageDisplayA && (
                      <>
                        <span className="ink-muted opacity-45">·</span>
                        <span className="font-mono-code ink-secondary tabular-nums">
                          {wageDisplayA}
                        </span>
                      </>
                    )}
                    {avgA !== null && (
                      <>
                        <span className="ink-muted opacity-45">·</span>
                        <span className="font-mono-code ink-secondary tabular-nums">
                          TB {avgA.toFixed(1)}
                        </span>
                      </>
                    )}
                    <span className="ink-muted opacity-45">·</span>
                    <span className="font-mono-code ink-muted tabular-nums">
                      UID #{entityA.uid}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5 mt-1 min-w-0">
                    <h2
                      className="text-[16px] font-extrabold tracking-tight ink-primary leading-tight truncate"
                      title={nameA}
                    >
                      {nameA}
                    </h2>
                    {playerA && (
                      <button
                        type="button"
                        onClick={() => onOpenPlayer(playerA)}
                        title={`Mở Trình sửa ${nameA}`}
                        aria-label={`Mở Trình sửa ${nameA}`}
                        className="w-6 h-6 rounded-md btn-tonal flex items-center justify-center shrink-0 cursor-pointer"
                      >
                        <ArrowUpRight className="w-3.5 h-3.5 ink-secondary" />
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Center: Tỷ số Pill */}
              <div
                title={`${shortA} thắng ${scoreSummary.winsA} · Hòa ${scoreSummary.ties} · ${shortB} thắng ${scoreSummary.winsB}`}
                className="surface-well h-[46px] rounded-xl px-3.5 flex flex-col items-center justify-center shrink-0 justify-self-center"
              >
                <span className="text-[9.5px] font-bold uppercase tracking-wider ink-muted leading-none">
                  TỶ SỐ
                </span>
                <div className="flex items-center gap-1.5 mt-1 font-mono-code text-[15px] font-extrabold tabular-nums leading-none">
                  <span className={dark ? "text-emerald-400" : "text-emerald-600"}>
                    {scoreSummary.winsA}
                  </span>
                  <span className="ink-muted text-[12px] font-bold">–</span>
                  <span className={dark ? "text-sky-400" : "text-sky-600"}>
                    {scoreSummary.winsB}
                  </span>
                </div>
              </div>

              {/* Right: Player B (Exact Mirror) */}
              <div className="flex items-center justify-end gap-3 min-w-0">
                <div className="min-w-0 flex-1 text-right">
                  <div className="flex flex-wrap items-center justify-end gap-x-1.5 gap-y-1 text-[10.5px] leading-none">
                    <span className="font-mono-code ink-muted tabular-nums">
                      UID #{entityB.uid}
                    </span>
                    {avgB !== null && (
                      <>
                        <span className="ink-muted opacity-45">·</span>
                        <span className="font-mono-code ink-secondary tabular-nums">
                          TB {avgB.toFixed(1)}
                        </span>
                      </>
                    )}
                    {wageDisplayB && (
                      <>
                        <span className="ink-muted opacity-45">·</span>
                        <span className="font-mono-code ink-secondary tabular-nums">
                          {wageDisplayB}
                        </span>
                      </>
                    )}
                    {weightB > 0 && (
                      <>
                        <span className="ink-muted opacity-45">·</span>
                        <span className="font-mono-code ink-secondary tabular-nums">
                          {formatWeightByUnit(weightB, activeWeightUnit)}
                        </span>
                      </>
                    )}
                    {heightB > 0 && (
                      <>
                        <span className="ink-muted opacity-45">·</span>
                        <span className="font-mono-code ink-secondary tabular-nums">
                          {formatHeightByUnit(heightB, activeHeightUnit)}
                        </span>
                      </>
                    )}
                    {squadNumB > 0 && (
                      <>
                        <span className="ink-muted opacity-45">·</span>
                        <span className="font-mono-code ink-muted tabular-nums">
                          #{squadNumB}
                        </span>
                      </>
                    )}
                    <span className="surface-well px-1.5 py-0.5 rounded-md text-[10.5px] font-semibold ink-secondary shrink-0">
                      {posB}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider shrink-0 ${skyBadge}`}
                    >
                      <span className="w-1.5 h-1.5 rounded-full bg-sky-400" />
                      B
                    </span>
                  </div>

                  <div className="flex items-center justify-end gap-1.5 mt-1 min-w-0">
                    {playerB && (
                      <button
                        type="button"
                        onClick={() => onOpenPlayer(playerB)}
                        title={`Mở Trình sửa ${nameB}`}
                        aria-label={`Mở Trình sửa ${nameB}`}
                        className="w-6 h-6 rounded-md btn-tonal flex items-center justify-center shrink-0 cursor-pointer"
                      >
                        <ArrowUpRight className="w-3.5 h-3.5 ink-secondary" />
                      </button>
                    )}
                    <h2
                      className="text-[16px] font-extrabold tracking-tight ink-primary leading-tight truncate"
                      title={nameB}
                    >
                      {nameB}
                    </h2>
                  </div>
                </div>

                <GameAvatar
                  uid={entityB.uid}
                  refKey={entityB.refKey}
                  name={nameB}
                  kind="person"
                  size="lg"
                  dark={dark}
                  enabled={connected}
                />

                <div
                  title={`Năng lực hiện tại (CA): ${caB}`}
                  className={`w-14 h-[46px] rounded-xl flex flex-col items-center justify-center shrink-0 font-mono-code tabular-nums ${
                    dark ? "bg-sky-500/14" : "bg-sky-600/12"
                  }`}
                >
                  <span
                    className={`text-[9px] font-bold uppercase tracking-wider opacity-75 leading-none ${
                      dark ? "text-sky-400" : "text-sky-700"
                    }`}
                  >
                    CA
                  </span>
                  <span
                    className={`text-[19px] font-extrabold leading-none mt-1 tracking-tight ${
                      dark ? "text-sky-400" : "text-sky-700"
                    }`}
                  >
                    {caB}
                  </span>
                </div>
              </div>
            </div>

            {/* Visual Mode Segmented Switcher: Radar 6 cạnh | Pizza 12 chỉ số */}
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <div
                  role="tablist"
                  aria-label="Chế độ biểu đồ so sánh cầu thủ"
                  className="surface-well p-0.5 rounded-xl inline-flex items-center gap-0.5"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={chartMode === "radar"}
                    onClick={() => setChartMode("radar")}
                    className={`h-8 px-3 rounded-[10px] text-[11.5px] font-semibold transition cursor-pointer whitespace-nowrap ${
                      chartMode === "radar"
                        ? dark
                          ? "surface-elevated text-accent"
                          : "surface-card text-accent"
                        : "ink-secondary hover:ink-primary"
                    }`}
                  >
                    Radar 6 cạnh
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={chartMode === "pizza"}
                    onClick={() => setChartMode("pizza")}
                    className={`h-8 px-3 rounded-[10px] text-[11.5px] font-semibold transition cursor-pointer whitespace-nowrap ${
                      chartMode === "pizza"
                        ? dark
                          ? "surface-elevated text-accent"
                          : "surface-card text-accent"
                        : "ink-secondary hover:ink-primary"
                    }`}
                  >
                    Pizza 12 chỉ số
                  </button>
                </div>

                {chartMode === "pizza" && (
                  <button
                    type="button"
                    aria-pressed={showPizzaOverlay}
                    onClick={() => setShowPizzaOverlay((v) => !v)}
                    title="Hiển thị đường nét đứt mức phân vị của đối thủ trên từng lát"
                    className={`h-8 px-2.5 rounded-lg text-[11.5px] font-semibold inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap ${
                      showPizzaOverlay
                        ? "bg-accent-soft text-accent"
                        : "surface-well ink-secondary hover:ink-primary"
                    }`}
                  >
                    <Layers className="w-3.5 h-3.5 shrink-0" />
                    <span>Chồng mức đối thủ</span>
                  </button>
                )}
              </div>

              {chartMode === "pizza" && pizzaSummaryA && (
                <span className="text-[11px] ink-muted tabular-nums">
                  {pizzaSummaryA.usingCohort
                    ? `Phân vị thực trong mẫu ${pizzaSummaryA.cohortSize} cầu thủ · Di chuột vào từng lát để đối chiếu`
                    : "Phân vị chuẩn FM27 1–20 · Di chuột vào từng lát để đối chiếu trực diện"}
                </span>
              )}
            </div>

            {chartMode === "pizza" ? (
              <div className="space-y-2.5 min-w-0 animate-enter">
                {/* Side-by-Side 12-Slice Studio Percentile Pizza Charts */}
                <div className="grid grid-cols-1 xl:grid-cols-2 gap-3 items-stretch min-w-0">
                  {/* Player A Pizza */}
                  <div className="surface-well rounded-xl p-3.5 flex flex-col items-center justify-between gap-2.5 min-w-0">
                    <div className="w-full flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-accent-soft text-accent text-[10px] font-bold uppercase tracking-wider shrink-0">
                          <span className="w-1.5 h-1.5 rounded-full bg-accent" />
                          A
                        </span>
                        <span className="text-[13px] font-bold ink-primary truncate">
                          {nameA}
                        </span>
                      </div>
                      {pizzaSummaryA && pizzaSummaryA.avgPercentile > 0 && (
                        <div className="flex items-center gap-1.5 shrink-0 font-mono-code tabular-nums">
                          {pizzaSummaryA.avgRaw > 0 && (
                            <span className="text-[10.5px] font-semibold ink-muted">
                              {pizzaSummaryA.avgRaw.toFixed(1)}/20
                            </span>
                          )}
                          <span className="px-2 py-0.5 rounded-md bg-accent-soft text-accent text-[11px] font-extrabold">
                            P{pizzaSummaryA.avgPercentile}
                          </span>
                        </div>
                      )}
                    </div>
                    <AttributePizzaChart
                      entity={entityA}
                      compareEntity={entityB}
                      compareName={shortB}
                      playerName={nameA}
                      forceRole={radarRole}
                      cohort={pizzaCohort}
                      cohortLabel="So với mẫu Scout"
                      size={360}
                      dark={dark}
                      showLegend={false}
                      showDomainSummary
                      showCompareOverlay={showPizzaOverlay}
                      highlightedSliceIndex={hoveredPizzaIdx}
                      onHoverSlice={setHoveredPizzaIdx}
                    />
                  </div>

                  {/* Player B Pizza */}
                  <div className="surface-well rounded-xl p-3.5 flex flex-col items-center justify-between gap-2.5 min-w-0">
                    <div className="w-full flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider shrink-0 ${skyBadge}`}
                        >
                          <span className="w-1.5 h-1.5 rounded-full bg-sky-400" />
                          B
                        </span>
                        <span className="text-[13px] font-bold ink-primary truncate">
                          {nameB}
                        </span>
                      </div>
                      {pizzaSummaryB && pizzaSummaryB.avgPercentile > 0 && (
                        <div className="flex items-center gap-1.5 shrink-0 font-mono-code tabular-nums">
                          {pizzaSummaryB.avgRaw > 0 && (
                            <span className="text-[10.5px] font-semibold ink-muted">
                              {pizzaSummaryB.avgRaw.toFixed(1)}/20
                            </span>
                          )}
                          <span
                            className={`px-2 py-0.5 rounded-md text-[11px] font-extrabold ${skyBadge}`}
                          >
                            P{pizzaSummaryB.avgPercentile}
                          </span>
                        </div>
                      )}
                    </div>
                    <AttributePizzaChart
                      entity={entityB}
                      compareEntity={entityA}
                      compareName={shortA}
                      playerName={nameB}
                      forceRole={radarRole}
                      cohort={pizzaCohort}
                      cohortLabel="So với mẫu Scout"
                      size={360}
                      dark={dark}
                      showLegend={false}
                      showDomainSummary
                      showCompareOverlay={showPizzaOverlay}
                      highlightedSliceIndex={hoveredPizzaIdx}
                      onHoverSlice={setHoveredPizzaIdx}
                    />
                  </div>
                </div>

                {/* Shared Synchronized Pizza Legend & Live Hovered Slice Duel Strip */}
                {pizzaSummaryA && pizzaSummaryB && (
                  <div className="surface-well rounded-xl px-3 py-2 flex flex-wrap items-center justify-between gap-2 min-w-0">
                    {hoveredPizzaIdx >= 0 &&
                    pizzaSummaryA.slices[hoveredPizzaIdx] &&
                    pizzaSummaryB.slices[hoveredPizzaIdx] ? (
                      (() => {
                        const sA = pizzaSummaryA.slices[hoveredPizzaIdx];
                        const sB = pizzaSummaryB.slices[hoveredPizzaIdx];
                        const rawDiff = sA.rawValue - sB.rawValue;
                        return (
                          <div className="w-full flex flex-wrap items-center justify-between gap-2 text-[11.5px] tabular-nums">
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className="w-2.5 h-2.5 rounded-full shrink-0"
                                style={{ backgroundColor: sA.color }}
                              />
                              <span className="font-bold ink-primary">{sA.label}</span>
                              <span className="ink-muted text-[10.5px]">
                                ({sA.sectorLabel})
                              </span>
                            </div>
                            <div className="flex items-center gap-2 font-mono-code">
                              <span className="text-accent font-bold">
                                {shortA}: {sA.rawValue}/20 (P{sA.percentile})
                              </span>
                              <span className="ink-muted">vs</span>
                              <span
                                className={`font-bold ${
                                  dark ? "text-sky-400" : "text-sky-600"
                                }`}
                              >
                                {shortB}: {sB.rawValue}/20 (P{sB.percentile})
                              </span>
                              {rawDiff !== 0 ? (
                                <span
                                  className={`px-1.5 py-0.5 rounded-md text-[10.5px] font-bold ${
                                    rawDiff > 0 ? "bg-accent-soft text-accent" : skyBadge
                                  }`}
                                >
                                  {rawDiff > 0
                                    ? `A +${rawDiff}`
                                    : `B +${Math.abs(rawDiff)}`}
                                </span>
                              ) : (
                                <span className="surface-elevated px-1.5 py-0.5 rounded-md text-[10.5px] font-semibold ink-muted">
                                  Hòa
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })()
                    ) : (
                      <>
                        <div className="flex flex-wrap items-center gap-1.5 text-[10.5px]">
                          {pizzaSummaryA.sectors.map((sec) => (
                            <span
                              key={sec.id}
                              className="surface-card px-2 py-0.5 rounded-md inline-flex items-center gap-1.5 font-semibold ink-secondary"
                            >
                              <span
                                className="w-2 h-2 rounded-full shrink-0"
                                style={{ backgroundColor: sec.color }}
                              />
                              <span>{sec.label}</span>
                            </span>
                          ))}
                        </div>
                        <span className="bg-accent-soft text-accent px-2 py-0.5 rounded-md text-[10.5px] font-semibold tabular-nums shrink-0">
                          {pizzaSummaryA.usingCohort
                            ? `So với mẫu Scout (${pizzaSummaryA.cohortSize})`
                            : "Chuẩn FM27 1–20"}
                        </span>
                      </>
                    )}
                  </div>
                )}
              </div>
            ) : (
            /* Hero Body: Exact Equal-Height Radar Well + 6 Interactive Axis Duel Rows */
            <div className="grid grid-cols-1 lg:grid-cols-[310px_minmax(0,1fr)] gap-3 items-stretch min-w-0">
              {/* Left Column: Centered Pro Dual-Polygon Radar */}
              <div className="surface-well rounded-xl p-3 flex flex-col items-center justify-center min-w-0">
                <AttributeRadar
                  axes={radarA}
                  compareAxes={radarB}
                  size={252}
                  dark={dark}
                  highlightAxisIndex={hoveredAxisIdx}
                  onHoverAxis={setHoveredAxisIdx}
                />
              </div>

              {/* Right Column: 6 Interactive Radar Axis Duel Rows */}
              <div className="flex flex-col justify-between gap-1.5 min-w-0">
                {radarA.map((axisA, idx) => {
                  const axisB = radarB[idx];
                  const valA = axisA.value;
                  const valB = axisB?.value ?? 0;
                  const diff = valA - valB;
                  const aWins = diff > 0.05;
                  const bWins = diff < -0.05;
                  const pctA = Math.max(0, Math.min(100, (valA / 20) * 100));
                  const pctB = Math.max(0, Math.min(100, (valB / 20) * 100));
                  const axisLabel =
                    RADAR_AXIS_VI_LABELS[axisA.short] ?? axisA.label;
                  const isHovered = hoveredAxisIdx === idx;

                  return (
                    <div
                      key={axisA.short}
                      onMouseEnter={() => setHoveredAxisIdx(idx)}
                      onMouseLeave={() => setHoveredAxisIdx(-1)}
                      className={`rounded-lg px-3 py-1.5 flex-1 flex flex-col justify-center gap-1 transition cursor-pointer min-w-0 ${
                        isHovered
                          ? "surface-elevated"
                          : "surface-well hover:bg-[var(--bg-elevated)]"
                      }`}
                    >
                      {/* Top Line: Val A | Vietnamese Axis Label + Delta Pill | Val B */}
                      <div className="grid grid-cols-[44px_1fr_44px] items-center gap-2 font-mono-code tabular-nums text-[12px]">
                        <span
                          className={
                            aWins
                              ? "text-accent font-extrabold"
                              : "ink-secondary font-semibold"
                          }
                        >
                          {valA.toFixed(1)}
                        </span>

                        <div className="flex items-center justify-center gap-1.5 min-w-0">
                          <span
                            className="font-sans text-[12px] font-semibold ink-primary truncate"
                            style={{ fontFamily: "var(--font-sans)" }}
                          >
                            {axisLabel}
                          </span>
                          {aWins ? (
                            <span className="px-1.5 py-0.5 rounded-md bg-accent-soft text-accent font-mono-code text-[10px] font-bold tabular-nums leading-none shrink-0">
                              A +{diff.toFixed(1)}
                            </span>
                          ) : bWins ? (
                            <span
                              className={`px-1.5 py-0.5 rounded-md font-mono-code text-[10px] font-bold tabular-nums leading-none shrink-0 ${skyBadge}`}
                            >
                              B +{Math.abs(diff).toFixed(1)}
                            </span>
                          ) : (
                            <span
                              className={`px-1.5 py-0.5 rounded-md font-mono-code text-[10px] font-semibold leading-none shrink-0 ${
                                isHovered
                                  ? "surface-well ink-secondary"
                                  : "surface-elevated ink-muted"
                              }`}
                            >
                              Hòa
                            </span>
                          )}
                        </div>

                        <span
                          className={`text-right ${
                            bWins
                              ? dark
                                ? "text-sky-400 font-extrabold"
                                : "text-sky-600 font-extrabold"
                              : "ink-secondary font-semibold"
                          }`}
                        >
                          {valB.toFixed(1)}
                        </span>
                      </div>

                      {/* Bottom Line: Dual Diverging Horizontal Bar */}
                      <div className="grid grid-cols-2 gap-1 h-1.5">
                        <div
                          className={`h-full rounded-l-full overflow-hidden flex justify-end ${
                            dark ? "bg-white/[0.06]" : "bg-slate-900/[0.08]"
                          }`}
                        >
                          <div
                            className="h-full rounded-l-full transition-all duration-300"
                            style={{
                              width: `${pctA}%`,
                              backgroundColor: "var(--accent)",
                              opacity: bWins ? 0.45 : 1,
                            }}
                          />
                        </div>
                        <div
                          className={`h-full rounded-r-full overflow-hidden flex justify-start ${
                            dark ? "bg-white/[0.06]" : "bg-slate-900/[0.08]"
                          }`}
                        >
                          <div
                            className={`h-full rounded-r-full transition-all duration-300 ${
                              dark ? "bg-sky-400" : "bg-sky-500"
                            }`}
                            style={{
                              width: `${pctB}%`,
                              opacity: aWins ? 0.45 : 1,
                            }}
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
            )}

            {/* Full-Width Slim Footer Bar */}
            <div className="mt-3 surface-well rounded-xl px-3 py-2 flex flex-wrap items-center justify-between gap-2 min-w-0">
              {!confirmClone ? (
                <>
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <div className="flex items-center gap-2 text-[11.5px] min-w-0">
                      <span className="inline-flex items-center gap-1.5 font-semibold ink-primary min-w-0">
                        <span className="w-2 h-2 rounded-full bg-accent shrink-0" />
                        <span className="max-w-[140px] truncate" title={nameA}>
                          {shortA}
                        </span>
                      </span>
                      <span className="ink-muted text-[10.5px]">vs</span>
                      <span className="inline-flex items-center gap-1.5 font-semibold ink-primary min-w-0">
                        <span className="w-2 h-2 rounded-full bg-sky-400 shrink-0" />
                        <span className="max-w-[140px] truncate" title={nameB}>
                          {shortB}
                        </span>
                      </span>
                    </div>

                    {isGkA !== isGkB && (
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10.5px] font-medium inline-flex items-center gap-1 leading-snug ${
                          dark
                            ? "bg-amber-500/15 text-amber-300"
                            : "bg-amber-500/14 text-amber-700"
                        }`}
                      >
                        <AlertTriangle className="w-3 h-3 shrink-0" />
                        <span>So sánh chéo Thủ môn &amp; Cầu thủ sân</span>
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={!connected || cloning || samePlayerSelected}
                    title={!connected ? "Chưa kết nối FM27" : undefined}
                    onClick={() => setConfirmClone(true)}
                    className="bg-accent-soft text-accent hover:brightness-110 h-8 px-3 rounded-lg text-[11.5px] font-bold inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed shrink-0"
                  >
                    {cloning ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Copy className="w-3 h-3" />
                    )}
                    <span>Sao chép chỉ số A → B</span>
                  </button>
                </>
              ) : (
                <div className="w-full flex flex-wrap items-center justify-between gap-2 min-w-0">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="text-[11.5px] font-semibold ink-primary leading-snug">
                      Ghi đè chỉ số từ {shortA} sang {shortB}?{" "}
                      <span className="font-normal ink-muted">
                        Giá trị gốc của {shortB} sẽ tự động lưu vào Vault.
                      </span>
                    </div>
                    {isGkA !== isGkB && (
                      <div
                        className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10.5px] font-medium leading-snug ${
                          dark
                            ? "bg-amber-500/16 text-amber-300"
                            : "bg-amber-500/14 text-amber-700"
                        }`}
                      >
                        <AlertTriangle className="w-3 h-3 shrink-0" />
                        <span>
                          {shortA} là {isGkA ? "Thủ môn" : "Cầu thủ sân"} còn{" "}
                          {shortB} là {isGkB ? "Thủ môn" : "Cầu thủ sân"} — chỉ
                          ghi đè các chỉ số chung.
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={cloning}
                      onClick={handleCloneConfirmed}
                      className="btn-primary h-8 px-3 rounded-lg text-[11.5px] inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>Xác nhận</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClone(false)}
                      className="btn-ghost h-8 px-2.5 rounded-lg text-[11.5px] cursor-pointer"
                    >
                      Hủy
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* FM-Arena Meta Score & Hiệu suất CA Strip */}
      {!isLoadingEither && entityA && entityB && metaA && metaB && (() => {
        const useCustom = Boolean(
          customWeightProfile &&
            metaA.customScore !== undefined &&
            metaB.customScore !== undefined
        );
        const primaryA = useCustom ? (metaA.customScore ?? metaA.metaScore) : metaA.metaScore;
        const primaryB = useCustom ? (metaB.customScore ?? metaB.metaScore) : metaB.metaScore;
        const verdictA = useCustom ? (metaA.customVerdict ?? metaA.verdict) : metaA.verdict;
        const verdictLabelA = useCustom ? (metaA.customVerdictLabel ?? metaA.verdictLabel) : metaA.verdictLabel;
        const gapA = useCustom ? (metaA.customEfficiencyGap ?? metaA.efficiencyGap) : metaA.efficiencyGap;
        const verdictB = useCustom ? (metaB.customVerdict ?? metaB.verdict) : metaB.verdict;
        const verdictLabelB = useCustom ? (metaB.customVerdictLabel ?? metaB.verdictLabel) : metaB.verdictLabel;
        const gapB = useCustom ? (metaB.customEfficiencyGap ?? metaB.efficiencyGap) : metaB.efficiencyGap;
        const scoreDiff = primaryA - primaryB;
        const aWinsMeta = scoreDiff > 0.05;
        const bWinsMeta = scoreDiff < -0.05;

        const fmtGap = (gap: number) =>
          `${gap > 0.04 ? "+" : gap < -0.04 ? "−" : ""}${Math.abs(gap).toFixed(1)}`;
        const gapTone = (gap: number) =>
          gap >= 3
            ? dark
              ? "text-emerald-400"
              : "text-emerald-600"
            : gap <= -3
            ? dark
              ? "text-rose-400"
              : "text-rose-600"
            : "ink-secondary";

        return (
          <section className="surface-card rounded-xl p-3 space-y-2.5 min-w-0 animate-enter">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <span className="inline-flex items-center justify-center w-6 h-6 rounded-lg bg-accent-soft text-accent shrink-0">
                  <Flame className="w-3.5 h-3.5" />
                </span>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <h3 className="text-[12.5px] font-bold ink-primary tracking-tight">
                      FM-Arena Meta Score &amp; Hiệu suất CA
                    </h3>
                    {customWeightProfile && (
                      <span className="px-2 py-0.5 rounded-md bg-accent-soft text-accent text-[10px] font-bold truncate max-w-[200px]">
                        Trọng số: {customWeightProfile.name}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] ink-muted truncate">
                    Đánh giá sức mạnh thực chiến Match Engine so với mức kỳ vọng từ chỉ số CA
                  </p>
                </div>
              </div>

              {onOpenRoleWeightEditor && (
                <button
                  type="button"
                  onClick={onOpenRoleWeightEditor}
                  className="btn-tonal h-7 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  <SlidersHorizontal className="w-3 h-3 text-accent" />
                  <span>Bộ trọng số</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-[1fr_auto_1fr] gap-2.5 items-stretch min-w-0">
              {/* Player A Meta Tile */}
              <div
                className={`rounded-xl p-2.5 space-y-2 min-w-0 transition-colors ${
                  aWinsMeta
                    ? dark
                      ? "bg-emerald-500/[0.08]"
                      : "bg-emerald-500/[0.07]"
                    : "surface-well"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-accent-soft text-accent text-[10px] font-bold uppercase tracking-wider shrink-0">
                      <span className="w-1.5 h-1.5 rounded-full bg-accent" />
                      A
                    </span>
                    <span className="text-[12px] font-bold ink-primary truncate" title={nameA}>
                      {shortA}
                    </span>
                    {aWinsMeta && (
                      <span className={`px-1.5 py-0.5 rounded-md text-[9.5px] font-bold uppercase shrink-0 ${emeraldBadge}`}>
                        Vượt trội
                      </span>
                    )}
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-md text-[10px] font-bold shrink-0 ${getMetaVerdictBadgeClass(
                      verdictA,
                      dark
                    )}`}
                  >
                    {verdictLabelA}
                  </span>
                </div>

                <div className="flex flex-wrap items-baseline justify-between gap-2 font-mono-code tabular-nums">
                  <div className="flex items-baseline gap-1.5">
                    <span
                      className={`text-[22px] font-extrabold leading-none tracking-tight ${
                        aWinsMeta
                          ? dark
                            ? "text-emerald-400"
                            : "text-emerald-600"
                          : "ink-primary"
                      }`}
                    >
                      {primaryA.toFixed(1)}
                    </span>
                    <span className="text-[10.5px] ink-muted font-semibold">
                      {useCustom ? "/100 Custom" : "/100 Meta"}
                    </span>
                    {useCustom && (
                      <span className="px-1.5 py-0.5 rounded-md surface-card ink-secondary text-[10.5px] font-bold">
                        Meta {metaA.metaScore.toFixed(1)}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2 text-[11px]">
                    <span className="ink-muted">
                      Hiệu suất CA:{" "}
                      <b className={gapTone(gapA)}>
                        {fmtGap(gapA)}
                      </b>
                    </span>
                    <span className="ink-muted opacity-40">·</span>
                    <span className="ink-muted">
                      Thể chất:{" "}
                      <b className="ink-primary">{metaA.physicalIndex.toFixed(1)}</b>
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-1.5 text-[10px]">
                  <div className="flex flex-wrap items-center gap-1 min-w-0">
                    {metaA.topStrengths.slice(0, 3).map((st) => (
                      <span
                        key={st.key}
                        className="px-1.5 py-0.5 rounded-md surface-elevated ink-secondary font-medium tabular-nums"
                      >
                        {st.labelVi} <b className="ink-primary">{st.value}</b>
                      </span>
                    ))}
                  </div>
                  {metaA.thresholdWarnings.length > 0 && (
                    <span
                      title={`Chỉ số dưới ngưỡng 11: ${metaA.thresholdWarnings
                        .map((w) => `${w.labelVi} (${w.value})`)
                        .join(", ")}`}
                      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md font-semibold shrink-0 ${
                        dark
                          ? "bg-amber-500/16 text-amber-300"
                          : "bg-amber-500/14 text-amber-700"
                      }`}
                    >
                      <AlertTriangle className="w-2.5 h-2.5 shrink-0" />
                      {metaA.thresholdWarnings.length} ngưỡng thấp
                    </span>
                  )}
                </div>
              </div>

              {/* Center Meta Delta Pill */}
              <div className="surface-well rounded-xl px-3 py-2 flex md:flex-col items-center justify-center gap-1 shrink-0 font-mono-code tabular-nums">
                <span className="text-[9.5px] font-bold uppercase tracking-wider ink-muted">
                  {useCustom ? "TRỌNG SỐ" : "META"}
                </span>
                {aWinsMeta ? (
                  <span className={`px-2 py-0.5 rounded-md text-[12px] font-extrabold ${emeraldStrong}`}>
                    A +{scoreDiff.toFixed(1)}
                  </span>
                ) : bWinsMeta ? (
                  <span className={`px-2 py-0.5 rounded-md text-[12px] font-extrabold ${skyStrong}`}>
                    B +{Math.abs(scoreDiff).toFixed(1)}
                  </span>
                ) : (
                  <span className="surface-elevated px-2 py-0.5 rounded-md text-[11px] font-bold ink-muted">
                    Hòa
                  </span>
                )}
                <span className="text-[10px] ink-muted">
                  Kỳ vọng {metaA.caExpectedScore.toFixed(0)} / {metaB.caExpectedScore.toFixed(0)}
                </span>
              </div>

              {/* Player B Meta Tile (Mirror) */}
              <div
                className={`rounded-xl p-2.5 space-y-2 min-w-0 transition-colors ${
                  bWinsMeta
                    ? dark
                      ? "bg-sky-500/[0.09]"
                      : "bg-sky-500/[0.08]"
                    : "surface-well"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span
                    className={`px-2 py-0.5 rounded-md text-[10px] font-bold shrink-0 ${getMetaVerdictBadgeClass(
                      verdictB,
                      dark
                    )}`}
                  >
                    {verdictLabelB}
                  </span>
                  <div className="flex items-center gap-1.5 min-w-0">
                    {bWinsMeta && (
                      <span className={`px-1.5 py-0.5 rounded-md text-[9.5px] font-bold uppercase shrink-0 ${skyBadge}`}>
                        Vượt trội
                      </span>
                    )}
                    <span className="text-[12px] font-bold ink-primary truncate" title={nameB}>
                      {shortB}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider shrink-0 ${skyBadge}`}
                    >
                      <span className="w-1.5 h-1.5 rounded-full bg-sky-400" />
                      B
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-baseline justify-between gap-2 font-mono-code tabular-nums">
                  <div className="flex items-center gap-2 text-[11px]">
                    <span className="ink-muted">
                      Thể chất:{" "}
                      <b className="ink-primary">{metaB.physicalIndex.toFixed(1)}</b>
                    </span>
                    <span className="ink-muted opacity-40">·</span>
                    <span className="ink-muted">
                      Hiệu suất CA:{" "}
                      <b className={gapTone(gapB)}>
                        {fmtGap(gapB)}
                      </b>
                    </span>
                  </div>

                  <div className="flex items-baseline gap-1.5">
                    {useCustom && (
                      <span className="px-1.5 py-0.5 rounded-md surface-card ink-secondary text-[10.5px] font-bold">
                        Meta {metaB.metaScore.toFixed(1)}
                      </span>
                    )}
                    <span className="text-[10.5px] ink-muted font-semibold">
                      {useCustom ? "Custom" : "Meta"}
                    </span>
                    <span
                      className={`text-[22px] font-extrabold leading-none tracking-tight ${
                        bWinsMeta
                          ? dark
                            ? "text-sky-400"
                            : "text-sky-600"
                          : "ink-primary"
                      }`}
                    >
                      {primaryB.toFixed(1)}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-1.5 text-[10px]">
                  {metaB.thresholdWarnings.length > 0 ? (
                    <span
                      title={`Chỉ số dưới ngưỡng 11: ${metaB.thresholdWarnings
                        .map((w) => `${w.labelVi} (${w.value})`)
                        .join(", ")}`}
                      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md font-semibold shrink-0 ${
                        dark
                          ? "bg-amber-500/16 text-amber-300"
                          : "bg-amber-500/14 text-amber-700"
                      }`}
                    >
                      <AlertTriangle className="w-2.5 h-2.5 shrink-0" />
                      {metaB.thresholdWarnings.length} ngưỡng thấp
                    </span>
                  ) : (
                    <span />
                  )}
                  <div className="flex flex-wrap items-center justify-end gap-1 min-w-0">
                    {metaB.topStrengths.slice(0, 3).map((st) => (
                      <span
                        key={st.key}
                        className="px-1.5 py-0.5 rounded-md surface-elevated ink-secondary font-medium tabular-nums"
                      >
                        {st.labelVi} <b className="ink-primary">{st.value}</b>
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </section>
        );
      })()}

      {/* Collapsible 2-Column Peak CA Projection & Growth Curves */}
      {!isLoadingEither && entityA && entityB && (
        <section className="surface-card rounded-xl p-3 space-y-2.5 min-w-0 animate-enter">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="inline-flex items-center justify-center w-6 h-6 rounded-lg bg-accent-soft text-accent shrink-0">
                <TrendingUp className="w-3.5 h-3.5" />
              </span>
              <div className="min-w-0">
                <h3 className="text-[12.5px] font-bold ink-primary tracking-tight">
                  Dự báo Đỉnh CA &amp; Đường cong phát triển
                </h3>
                <p className="text-[11px] ink-muted truncate">
                  So sánh đỉnh CA thực tế, xác suất chạm trần PA, độ tuổi đỉnh/tụt dốc và giá trị Moneyball
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowPeakProjection((v) => !v)}
              className="btn-ghost h-7 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
            >
              <span>{showPeakProjection ? "Thu gọn" : "Hiển thị"}</span>
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform ${
                  showPeakProjection ? "rotate-180" : ""
                }`}
              />
            </button>
          </div>

          {showPeakProjection && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5 items-start min-w-0">
              <div className="space-y-1.5 min-w-0">
                <div className="flex items-center gap-1.5 px-1 text-[11px] min-w-0">
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-accent-soft text-accent text-[10px] font-bold uppercase tracking-wider shrink-0">
                    <span className="w-1.5 h-1.5 rounded-full bg-accent" />
                    A
                  </span>
                  <span className="font-bold ink-primary truncate" title={nameA}>
                    {nameA}
                  </span>
                </div>
                <PeakCaProjectionCard
                  compact
                  age={resolvedAgeA}
                  ca={resolvedCaA}
                  pa={resolvedPaA}
                  isGoalkeeper={isGkA}
                  naturalFitness={attrsA.naturalFitness}
                  determination={attrsA.determination}
                  weeklyWage={resolvedWageNumA}
                  currencySymbol={effectiveCurrencySymbol}
                  dark={dark}
                />
              </div>

              <div className="space-y-1.5 min-w-0">
                <div className="flex items-center gap-1.5 px-1 text-[11px] min-w-0">
                  <span
                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider shrink-0 ${skyBadge}`}
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-sky-400" />
                    B
                  </span>
                  <span className="font-bold ink-primary truncate" title={nameB}>
                    {nameB}
                  </span>
                </div>
                <PeakCaProjectionCard
                  compact
                  age={resolvedAgeB}
                  ca={resolvedCaB}
                  pa={resolvedPaB}
                  isGoalkeeper={isGkB}
                  naturalFitness={attrsB.naturalFitness}
                  determination={attrsB.determination}
                  weeklyWage={resolvedWageNumB}
                  currencySymbol={effectiveCurrencySymbol}
                  dark={dark}
                />
              </div>
            </div>
          )}
        </section>
      )}

      {/* Collapsible 2-Column FBref Percentile Comparison (when peer pool >= 4) */}
      {!isLoadingEither && entityA && entityB && percentileComparison && (
        <section className="surface-card rounded-xl p-3 space-y-2.5 min-w-0 animate-enter">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="inline-flex items-center justify-center w-6 h-6 rounded-lg bg-accent-soft text-accent shrink-0">
                <BarChart3 className="w-3.5 h-3.5" />
              </span>
              <div className="min-w-0">
                <h3 className="text-[12.5px] font-bold ink-primary tracking-tight">
                  Bách phân vị FBref (Percentile)
                </h3>
                <p className="text-[11px] ink-muted truncate">
                  Xếp hạng phân vị 0–99th so với đồng đội cùng tuyến ({effectivePercentilePool.length} cầu thủ trong nhóm so sánh)
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowPercentiles((v) => !v)}
              className="btn-ghost h-7 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
            >
              <span>{showPercentiles ? "Thu gọn" : "Hiển thị"}</span>
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform ${
                  showPercentiles ? "rotate-180" : ""
                }`}
              />
            </button>
          </div>

          {showPercentiles && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5 items-start min-w-0">
              <div className="space-y-1.5 min-w-0">
                <div className="flex items-center gap-1.5 px-1 text-[11px] min-w-0">
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-accent-soft text-accent text-[10px] font-bold uppercase tracking-wider shrink-0">
                    <span className="w-1.5 h-1.5 rounded-full bg-accent" />
                    A
                  </span>
                  <span className="font-bold ink-primary truncate" title={nameA}>
                    {nameA}
                  </span>
                </div>
                <PercentileProfileCard
                  playerName={nameA}
                  position={resolvedPosA}
                  metrics={percentileComparison.metricsA}
                  poolLabel={percentileComparison.poolLabelA}
                  poolSize={percentileComparison.poolSizeA}
                  dark={dark}
                />
              </div>

              <div className="space-y-1.5 min-w-0">
                <div className="flex items-center gap-1.5 px-1 text-[11px] min-w-0">
                  <span
                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider shrink-0 ${skyBadge}`}
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-sky-400" />
                    B
                  </span>
                  <span className="font-bold ink-primary truncate" title={nameB}>
                    {nameB}
                  </span>
                </div>
                <PercentileProfileCard
                  playerName={nameB}
                  position={resolvedPosB}
                  metrics={percentileComparison.metricsB}
                  poolLabel={percentileComparison.poolLabelB}
                  poolSize={percentileComparison.poolSizeB}
                  dark={dark}
                />
              </div>
            </div>
          )}
        </section>
      )}

      {/* Side-by-Side Intel RAM Hợp đồng & Quan hệ Strip */}
      {connected && !isLoadingEither && entityA && entityB && (
        <section className="surface-card rounded-xl p-3 space-y-2.5 min-w-0 animate-enter">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="inline-flex items-center justify-center w-6 h-6 rounded-lg bg-accent-soft text-accent shrink-0">
                <Zap className="w-3.5 h-3.5" />
              </span>
              <div className="min-w-0">
                <h3 className="text-[12.5px] font-bold ink-primary tracking-tight">
                  Thông tin chi tiết Hợp đồng &amp; Quan hệ
                </h3>
                <p className="text-[11px] ink-muted truncate">
                  So sánh trực tiếp điều khoản hợp đồng, thưởng/điều khoản, chỉ số ẩn &amp; mối quan hệ đọc trực tiếp từ game
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowRamIntel((v) => !v)}
              className="btn-ghost h-7 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
            >
              <span>{showRamIntel ? "Thu gọn" : "Hiển thị"}</span>
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform ${
                  showRamIntel ? "rotate-180" : ""
                }`}
              />
            </button>
          </div>

          {showRamIntel && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5 items-start min-w-0">
              <div className="space-y-1.5 min-w-0">
                <div className="flex items-center gap-1.5 px-1 text-[11px] min-w-0">
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-accent-soft text-accent text-[10px] font-bold uppercase tracking-wider shrink-0">
                    <span className="w-1.5 h-1.5 rounded-full bg-accent" />
                    A
                  </span>
                  <span className="font-bold ink-primary truncate" title={nameA}>
                    {nameA}
                  </span>
                </div>
                <PersonIntelCard
                  compact
                  refKey={entityA.refKey}
                  uid={entityA.uid}
                  dark={dark}
                  connected={connected}
                  currencySymbol={effectiveCurrencySymbol}
                  wagePeriod={activeWagePeriod}
                  onOpenRelatedEntity={onOpenRelatedEntity}
                />
              </div>

              <div className="space-y-1.5 min-w-0">
                <div className="flex items-center gap-1.5 px-1 text-[11px] min-w-0">
                  <span
                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider shrink-0 ${skyBadge}`}
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-sky-400" />
                    B
                  </span>
                  <span className="font-bold ink-primary truncate" title={nameB}>
                    {nameB}
                  </span>
                </div>
                <PersonIntelCard
                  compact
                  refKey={entityB.refKey}
                  uid={entityB.uid}
                  dark={dark}
                  connected={connected}
                  currencySymbol={effectiveCurrencySymbol}
                  wagePeriod={activeWagePeriod}
                  onOpenRelatedEntity={onOpenRelatedEntity}
                />
              </div>
            </div>
          )}
        </section>
      )}

      {/* Unified Filter Tabs + Interactive Winner Score + Tug-of-War Strip */}
      <div className="surface-card rounded-xl px-3 py-2 space-y-2 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1">
            {COMPARE_TABS.map((tab) => {
              const active = activeTab === tab.id;
              const count = tabCounts[tab.id];
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(tab.id);
                    setWinnerFilter("all");
                  }}
                  className={`h-8 px-2.5 rounded-lg text-[11.5px] font-semibold inline-flex items-center gap-1 transition-all cursor-pointer whitespace-nowrap ${
                    active
                      ? "bg-accent"
                      : "surface-well ink-secondary hover:text-[var(--ink-primary)]"
                  }`}
                >
                  <span>{tab.label}</span>
                  {entityA && entityB && (
                    <span
                      className={`font-mono-code text-[10.5px] tabular-nums ${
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

          <div className="surface-well flex items-center gap-1.5 h-8 px-2.5 rounded-lg w-full sm:w-44 lg:w-48">
            <Search className="w-3.5 h-3.5 ink-muted shrink-0" />
            <input
              type="text"
              value={attrSearch}
              onChange={(e) => setAttrSearch(e.target.value)}
              placeholder="Lọc tên chỉ số..."
              className="flex-1 bg-transparent outline-none text-[11.5px] ink-primary placeholder:opacity-60 min-w-0"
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

        {/* Clickable Winner Filter Pills + Split Tug-of-War Bar */}
        {!isLoadingEither && entityA && entityB && baseVisibleRows.length > 0 && (
          <div className="space-y-1.5 pt-0.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <div className="flex flex-wrap items-center gap-1.5 font-semibold tabular-nums">
                <button
                  type="button"
                  onClick={() =>
                    setWinnerFilter((f) => (f === "A" ? "all" : "A"))
                  }
                  title={`Lọc chỉ các chỉ số ${shortA} thắng`}
                  className={`h-7 px-2.5 rounded-md inline-flex items-center transition cursor-pointer ${
                    winnerFilter === "A"
                      ? "bg-emerald-500 text-white"
                      : `${emeraldBadge} hover:brightness-110`
                  }`}
                >
                  {shortA} thắng {scoreSummary.winsA}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setWinnerFilter((f) => (f === "tie" ? "all" : "tie"))
                  }
                  title="Lọc chỉ các chỉ số hòa"
                  className={`h-7 px-2.5 rounded-md inline-flex items-center transition cursor-pointer ${
                    winnerFilter === "tie"
                      ? "bg-accent"
                      : "surface-well ink-secondary hover:text-[var(--ink-primary)]"
                  }`}
                >
                  Hòa {scoreSummary.ties}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setWinnerFilter((f) => (f === "B" ? "all" : "B"))
                  }
                  title={`Lọc chỉ các chỉ số ${shortB} thắng`}
                  className={`h-7 px-2.5 rounded-md inline-flex items-center transition cursor-pointer ${
                    winnerFilter === "B"
                      ? "bg-sky-500 text-white"
                      : `${skyBadge} hover:brightness-110`
                  }`}
                >
                  {shortB} thắng {scoreSummary.winsB}
                </button>
                {winnerFilter !== "all" && (
                  <button
                    type="button"
                    onClick={() => setWinnerFilter("all")}
                    className="h-7 px-1.5 text-[10.5px] ink-muted hover:ink-primary underline underline-offset-2 inline-flex items-center cursor-pointer"
                  >
                    Hiện tất cả
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2 text-[10.5px] ink-muted font-mono-code tabular-nums">
                <span className="hidden sm:inline-flex items-center gap-1">
                  <span className="text-emerald-400 font-bold">◀ {shortA}</span>
                  <span>·</span>
                  <span className={dark ? "text-sky-400 font-bold" : "text-sky-600 font-bold"}>
                    {shortB} ▶
                  </span>
                </span>
                <span>
                  {visibleRows.length}/{baseVisibleRows.length} chỉ số
                </span>
              </div>
            </div>

            <div className="h-1.5 rounded-full surface-well overflow-hidden flex gap-0.5">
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
          </div>
        )}
      </div>

      {/* Smart Head-to-Head Diverging Matrix */}
      {isLoadingEither || !entityA || !entityB ? (
        <div className="surface-card rounded-xl p-3 space-y-2">
          <div className="skeleton h-8 rounded-lg" />
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            {Array.from({ length: 3 }).map((_, idx) => (
              <div key={idx} className="skeleton h-52 rounded-xl" />
            ))}
          </div>
        </div>
      ) : visibleRows.length === 0 ? (
        <div className="surface-card rounded-xl py-8 px-5 text-center">
          <div className="w-9 h-9 rounded-xl surface-elevated mx-auto flex items-center justify-center mb-2.5">
            {activeTab === "diff" ? (
              <Sparkles className="w-4 h-4 text-accent" />
            ) : (
              <User className="w-4 h-4 ink-muted" />
            )}
          </div>
          <p className="text-[13px] font-semibold ink-primary">
            {activeTab === "diff"
              ? "Hai cầu thủ có chỉ số hoàn toàn giống nhau"
              : "Không có chỉ số đối chiếu khớp bộ lọc"}
          </p>
          <p className="text-[11.5px] ink-muted mt-0.5">
            {attrSearch.trim() || winnerFilter !== "all"
              ? "Thử xóa bộ lọc để xem toàn bộ chỉ số."
              : "Thử chọn tab chỉ số khác hoặc đổi cặp cầu thủ."}
          </p>
        </div>
      ) : (
        (() => {
          const renderDivergingRow = (row: CompareRow, showSubBadge = false) => {
            const aWins = row.lowerIsBetter ? row.delta < 0 : row.delta > 0;
            const bWins = row.lowerIsBetter ? row.delta > 0 : row.delta < 0;
            const isTie = !aWins && !bWins;
            const deltaSign = row.delta > 0 ? "+" : "−";
            const magScale =
              row.maxScale <= 20
                ? 7
                : row.maxScale <= 200
                ? 35
                : Math.max(1000, row.maxScale * 0.25);
            const barHalfPct = isTie
              ? 0
              : Math.min(50, Math.max(14, (Math.abs(row.delta) / magScale) * 50));

            return (
              <div
                key={row.key}
                className={`row-zebra row-interactive rounded-lg px-2 py-1 flex items-center gap-1.5 transition-colors ${
                  isTie ? "opacity-70 hover:opacity-100" : ""
                }`}
              >
                {/* Attribute Name */}
                <div className="flex-1 min-w-0 flex items-center gap-1">
                  <span
                    className={`text-[12px] truncate ${
                      isTie ? "font-medium ink-secondary" : "font-semibold ink-primary"
                    }`}
                    title={`${row.name} · ${row.subGroup}${
                      row.lowerIsBetter ? " (Thấp hơn tốt hơn)" : ""
                    }`}
                  >
                    {row.name}
                  </span>
                  {showSubBadge && (
                    <span className="text-[9.5px] ink-muted shrink-0 hidden sm:inline">
                      · {row.subGroup}
                    </span>
                  )}
                  {row.lowerIsBetter && (
                    <span
                      className={`px-1 rounded text-[9px] font-bold shrink-0 ${
                        dark
                          ? "bg-amber-500/16 text-amber-300"
                          : "bg-amber-500/14 text-amber-700"
                      }`}
                      title="Chỉ số thấp hơn là tốt hơn"
                    >
                      ↓
                    </span>
                  )}
                </div>

                {/* Val A */}
                <span
                  title={row.tooltipA}
                  className={`min-w-[26px] text-right font-mono-code text-[12px] tabular-nums shrink-0 ${
                    aWins
                      ? dark
                        ? "font-extrabold text-emerald-400"
                        : "font-extrabold text-emerald-600"
                      : isTie
                      ? "font-semibold ink-muted"
                      : "font-semibold ink-secondary"
                  }`}
                >
                  {row.displayA}
                </span>

                {/* Center-Out Diverging Tug Bar */}
                <div
                  className="w-14 h-[5px] rounded-full surface-well relative shrink-0 overflow-hidden"
                  title={`${shortA} ${row.displayA} vs ${shortB} ${row.displayB}`}
                >
                  <span
                    className={`absolute left-1/2 top-0 bottom-0 w-[1px] -translate-x-1/2 ${
                      dark ? "bg-white/18" : "bg-slate-900/18"
                    }`}
                  />
                  {aWins && (
                    <span
                      className="absolute top-0 bottom-0 rounded-l-full bg-emerald-400 transition-all duration-300"
                      style={{
                        right: "50%",
                        width: `${barHalfPct}%`,
                      }}
                    />
                  )}
                  {bWins && (
                    <span
                      className="absolute top-0 bottom-0 rounded-r-full bg-sky-400 transition-all duration-300"
                      style={{
                        left: "50%",
                        width: `${barHalfPct}%`,
                      }}
                    />
                  )}
                </div>

                {/* Val B */}
                <span
                  title={row.tooltipB}
                  className={`min-w-[26px] text-left font-mono-code text-[12px] tabular-nums shrink-0 ${
                    bWins
                      ? dark
                        ? "font-extrabold text-sky-400"
                        : "font-extrabold text-sky-600"
                      : isTie
                      ? "font-semibold ink-muted"
                      : "font-semibold ink-secondary"
                  }`}
                >
                  {row.displayB}
                </span>

                {/* Compact Delta */}
                <span
                  className={`w-8 text-right font-mono-code text-[10.5px] font-bold tabular-nums shrink-0 ${
                    aWins
                      ? dark
                        ? "text-emerald-400"
                        : "text-emerald-600"
                      : bWins
                      ? dark
                        ? "text-sky-400"
                        : "text-sky-600"
                      : "ink-muted opacity-55"
                  }`}
                >
                  {isTie ? "=" : `${deltaSign}${formatDeltaNum(row.delta)}`}
                </span>
              </div>
            );
          };

          // Core Tab: CA/PA Head-to-Head Strip + 3-Column Grouped Matrix (Tech / Mental / Physical)
          if (activeTab === "core" && coreGrouped.columns.length > 0) {
            return (
              <div className="space-y-2.5 min-w-0">
                {/* Compact CA / PA Head-to-Head Strip */}
                {coreGrouped.abilityRows.length > 0 && (
                  <div
                    className={`grid items-stretch gap-2.5 ${
                      coreGrouped.abilityRows.length === 1
                        ? "grid-cols-1"
                        : coreGrouped.abilityRows.length === 2
                        ? "grid-cols-1 md:grid-cols-2"
                        : "grid-cols-1 md:grid-cols-3"
                    }`}
                  >
                    {coreGrouped.abilityRows.map((row) => {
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
                          className="surface-card h-full rounded-xl px-3.5 py-2.5 flex flex-col justify-between gap-2 min-w-0"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[12px] font-bold ink-primary truncate">
                              {row.name}
                            </span>
                            {aWins ? (
                              <span
                                className={`px-2 py-0.5 rounded-full font-mono-code text-[10.5px] font-bold tabular-nums ${emeraldBadge}`}
                              >
                                {shortA} +{formatDeltaNum(row.delta)}
                              </span>
                            ) : bWins ? (
                              <span
                                className={`px-2 py-0.5 rounded-full font-mono-code text-[10.5px] font-bold tabular-nums ${skyBadge}`}
                              >
                                {shortB} +{formatDeltaNum(row.delta)}
                              </span>
                            ) : (
                              <span className="surface-well px-2 py-0.5 rounded-full font-mono-code text-[10.5px] font-semibold ink-muted">
                                Hòa
                              </span>
                            )}
                          </div>

                          <div className="grid grid-cols-[44px_1fr_44px] items-center gap-2">
                            <span
                              title={row.tooltipA}
                              className={`text-center py-0.5 rounded-md font-mono-code text-[12.5px] font-extrabold tabular-nums ${
                                aWins ? emeraldStrong : "surface-well ink-secondary"
                              }`}
                            >
                              {row.displayA}
                            </span>

                            <div className="space-y-1">
                              <div className="surface-well h-1.5 rounded-full overflow-hidden">
                                <div
                                  className={`h-full rounded-full transition-all duration-300 ${
                                    aWins
                                      ? "bg-emerald-500"
                                      : "bg-emerald-500/45"
                                  }`}
                                  style={{ width: `${pctA}%` }}
                                />
                              </div>
                              <div className="surface-well h-1.5 rounded-full overflow-hidden">
                                <div
                                  className={`h-full rounded-full transition-all duration-300 ${
                                    bWins ? "bg-sky-400" : "bg-sky-400/45"
                                  }`}
                                  style={{ width: `${pctB}%` }}
                                />
                              </div>
                            </div>

                            <span
                              title={row.tooltipB}
                              className={`text-center py-0.5 rounded-md font-mono-code text-[12.5px] font-extrabold tabular-nums ${
                                bWins ? skyStrong : "surface-well ink-secondary"
                              }`}
                            >
                              {row.displayB}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* 3-Column Equal-Height Attribute Comparison Matrix */}
                <div
                  className={`grid items-stretch gap-2.5 ${
                    coreGrouped.columns.length === 1
                      ? "grid-cols-1"
                      : coreGrouped.columns.length === 2
                      ? "grid-cols-1 md:grid-cols-2"
                      : "grid-cols-1 md:grid-cols-2 lg:grid-cols-3"
                  }`}
                >
                  {coreGrouped.columns.map((col) => {
                    const avgDiff = col.avgA - col.avgB;
                    return (
                      <section
                        key={col.label}
                        className="surface-card h-full rounded-xl overflow-hidden flex flex-col min-w-0"
                      >
                        <div className="px-3 py-2 surface-elevated flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <h3 className="text-[11px] font-extrabold uppercase tracking-wider ink-secondary truncate">
                              {col.label}
                            </h3>
                            <span className="text-[10px] font-mono-code ink-muted tabular-nums">
                              {col.rows.length}
                            </span>
                          </div>

                          <div className="flex items-center gap-1 font-mono-code text-[11px] font-bold tabular-nums shrink-0">
                            <span
                              className={
                                avgDiff > 0.05
                                  ? dark
                                    ? "text-emerald-400"
                                    : "text-emerald-600"
                                  : "ink-secondary"
                              }
                            >
                              {col.avgA.toFixed(1)}
                            </span>
                            <span className="text-[9.5px] ink-muted font-normal">
                              vs
                            </span>
                            <span
                              className={
                                avgDiff < -0.05
                                  ? dark
                                    ? "text-sky-400"
                                    : "text-sky-600"
                                  : "ink-secondary"
                              }
                            >
                              {col.avgB.toFixed(1)}
                            </span>
                          </div>
                        </div>

                        <div className="p-1.5 flex-1 flex flex-col gap-0.5">
                          {col.rows.map((r) => renderDivergingRow(r, false))}
                        </div>
                      </section>
                    );
                  })}
                </div>
              </div>
            );
          }

          // Hidden / Positions / Fitness / Diff tabs: Crisp Balanced 2-Column Diverging Grid
          return (
            <div className="surface-card rounded-xl overflow-hidden min-w-0">
              <div className="px-3 py-1.5 surface-elevated flex items-center justify-between text-[10.5px] font-bold uppercase tracking-wider ink-muted">
                <span>
                  {activeTab === "diff"
                    ? "Xếp theo chênh lệch lớn nhất"
                    : COMPARE_TABS.find((t) => t.id === activeTab)?.label}
                </span>
                <span className="font-mono-code tabular-nums">
                  <span className={dark ? "text-emerald-400" : "text-emerald-600"}>
                    {shortA}
                  </span>
                  <span className="mx-1.5">◀ ▶</span>
                  <span className={dark ? "text-sky-400" : "text-sky-600"}>
                    {shortB}
                  </span>
                </span>
              </div>

              <div className="p-2 grid grid-cols-1 md:grid-cols-2 gap-x-4 gap-y-0.5">
                {visibleRows.map((r) =>
                  renderDivergingRow(r, activeTab === "diff")
                )}
              </div>
            </div>
          );
        })()
      )}
        </>
      )}
    </div>
  );
};
