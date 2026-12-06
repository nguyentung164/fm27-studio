import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Building2,
  ChevronLeft,
  ChevronRight,
  Eye,
  Flag,
  Globe,
  Info,
  Loader2,
  RotateCcw,
  Search,
  Sparkles,
  Square,
  Trophy,
  User,
  X,
  Zap,
} from "lucide-react";
import { bridgeApi, formatMoney } from "../api";
import type {
  EntityKind,
  GlobalSearchResult,
  ScanEntityType,
  ScanItem,
  ToastMsg,
} from "../types";
import {
  effectivePotential,
  formatPotentialBadge,
  formatWeeklyWage,
} from "../utils/fieldMeta";
import { matchesQuery } from "../utils/text";

export interface DatabaseViewProps {
  connected: boolean;
  saveGuid?: number;
  bridgeVersion: string;
  currencySymbol?: string;
  scanKind: ScanEntityType;
  onScanKindChange: (k: ScanEntityType) => void;
  startIdx: number;
  onStartIdxChange: (n: number) => void;
  query: string;
  onQueryChange: (q: string) => void;
  items: ScanItem[];
  onItemsChange: (items: ScanItem[]) => void;
  onOpenRef: (
    refKey: string,
    kind: EntityKind,
    name: string,
    uid?: number
  ) => void;
  onLoadViewed: () => void;
  onToast: (title: string, detail?: string, tone?: ToastMsg["tone"]) => void;
  dark: boolean;
  lastSearchedQuery?: string;
  onLastSearchedQueryChange?: (q: string) => void;
  lastScannedEnd?: number | null;
  onLastScannedEndChange?: (v: number | null) => void;
  onGlobalSearch?: (query: string) => Promise<GlobalSearchResult[]>;
}

type ViewMode = "global" | "scan";
type ChipFilter = "all" | "player" | "staff" | "pa160" | "rep7000";
type GlobalCategoryFilter = "all" | EntityKind;
type ScoutRole = "" | "player" | "staff" | "gk";

interface ScoutFilters {
  maxAge: string;
  minCa: string;
  minPa: string;
  position: string;
  role: ScoutRole;
  freeAgent: boolean;
}

interface SearchProgress {
  scannedFrom: number;
  scannedTo: number;
  matched: number;
  page: number;
  totalPages: number;
}

interface PersistedDatabaseUiState {
  saveGuid: number | undefined;
  viewMode: ViewMode;
  globalQuery: string;
  globalResults: GlobalSearchResult[];
  globalLastQuery: string;
  globalCat: GlobalCategoryFilter;
  scoutFilters: ScoutFilters;
  lastSearchedSignature: string;
}

let persistedDbUiCache: PersistedDatabaseUiState | null = null;

const BROWSE_PAGE_SIZE = 48;
const SEARCH_PAGE_SIZE = 60;
const MAX_SEARCH_PAGES = 15;
const MAX_DB_INDEX = 16_777_215;

const EMPTY_SCOUT_FILTERS: ScoutFilters = {
  maxAge: "",
  minCa: "",
  minPa: "",
  position: "",
  role: "",
  freeAgent: false,
};

interface ScoutPresetChip {
  id: string;
  label: string;
  filters: ScoutFilters;
}

const SCOUT_PRESETS: ScoutPresetChip[] = [
  {
    id: "wonderkid",
    label: "Wonderkid",
    filters: {
      ...EMPTY_SCOUT_FILTERS,
      maxAge: "21",
      minPa: "160",
      role: "player",
    },
  },
  {
    id: "superstar",
    label: "Siêu sao",
    filters: {
      ...EMPTY_SCOUT_FILTERS,
      minCa: "165",
      role: "player",
    },
  },
  {
    id: "free_agent",
    label: "Cầu thủ tự do",
    filters: {
      ...EMPTY_SCOUT_FILTERS,
      freeAgent: true,
      role: "player",
    },
  },
  {
    id: "top_staff",
    label: "HLV giỏi",
    filters: {
      ...EMPTY_SCOUT_FILTERS,
      minCa: "150",
      role: "staff",
    },
  },
  {
    id: "goalkeeper",
    label: "Thủ môn",
    filters: {
      ...EMPTY_SCOUT_FILTERS,
      role: "gk",
    },
  },
];

const ENTITY_SEGMENTS: Array<{
  id: ScanEntityType;
  label: string;
  icon: React.ElementType;
}> = [
  { id: "club", label: "Câu lạc bộ", icon: Building2 },
  { id: "person", label: "Cầu thủ / HLV", icon: User },
  { id: "competition", label: "Giải đấu", icon: Trophy },
  { id: "nation", label: "Quốc gia", icon: Globe },
  { id: "national_team", label: "Đội tuyển QG", icon: Flag },
];

const GLOBAL_CATEGORIES: Array<{ id: GlobalCategoryFilter; label: string }> = [
  { id: "all", label: "Tất cả" },
  { id: "person", label: "Cầu thủ/HLV" },
  { id: "club", label: "CLB" },
  { id: "competition", label: "Giải đấu" },
  { id: "nation", label: "Quốc gia" },
  { id: "national_team", label: "Đội tuyển QG" },
];

function mapScanKindToEntityKind(kind: ScanItem["kind"] | string): EntityKind {
  if (kind === "club") return "club";
  if (kind === "competition") return "competition";
  if (kind === "nation") return "nation";
  if (kind === "national_team") return "national_team";
  return "person";
}

function getKindBadge(
  kind: ScanItem["kind"] | EntityKind | string,
  dark: boolean
): {
  label: string;
  cls: string;
} {
  switch (kind) {
    case "club":
      return {
        label: "CLB",
        cls: "bg-accent-soft text-accent",
      };
    case "player":
      return {
        label: "Cầu thủ",
        cls: dark
          ? "bg-sky-500/15 text-sky-300"
          : "bg-sky-500/12 text-sky-700",
      };
    case "staff":
      return {
        label: "HLV/NS",
        cls: dark
          ? "bg-violet-500/15 text-violet-300"
          : "bg-violet-500/12 text-violet-700",
      };
    case "person":
      return {
        label: "Cầu thủ/HLV",
        cls: dark
          ? "bg-sky-500/15 text-sky-300"
          : "bg-sky-500/12 text-sky-700",
      };
    case "competition":
      return {
        label: "Giải đấu",
        cls: dark
          ? "bg-amber-500/15 text-amber-300"
          : "bg-amber-500/12 text-amber-700",
      };
    case "nation":
      return {
        label: "Quốc gia",
        cls: dark
          ? "bg-teal-500/15 text-teal-300"
          : "bg-teal-500/12 text-teal-700",
      };
    case "national_team":
      return {
        label: "Đội tuyển QG",
        cls: dark
          ? "bg-indigo-500/15 text-indigo-300"
          : "bg-indigo-500/12 text-indigo-700",
      };
    default:
      return {
        label: "Khác",
        cls: "surface-well ink-secondary",
      };
  }
}

function parseStrictPositiveInt(raw: string): number | undefined {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return undefined;
  const parsed = parseInt(trimmed, 10);
  if (!Number.isFinite(parsed) || Number.isNaN(parsed)) return undefined;
  return parsed;
}

function parseOptionalBound(
  raw: string,
  min: number,
  max: number
): number | undefined {
  const parsed = parseStrictPositiveInt(raw);
  if (parsed === undefined) return undefined;
  return Math.max(min, Math.min(max, parsed));
}

function normalizeScoutFilters(f: ScoutFilters): ScoutFilters {
  const maxAge = parseOptionalBound(f.maxAge, 14, 60);
  const minCa = parseOptionalBound(f.minCa, 1, 200);
  const minPa = parseOptionalBound(f.minPa, 1, 200);
  return {
    maxAge: maxAge !== undefined ? String(maxAge) : "",
    minCa: minCa !== undefined ? String(minCa) : "",
    minPa: minPa !== undefined ? String(minPa) : "",
    position: f.position.trim(),
    role: f.role,
    freeAgent: Boolean(f.freeAgent),
  };
}

function hasActiveScoutFilters(f: ScoutFilters): boolean {
  return Boolean(
    parseOptionalBound(f.maxAge, 14, 60) !== undefined ||
      parseOptionalBound(f.minCa, 1, 200) !== undefined ||
      parseOptionalBound(f.minPa, 1, 200) !== undefined ||
      f.position.trim() !== "" ||
      f.role !== "" ||
      f.freeAgent
  );
}

function scoutFiltersEqual(a: ScoutFilters, b: ScoutFilters): boolean {
  return (
    a.maxAge.trim() === b.maxAge.trim() &&
    a.minCa.trim() === b.minCa.trim() &&
    a.minPa.trim() === b.minPa.trim() &&
    a.position.trim().toLowerCase() === b.position.trim().toLowerCase() &&
    a.role === b.role &&
    a.freeAgent === b.freeAgent
  );
}

function buildSearchSignature(
  kind: ScanEntityType,
  rawQuery: string,
  filters: ScoutFilters
): string {
  const norm =
    kind === "person" ? normalizeScoutFilters(filters) : EMPTY_SCOUT_FILTERS;
  return JSON.stringify({
    kind,
    q: rawQuery.trim(),
    maxAge: norm.maxAge,
    minCa: norm.minCa,
    minPa: norm.minPa,
    pos: norm.position.toLowerCase(),
    role: norm.role,
    fa: norm.freeAgent,
  });
}

export const DatabaseView: React.FC<DatabaseViewProps> = ({
  connected,
  saveGuid,
  bridgeVersion,
  currencySymbol = "£",
  scanKind,
  onScanKindChange,
  startIdx,
  onStartIdxChange,
  query,
  onQueryChange,
  items,
  onItemsChange,
  onOpenRef,
  onLoadViewed,
  onToast,
  dark,
  lastSearchedQuery,
  onLastSearchedQueryChange,
  lastScannedEnd,
  onLastScannedEndChange,
  onGlobalSearch,
}) => {
  const initialCached =
    persistedDbUiCache && persistedDbUiCache.saveGuid === saveGuid
      ? persistedDbUiCache
      : null;

  const [viewMode, setViewMode] = useState<ViewMode>(() => {
    if (initialCached) return initialCached.viewMode;
    return onGlobalSearch && items.length === 0 && !query.trim() && startIdx === 0
      ? "global"
      : "scan";
  });
  const effectiveMode: ViewMode = onGlobalSearch ? viewMode : "scan";

  // Global search state (restored from module cache per saveGuid)
  const [globalQuery, setGlobalQuery] = useState(
    () => initialCached?.globalQuery ?? ""
  );
  const [globalLastQuery, setGlobalLastQuery] = useState(
    () => initialCached?.globalLastQuery ?? ""
  );
  const [globalLoading, setGlobalLoading] = useState(false);
  const [globalResults, setGlobalResults] = useState<GlobalSearchResult[]>(
    () => initialCached?.globalResults ?? []
  );
  const [globalCat, setGlobalCat] = useState<GlobalCategoryFilter>(
    () => initialCached?.globalCat ?? "all"
  );
  const globalSeqRef = useRef(0);

  // Scan & Genie Scout state
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState<SearchProgress | null>(null);
  const [chipFilter, setChipFilter] = useState<ChipFilter>("all");
  const [indexDraft, setIndexDraft] = useState(String(startIdx));
  const [indexDraftDirty, setIndexDraftDirty] = useState(false);
  const [scoutFilters, setScoutFilters] = useState<ScoutFilters>(() =>
    initialCached ? { ...initialCached.scoutFilters } : EMPTY_SCOUT_FILTERS
  );
  // Also keep unused lifted lastSearchedQuery prop in sync when initial cache was empty
  const _initialLastSearchedSig =
    initialCached?.lastSearchedSignature ??
    (lastSearchedQuery && lastSearchedQuery.trim()
      ? buildSearchSignature(scanKind, lastSearchedQuery, EMPTY_SCOUT_FILTERS)
      : "");
  const [lastSearchedSignature, setLastSearchedSignature] = useState<string>(
    () => _initialLastSearchedSig
  );

  // Local fallback when lifted lastScannedEnd prop is omitted
  const [localLastScannedEnd, setLocalLastScannedEnd] = useState<number | null>(
    null
  );

  const activeLastScannedEnd =
    lastScannedEnd !== undefined ? lastScannedEnd : localLastScannedEnd;

  const lastSearchedSigRef = useRef<string>(lastSearchedSignature);
  lastSearchedSigRef.current = lastSearchedSignature;

  const updateLastSearchedQuery = (q: string) => {
    if (onLastSearchedQueryChange) {
      onLastSearchedQueryChange(q);
    }
  };

  const updateLastSearchedSignature = (sig: string) => {
    lastSearchedSigRef.current = sig;
    setLastSearchedSignature(sig);
  };

  const updateLastScannedEnd = (v: number | null) => {
    if (onLastScannedEndChange) {
      onLastScannedEndChange(v);
    } else {
      setLocalLastScannedEnd(v);
    }
  };

  const scanSeqRef = useRef(0);
  const abortRef = useRef(false);
  const mountedRef = useRef(true);
  const prevSaveGuidRef = useRef(saveGuid);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortRef.current = true;
      scanSeqRef.current += 1;
      globalSeqRef.current += 1;
    };
  }, []);

  // Persist UI state (mode, global search results, Scout filters) per saveGuid across tab switches
  useEffect(() => {
    persistedDbUiCache = {
      saveGuid,
      viewMode,
      globalQuery,
      globalResults,
      globalLastQuery,
      globalCat,
      scoutFilters,
      lastSearchedSignature,
    };
  }, [
    saveGuid,
    viewMode,
    globalQuery,
    globalResults,
    globalLastQuery,
    globalCat,
    scoutFilters,
    lastSearchedSignature,
  ]);

  // Abort in-flight scan/search and reset cache/pagination tracking when active save changes
  useEffect(() => {
    if (prevSaveGuidRef.current !== saveGuid) {
      prevSaveGuidRef.current = saveGuid;
      persistedDbUiCache = null;
      abortRef.current = true;
      scanSeqRef.current += 1;
      globalSeqRef.current += 1;
      setLoading(false);
      setProgress(null);
      setChipFilter("all");
      setIndexDraftDirty(false);
      setScoutFilters(EMPTY_SCOUT_FILTERS);
      setGlobalLoading(false);
      setGlobalQuery("");
      setGlobalResults([]);
      setGlobalLastQuery("");
      setGlobalCat("all");
      updateLastScannedEnd(null);
      updateLastSearchedQuery("");
      updateLastSearchedSignature("");
    }
  }, [saveGuid]);

  useEffect(() => {
    setIndexDraft(String(startIdx));
  }, [startIdx]);

  const trimmedBridgeVer = bridgeVersion.trim();
  const isV1Notice =
    connected &&
    Boolean(trimmedBridgeVer) &&
    trimmedBridgeVer.startsWith("1.") &&
    (scanKind === "competition" ||
      scanKind === "nation" ||
      scanKind === "national_team");

  const isV2NationalTeamNotice =
    connected &&
    Boolean(trimmedBridgeVer) &&
    trimmedBridgeVer.startsWith("2.") &&
    scanKind === "national_team";

  const versionNotice = isV1Notice || isV2NationalTeamNotice;
  const scanBlocked = !connected || versionNotice;

  const hasQuery = query.trim().length > 0;
  const scoutFiltersActive =
    scanKind === "person" && hasActiveScoutFilters(scoutFilters);
  const isMultiPageMode = hasQuery || scoutFiltersActive;
  const pageStep = isMultiPageMode
    ? SEARCH_PAGE_SIZE * MAX_SEARCH_PAGES
    : BROWSE_PAGE_SIZE;

  const parseDraftIndex = (): number => {
    const trimmedDraft = indexDraft.trim();
    if (!trimmedDraft) return 0;
    const parsed = parseInt(trimmedDraft, 10);
    if (!Number.isFinite(parsed) || Number.isNaN(parsed)) {
      return Math.max(0, Math.min(MAX_DB_INDEX, startIdx));
    }
    return Math.max(0, Math.min(MAX_DB_INDEX, parsed));
  };

  // ---------------- Global Search ----------------

  const runGlobalSearch = async (rawQ = globalQuery) => {
    if (!onGlobalSearch || !connected) return;
    const trimmed = rawQ.trim();
    if (!trimmed) {
      setGlobalResults([]);
      setGlobalLastQuery("");
      return;
    }

    const seq = ++globalSeqRef.current;
    setGlobalLoading(true);
    setGlobalCat("all");
    try {
      const results = await onGlobalSearch(trimmed);
      if (!mountedRef.current || globalSeqRef.current !== seq) return;
      const safe = Array.isArray(results) ? results : [];
      setGlobalResults(safe);
      setGlobalLastQuery(trimmed);
      if (safe.length === 0) {
        onToast(
          "Không có kết quả toàn cầu",
          `FM27 không tìm thấy đối tượng nào khớp "${trimmed}".`,
          "info"
        );
      }
    } catch (e) {
      if (!mountedRef.current || globalSeqRef.current !== seq) return;
      onToast(
        "Lỗi tìm kiếm toàn cầu",
        e instanceof Error ? e.message : String(e),
        "error"
      );
    } finally {
      if (mountedRef.current && globalSeqRef.current === seq) {
        setGlobalLoading(false);
      }
    }
  };

  const globalCategoryCounts = useMemo(() => {
    const counts: Record<GlobalCategoryFilter, number> = {
      all: globalResults.length,
      person: 0,
      club: 0,
      competition: 0,
      nation: 0,
      national_team: 0,
    };
    for (const r of globalResults) {
      if (r.kind in counts) {
        counts[r.kind] += 1;
      }
    }
    return counts;
  }, [globalResults]);

  const filteredGlobalResults = useMemo(() => {
    if (globalCat === "all") return globalResults;
    return globalResults.filter((r) => r.kind === globalCat);
  }, [globalResults, globalCat]);

  // ---------------- Database Scan & Scout ----------------

  const stopScan = () => {
    abortRef.current = true;
    scanSeqRef.current += 1;
    setLoading(false);
    setProgress(null);
    onToast(
      "Đã dừng quét Database",
      items.length > 0
        ? `Giữ nguyên ${items.length} kết quả đã tìm thấy.`
        : undefined,
      "info"
    );
  };

  const handleSwitchViewMode = (nextMode: ViewMode) => {
    if (nextMode === viewMode) return;
    // Immediately abort any active multi-page scan or global search on mode switch
    abortRef.current = true;
    scanSeqRef.current += 1;
    globalSeqRef.current += 1;
    setLoading(false);
    setProgress(null);
    setGlobalLoading(false);
    setViewMode(nextMode);
  };

  const handleKindSwitch = (nextKind: ScanEntityType) => {
    if (nextKind === scanKind) return;
    abortRef.current = true;
    scanSeqRef.current += 1;
    setLoading(false);
    setProgress(null);
    setChipFilter("all");
    setIndexDraftDirty(false);
    if (nextKind !== "person") {
      setScoutFilters(EMPTY_SCOUT_FILTERS);
    }
    updateLastScannedEnd(null);
    updateLastSearchedQuery("");
    updateLastSearchedSignature("");
    onScanKindChange(nextKind);
    onStartIdxChange(0);
    setIndexDraft("0");
    onItemsChange([]);
  };

  const runScan = async (
    nextStart = startIdx,
    nextKind = scanKind,
    nextQuery = query,
    nextFilters = scoutFilters
  ) => {
    const blockedForKind =
      !connected ||
      (Boolean(trimmedBridgeVer) &&
        trimmedBridgeVer.startsWith("1.") &&
        (nextKind === "competition" ||
          nextKind === "nation" ||
          nextKind === "national_team")) ||
      (Boolean(trimmedBridgeVer) &&
        trimmedBridgeVer.startsWith("2.") &&
        nextKind === "national_team");
    if (blockedForKind) return;

    const seq = ++scanSeqRef.current;
    abortRef.current = false;
    setLoading(true);
    setChipFilter("all");
    setIndexDraftDirty(false);

    const safeStart = Math.max(
      0,
      Math.min(
        MAX_DB_INDEX,
        Number.isFinite(nextStart) ? Math.floor(nextStart) : 0
      )
    );
    const trimmed = nextQuery.trim();
    const normalizedFilters =
      nextKind === "person"
        ? normalizeScoutFilters(nextFilters)
        : EMPTY_SCOUT_FILTERS;
    if (nextKind === "person" && !scoutFiltersEqual(nextFilters, normalizedFilters)) {
      setScoutFilters(normalizedFilters);
    }
    const usePersonFilters =
      nextKind === "person" && hasActiveScoutFilters(normalizedFilters);
    const filterParams = usePersonFilters
      ? {
          minCa: parseOptionalBound(normalizedFilters.minCa, 1, 200),
          minPa: parseOptionalBound(normalizedFilters.minPa, 1, 200),
          maxAge: parseOptionalBound(normalizedFilters.maxAge, 14, 60),
          freeAgent: normalizedFilters.freeAgent || undefined,
          role: normalizedFilters.role || undefined,
          position: normalizedFilters.position.trim() || undefined,
        }
      : {};

    updateLastSearchedQuery(trimmed);
    updateLastSearchedSignature(
      buildSearchSignature(nextKind, trimmed, normalizedFilters)
    );
    onStartIdxChange(safeStart);
    setIndexDraft(String(safeStart));

    try {
      if (!trimmed && !usePersonFilters) {
        setProgress(null);
        updateLastScannedEnd(null);
        const remaining = MAX_DB_INDEX - safeStart + 1;
        const reqCount = Math.max(1, Math.min(BROWSE_PAGE_SIZE, remaining));
        const res = await bridgeApi.scanDatabase({
          type: nextKind,
          start: safeStart,
          count: reqCount,
          query: "",
        });
        if (!mountedRef.current || scanSeqRef.current !== seq) return;
        onItemsChange(res.items ?? []);
        return;
      }

      // Smart Multi-Page Auto-Search & Scout Scan: up to 15 pages × 60 records = 900 records
      const accumulated: ScanItem[] = [];
      const seen = new Set<string>();
      let consecutiveEmpty = 0;
      let scannedEnd = safeStart;
      updateLastScannedEnd(null);

      onItemsChange([]);

      for (let page = 0; page < MAX_SEARCH_PAGES; page++) {
        if (
          !mountedRef.current ||
          abortRef.current ||
          scanSeqRef.current !== seq
        ) {
          break;
        }

        const pageStart = safeStart + page * SEARCH_PAGE_SIZE;
        if (pageStart > MAX_DB_INDEX) break;

        const remaining = MAX_DB_INDEX - pageStart + 1;
        const reqCount = Math.max(1, Math.min(SEARCH_PAGE_SIZE, remaining));
        const expectedEnd = Math.min(MAX_DB_INDEX, pageStart + reqCount - 1);

        setProgress({
          scannedFrom: safeStart,
          scannedTo: expectedEnd,
          matched: accumulated.length,
          page: page + 1,
          totalPages: MAX_SEARCH_PAGES,
        });

        const res = await bridgeApi.scanDatabase({
          type: nextKind,
          start: pageStart,
          count: reqCount,
          query: "",
          ...filterParams,
        });

        if (
          !mountedRef.current ||
          abortRef.current ||
          scanSeqRef.current !== seq
        ) {
          break;
        }

        // Guard against Bridge clamping start below pageStart at table end
        if (res.start < pageStart) {
          break;
        }

        const actualEnd = Math.min(
          MAX_DB_INDEX,
          res.start + Math.max(1, res.count) - 1
        );
        scannedEnd = actualEnd;
        updateLastScannedEnd(scannedEnd);

        const batch = res.items ?? [];
        if (batch.length === 0) {
          if (!usePersonFilters) {
            consecutiveEmpty += 1;
            if (consecutiveEmpty >= 2) break;
          }
        } else {
          consecutiveEmpty = 0;
          let addedThisPage = false;
          for (const it of batch) {
            if (trimmed) {
              const haystack = `${it.name} ${it.uid} ${it.index} #${it.index} ${
                it.nationality ?? ""
              } ${it.position ?? ""} ${it.clubName ?? ""}`;
              if (!matchesQuery(haystack, trimmed)) continue;
            }
            const dedupeKey = it.refKey || `${it.kind}::${it.uid}::${it.index}`;
            if (seen.has(dedupeKey)) continue;
            seen.add(dedupeKey);
            accumulated.push(it);
            addedThisPage = true;
          }

          setProgress({
            scannedFrom: safeStart,
            scannedTo: actualEnd,
            matched: accumulated.length,
            page: page + 1,
            totalPages: MAX_SEARCH_PAGES,
          });

          if (addedThisPage) {
            onItemsChange([...accumulated]);
          }
        }

        if (res.start + res.count > MAX_DB_INDEX) {
          break;
        }
      }

      if (!mountedRef.current || scanSeqRef.current !== seq) return;

      updateLastScannedEnd(scannedEnd);
      onItemsChange([...accumulated]);
      if (!abortRef.current && accumulated.length === 0) {
        const nextHint =
          scannedEnd < MAX_DB_INDEX
            ? `Hãy bấm Trang sau (từ #${scannedEnd + 1}) hoặc dùng "Đọc màn hình đang xem".`
            : `Đã chạm cuối bảng Database (#${MAX_DB_INDEX}).`;
        onToast(
          "Không tìm thấy bản ghi khớp",
          `Đã quét #${safeStart}..#${scannedEnd}. ${nextHint}`,
          "info"
        );
      }
    } catch (e) {
      if (!mountedRef.current || scanSeqRef.current !== seq) return;
      onToast(
        "Lỗi quét Database",
        e instanceof Error ? e.message : String(e),
        "error"
      );
    } finally {
      if (mountedRef.current && scanSeqRef.current === seq) {
        setLoading(false);
        setProgress(null);
      }
    }
  };

  const commitIndexAndScan = () => {
    if (scanBlocked || loading) return;
    const normalizedFilters =
      scanKind === "person"
        ? normalizeScoutFilters(scoutFilters)
        : EMPTY_SCOUT_FILTERS;
    if (
      scanKind === "person" &&
      !scoutFiltersEqual(scoutFilters, normalizedFilters)
    ) {
      setScoutFilters(normalizedFilters);
    }
    const nextSig = buildSearchSignature(scanKind, query, normalizedFilters);
    const isNewSearchCriteria =
      nextSig !== lastSearchedSigRef.current &&
      (query.trim().length > 0 ||
        (scanKind === "person" && hasActiveScoutFilters(normalizedFilters)) ||
        lastSearchedSigRef.current !== "");
    // Reset index to 0 when query or any Scout filter changed (unless user manually edited indexDraft)
    const parsed =
      isNewSearchCriteria && !indexDraftDirty ? 0 : parseDraftIndex();
    runScan(parsed, scanKind, query, normalizedFilters);
  };

  const applyScoutPreset = (preset: ScoutPresetChip) => {
    if (loading) return;
    const alreadyActive = scoutFiltersEqual(scoutFilters, preset.filters);
    const nextFilters = alreadyActive
      ? EMPTY_SCOUT_FILTERS
      : { ...preset.filters };
    setScoutFilters(nextFilters);
    if (alreadyActive) {
      setChipFilter("all");
      setIndexDraftDirty(false);
      updateLastScannedEnd(null);
      updateLastSearchedQuery("");
      updateLastSearchedSignature("");
      onStartIdxChange(0);
      setIndexDraft("0");
      onItemsChange([]);
      return;
    }
    if (!scanBlocked) {
      const targetStart = indexDraftDirty ? parseDraftIndex() : 0;
      runScan(targetStart, "person", query, nextFilters);
    }
  };

  const resetScoutFilters = () => {
    setScoutFilters(EMPTY_SCOUT_FILTERS);
    setChipFilter("all");
    setIndexDraftDirty(false);
    updateLastScannedEnd(null);
    updateLastSearchedQuery("");
    updateLastSearchedSignature("");
    onStartIdxChange(0);
    setIndexDraft("0");
    onItemsChange([]);
  };

  const handlePrevPage = () => {
    if (scanBlocked || loading) return;
    const currentBase = parseDraftIndex();
    const prevStart = Math.max(0, currentBase - pageStep);
    runScan(prevStart, scanKind, query, scoutFilters);
  };

  const handleNextPage = () => {
    if (scanBlocked || loading) return;
    const currentBase = parseDraftIndex();
    const normalizedFilters =
      scanKind === "person"
        ? normalizeScoutFilters(scoutFilters)
        : EMPTY_SCOUT_FILTERS;
    const nextSig = buildSearchSignature(scanKind, query, normalizedFilters);
    const isNewCriteria =
      nextSig !== lastSearchedSigRef.current &&
      (query.trim().length > 0 ||
        (scanKind === "person" && hasActiveScoutFilters(normalizedFilters)) ||
        lastSearchedSigRef.current !== "");

    // When query or Scout filters changed, scan from 0 (or explicit indexDraft) instead of advancing from old page
    if (isNewCriteria) {
      const targetStart = indexDraftDirty ? currentBase : 0;
      runScan(targetStart, scanKind, query, normalizedFilters);
      return;
    }

    const useTrackedEnd =
      isMultiPageMode &&
      activeLastScannedEnd !== null &&
      nextSig === lastSearchedSigRef.current &&
      currentBase === startIdx;

    const rawNext = useTrackedEnd
      ? activeLastScannedEnd + 1
      : currentBase + pageStep;
    if (rawNext > MAX_DB_INDEX) return;

    runScan(
      Math.min(MAX_DB_INDEX, rawNext),
      scanKind,
      query,
      normalizedFilters
    );
  };

  const effectiveDraftIndex = parseDraftIndex();
  const trimmedQuery = query.trim();
  const currentSearchSignature = buildSearchSignature(
    scanKind,
    trimmedQuery,
    scoutFilters
  );
  const isPendingNewCriteria =
    currentSearchSignature !== lastSearchedSignature &&
    (trimmedQuery.length > 0 || scoutFiltersActive);
  const canUseTrackedEnd =
    !isPendingNewCriteria &&
    isMultiPageMode &&
    activeLastScannedEnd !== null &&
    currentSearchSignature === lastSearchedSignature &&
    effectiveDraftIndex === startIdx;

  const nextPageDisabled =
    loading ||
    scanBlocked ||
    (!isPendingNewCriteria &&
      (canUseTrackedEnd
        ? activeLastScannedEnd >= MAX_DB_INDEX
        : effectiveDraftIndex >= MAX_DB_INDEX));

  const nextPageTitle = isPendingNewCriteria
    ? trimmedQuery
      ? `Quét "${trimmedQuery}" từ #${indexDraftDirty ? effectiveDraftIndex : 0}`
      : `Quét bộ lọc Scout mới từ #${indexDraftDirty ? effectiveDraftIndex : 0}`
    : canUseTrackedEnd
    ? `Quét tiếp từ #${Math.min(MAX_DB_INDEX, activeLastScannedEnd + 1)}`
    : isMultiPageMode
    ? `Quét tiếp ${pageStep} bản ghi`
    : `Trang sau (+${BROWSE_PAGE_SIZE})`;

  const chips = useMemo(() => {
    if (scanKind === "person") {
      const playerCount = items.filter((i) => i.kind === "player").length;
      const staffCount = items.filter((i) => i.kind === "staff").length;
      const paCount = items.filter(
        (i) => effectivePotential(i.pa ?? 0) >= 160
      ).length;
      return [
        { id: "all" as const, label: "Tất cả", count: items.length },
        { id: "player" as const, label: "Chỉ Cầu thủ", count: playerCount },
        { id: "staff" as const, label: "Chỉ HLV/Nhân sự", count: staffCount },
        { id: "pa160" as const, label: "PA 160+", count: paCount },
      ];
    }
    const repCount = items.filter((i) => (i.reputation ?? 0) >= 7000).length;
    return [
      { id: "all" as const, label: "Tất cả", count: items.length },
      { id: "rep7000" as const, label: "Rep 7000+", count: repCount },
    ];
  }, [items, scanKind]);

  const filteredItems = useMemo(() => {
    if (chipFilter === "all") return items;
    if (chipFilter === "player") return items.filter((i) => i.kind === "player");
    if (chipFilter === "staff") return items.filter((i) => i.kind === "staff");
    if (chipFilter === "pa160") {
      return items.filter((i) => effectivePotential(i.pa ?? 0) >= 160);
    }
    if (chipFilter === "rep7000") {
      return items.filter((i) => (i.reputation ?? 0) >= 7000);
    }
    return items;
  }, [items, chipFilter]);

  return (
    <div className="space-y-4">
      {/* Search & Controls Panel */}
      <div className="surface-card rounded-[16px] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-[18px] font-bold tracking-tight ink-primary">
              Khám phá Database FM27
            </h2>
            <p className="text-[12.5px] ink-secondary mt-0.5">
              {effectiveMode === "global"
                ? "Tìm kiếm tức thì toàn bộ Cầu thủ, HLV, CLB, Giải đấu, Quốc gia & Đội tuyển QG qua nhân C++ FM27."
                : "Quét bảng CLB, Cầu thủ / HLV, Giải đấu, Quốc gia & Đội tuyển QG kèm bộ lọc Wonderkid Scout."}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onGlobalSearch && (
              <div className="surface-well inline-flex p-1 rounded-[10px] items-center gap-0.5">
                <button
                  type="button"
                  onClick={() => handleSwitchViewMode("global")}
                  className={`inline-flex items-center gap-1.5 h-7 px-3 rounded-[7px] text-[12px] font-semibold transition cursor-pointer whitespace-nowrap ${
                    effectiveMode === "global"
                      ? "surface-card ink-primary"
                      : "ink-secondary hover:ink-primary"
                  }`}
                >
                  <Zap
                    className={`w-3.5 h-3.5 ${
                      effectiveMode === "global" ? "text-accent" : "opacity-75"
                    }`}
                  />
                  Tìm nhanh toàn cầu
                </button>
                <button
                  type="button"
                  onClick={() => handleSwitchViewMode("scan")}
                  className={`inline-flex items-center gap-1.5 h-7 px-3 rounded-[7px] text-[12px] font-semibold transition cursor-pointer whitespace-nowrap ${
                    effectiveMode === "scan"
                      ? "surface-card ink-primary"
                      : "ink-secondary hover:ink-primary"
                  }`}
                >
                  <Sparkles
                    className={`w-3.5 h-3.5 ${
                      effectiveMode === "scan" ? "text-accent" : "opacity-75"
                    }`}
                  />
                  Quét & Lọc Scout
                </button>
              </div>
            )}

            <button
              type="button"
              disabled={!connected}
              title={!connected ? "Chưa kết nối FM27" : undefined}
              onClick={onLoadViewed}
              className="btn-primary inline-flex items-center gap-1.5 h-9 px-3.5 rounded-[10px] text-[12.5px] cursor-pointer whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <Eye className="w-3.5 h-3.5" />
              Đọc màn hình đang xem
            </button>
          </div>
        </div>

        {effectiveMode === "global" ? (
          /* ================= GLOBAL ENGINE SEARCH MODE ================= */
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="surface-well flex items-center gap-2.5 flex-1 min-w-[240px] h-10 px-3.5 rounded-[11px]">
                <Search className="w-4 h-4 text-accent shrink-0" />
                <input
                  disabled={!connected || globalLoading}
                  value={globalQuery}
                  onChange={(e) => setGlobalQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                    if (e.key === "Enter") {
                      e.preventDefault();
                      runGlobalSearch();
                    }
                  }}
                  placeholder="Gõ tên bất kỳ: Yamal, Haaland, Real Madrid, Premier League, Vietnam..."
                  className="flex-1 bg-transparent outline-none text-[13px] ink-primary placeholder:text-[var(--ink-muted)] disabled:opacity-50"
                />
                {globalQuery && (
                  <button
                    type="button"
                    disabled={globalLoading}
                    onClick={() => {
                      setGlobalQuery("");
                      setGlobalResults([]);
                      setGlobalLastQuery("");
                      setGlobalCat("all");
                    }}
                    className="p-0.5 rounded-md btn-ghost cursor-pointer disabled:opacity-40"
                    title="Xóa từ khóa"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <button
                type="button"
                disabled={!connected || globalLoading || !globalQuery.trim()}
                title={!connected ? "Chưa kết nối FM27" : undefined}
                onClick={() => runGlobalSearch()}
                className="btn-primary inline-flex items-center gap-1.5 h-10 px-4 rounded-[11px] text-[12.5px] cursor-pointer whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed"
              >
                {globalLoading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Zap className="w-3.5 h-3.5" />
                )}
                {globalLoading ? "Đang tìm..." : "Tìm tức thì"}
              </button>
            </div>

            {globalResults.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  {GLOBAL_CATEGORIES.map((cat) => {
                    const count = globalCategoryCounts[cat.id];
                    if (cat.id !== "all" && count === 0) return null;
                    const active = globalCat === cat.id;
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => setGlobalCat(cat.id)}
                        className={`inline-flex items-center gap-1.5 h-7 px-3 rounded-full text-[11.5px] font-semibold transition cursor-pointer ${
                          active
                            ? "bg-accent-soft text-accent"
                            : "btn-tonal ink-secondary"
                        }`}
                      >
                        <span>{cat.label}</span>
                        <span className="tabular-nums opacity-75">{count}</span>
                      </button>
                    );
                  })}
                </div>
                <div className="text-[11.5px] ink-muted tabular-nums">
                  {filteredGlobalResults.length} / {globalResults.length} kết quả cho &ldquo;{globalLastQuery}&rdquo;
                </div>
              </div>
            )}
          </div>
        ) : (
          /* ================= SCAN & GENIE SCOUT MODE ================= */
          <>
            {/* Segmented Entity Selector + Index + Search */}
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="surface-well inline-flex flex-wrap p-1 rounded-[10px] items-center gap-0.5">
                {ENTITY_SEGMENTS.map((seg) => {
                  const Icon = seg.icon;
                  const active = scanKind === seg.id;
                  return (
                    <button
                      key={seg.id}
                      type="button"
                      onClick={() => handleKindSwitch(seg.id)}
                      className={`inline-flex items-center gap-1.5 h-7 px-3 rounded-[7px] text-[12px] font-semibold transition cursor-pointer whitespace-nowrap ${
                        active
                          ? "surface-card ink-primary"
                          : "ink-secondary hover:ink-primary"
                      }`}
                    >
                      <Icon
                        className={`w-3.5 h-3.5 ${
                          active ? "text-accent" : "opacity-75"
                        }`}
                      />
                      {seg.label}
                    </button>
                  );
                })}
              </div>

              <div className="surface-well flex items-center gap-2 h-9 px-3 rounded-[10px]">
                <span className="text-[11.5px] font-medium ink-muted">Index</span>
                <input
                  type="number"
                  min={0}
                  max={MAX_DB_INDEX}
                  disabled={loading}
                  value={indexDraft}
                  onChange={(e) => {
                    setIndexDraft(e.target.value);
                    setIndexDraftDirty(true);
                  }}
                  onBlur={() => {
                    const parsed = parseDraftIndex();
                    onStartIdxChange(parsed);
                    setIndexDraft(String(parsed));
                  }}
                  onKeyDown={(e) => {
                    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                    if (e.key === "Enter") {
                      e.preventDefault();
                      commitIndexAndScan();
                    }
                  }}
                  className="w-20 bg-transparent outline-none text-[12.5px] font-semibold tabular-nums ink-primary disabled:opacity-50"
                  aria-label="Chỉ số bắt đầu"
                />
              </div>

              <div className="surface-well flex items-center gap-2 flex-1 min-w-[220px] h-9 px-3 rounded-[10px]">
                <Search className="w-3.5 h-3.5 ink-muted shrink-0" />
                <input
                  disabled={loading}
                  value={query}
                  onChange={(e) => onQueryChange(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                    if (e.key === "Enter") {
                      e.preventDefault();
                      commitIndexAndScan();
                    }
                  }}
                  placeholder="Tìm tên không dấu hoặc UID (quét tự động 900 bản ghi)..."
                  className="flex-1 bg-transparent outline-none text-[12.5px] ink-primary placeholder:text-[var(--ink-muted)] disabled:opacity-50"
                />
                {query && (
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => onQueryChange("")}
                    className="p-0.5 rounded-md btn-ghost cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                    title="Xóa từ khóa"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {loading ? (
                <button
                  type="button"
                  onClick={stopScan}
                  className={`inline-flex items-center gap-1.5 h-9 px-3.5 rounded-[10px] text-[12.5px] font-semibold transition cursor-pointer whitespace-nowrap ${
                    dark
                      ? "bg-rose-500/20 text-rose-300 hover:bg-rose-500/30"
                      : "bg-rose-500/15 text-rose-700 hover:bg-rose-500/25"
                  }`}
                >
                  <Square className="w-3 h-3 fill-current" />
                  Dừng
                </button>
              ) : (
                <button
                  type="button"
                  disabled={scanBlocked}
                  title={
                    !connected
                      ? "Chưa kết nối FM27"
                      : versionNotice
                      ? "Phiên bản FM27 Bridge hiện tại chưa hỗ trợ quét bảng này"
                      : undefined
                  }
                  onClick={commitIndexAndScan}
                  className="btn-primary inline-flex items-center gap-1.5 h-9 px-4 rounded-[10px] text-[12.5px] cursor-pointer whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  <Search className="w-3.5 h-3.5" />
                  {isMultiPageMode
                    ? "Quét Scout"
                    : `Quét ${BROWSE_PAGE_SIZE} bản ghi`}
                </button>
              )}

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handlePrevPage}
                  disabled={loading || scanBlocked || effectiveDraftIndex === 0}
                  className="btn-tonal w-9 h-9 rounded-[10px] flex items-center justify-center disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                  title={
                    isMultiPageMode
                      ? `Quét lùi ${pageStep} bản ghi`
                      : `Trang trước (-${BROWSE_PAGE_SIZE})`
                  }
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={handleNextPage}
                  disabled={nextPageDisabled}
                  className="btn-tonal w-9 h-9 rounded-[10px] flex items-center justify-center disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                  title={nextPageTitle}
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Genie Scout / Wonderkid Filter Bar (Person Mode) */}
            {scanKind === "person" && (
              <div className="surface-elevated rounded-[13px] p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="inline-flex items-center gap-1.5 text-[11.5px] font-bold uppercase tracking-wide ink-secondary mr-1">
                      <Sparkles className="w-3.5 h-3.5 text-accent" />
                      Bộ lọc Scout / Wonderkid
                    </span>

                    {SCOUT_PRESETS.map((preset) => {
                      const active = scoutFiltersEqual(
                        scoutFilters,
                        preset.filters
                      );
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          disabled={loading}
                          onClick={() => applyScoutPreset(preset)}
                          className={`inline-flex items-center gap-1 h-7 px-3 rounded-full text-[11.5px] font-semibold transition cursor-pointer disabled:opacity-50 ${
                            active
                              ? "bg-accent"
                              : "surface-card ink-secondary hover:ink-primary"
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>

                  {scoutFiltersActive && (
                    <button
                      type="button"
                      disabled={loading}
                      onClick={resetScoutFilters}
                      className="btn-ghost inline-flex items-center gap-1 h-7 px-2.5 rounded-[8px] text-[11.5px] font-medium cursor-pointer disabled:opacity-40"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Xóa bộ lọc
                    </button>
                  )}
                </div>

                {/* Compact Numeric & Role Filter Inputs */}
                <div className="flex flex-wrap items-center gap-2">
                  <div className="surface-well flex items-center gap-2 h-8 px-2.5 rounded-[9px]">
                    <span className="text-[11px] font-medium ink-muted whitespace-nowrap">
                      Tuổi tối đa
                    </span>
                    <input
                      type="number"
                      min={14}
                      max={60}
                      disabled={loading}
                      value={scoutFilters.maxAge}
                      onChange={(e) =>
                        setScoutFilters((prev) => ({
                          ...prev,
                          maxAge: e.target.value,
                        }))
                      }
                      onBlur={() =>
                        setScoutFilters((prev) => {
                          const clamped = parseOptionalBound(prev.maxAge, 14, 60);
                          return {
                            ...prev,
                            maxAge: clamped !== undefined ? String(clamped) : "",
                          };
                        })
                      }
                      onKeyDown={(e) => {
                        if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                        if (e.key === "Enter") {
                          e.preventDefault();
                          commitIndexAndScan();
                        }
                      }}
                      placeholder="21"
                      className="w-12 bg-transparent outline-none text-[12px] font-semibold tabular-nums ink-primary placeholder:text-[var(--ink-muted)] placeholder:opacity-55"
                    />
                  </div>

                  <div className="surface-well flex items-center gap-2 h-8 px-2.5 rounded-[9px]">
                    <span className="text-[11px] font-medium ink-muted whitespace-nowrap">
                      CA tối thiểu
                    </span>
                    <input
                      type="number"
                      min={1}
                      max={200}
                      disabled={loading}
                      value={scoutFilters.minCa}
                      onChange={(e) =>
                        setScoutFilters((prev) => ({
                          ...prev,
                          minCa: e.target.value,
                        }))
                      }
                      onBlur={() =>
                        setScoutFilters((prev) => {
                          const clamped = parseOptionalBound(prev.minCa, 1, 200);
                          return {
                            ...prev,
                            minCa: clamped !== undefined ? String(clamped) : "",
                          };
                        })
                      }
                      onKeyDown={(e) => {
                        if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                        if (e.key === "Enter") {
                          e.preventDefault();
                          commitIndexAndScan();
                        }
                      }}
                      placeholder="140"
                      className="w-12 bg-transparent outline-none text-[12px] font-semibold tabular-nums ink-primary placeholder:text-[var(--ink-muted)] placeholder:opacity-55"
                    />
                  </div>

                  <div className="surface-well flex items-center gap-2 h-8 px-2.5 rounded-[9px]">
                    <span className="text-[11px] font-medium ink-muted whitespace-nowrap">
                      PA tối thiểu
                    </span>
                    <input
                      type="number"
                      min={1}
                      max={200}
                      disabled={loading}
                      value={scoutFilters.minPa}
                      onChange={(e) =>
                        setScoutFilters((prev) => ({
                          ...prev,
                          minPa: e.target.value,
                        }))
                      }
                      onBlur={() =>
                        setScoutFilters((prev) => {
                          const clamped = parseOptionalBound(prev.minPa, 1, 200);
                          return {
                            ...prev,
                            minPa: clamped !== undefined ? String(clamped) : "",
                          };
                        })
                      }
                      onKeyDown={(e) => {
                        if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                        if (e.key === "Enter") {
                          e.preventDefault();
                          commitIndexAndScan();
                        }
                      }}
                      placeholder="160"
                      className="w-12 bg-transparent outline-none text-[12px] font-semibold tabular-nums ink-primary placeholder:text-[var(--ink-muted)] placeholder:opacity-55"
                    />
                  </div>

                  <div className="surface-well flex items-center gap-2 h-8 px-2.5 rounded-[9px] min-w-[165px]">
                    <span className="text-[11px] font-medium ink-muted whitespace-nowrap">
                      Vị trí
                    </span>
                    <input
                      type="text"
                      disabled={loading}
                      value={scoutFilters.position}
                      onChange={(e) =>
                        setScoutFilters((prev) => ({
                          ...prev,
                          position: e.target.value,
                        }))
                      }
                      onKeyDown={(e) => {
                        if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                        if (e.key === "Enter") {
                          e.preventDefault();
                          commitIndexAndScan();
                        }
                      }}
                      placeholder="ST, AM, MC, DC, GK"
                      className="w-28 bg-transparent outline-none text-[12px] font-semibold ink-primary placeholder:text-[var(--ink-muted)] placeholder:opacity-55"
                    />
                  </div>

                  {/* Role selector */}
                  <div className="surface-well inline-flex p-0.5 rounded-[9px] items-center gap-0.5">
                    {(
                      [
                        { id: "", label: "Mọi vai trò" },
                        { id: "player", label: "Cầu thủ" },
                        { id: "staff", label: "HLV" },
                        { id: "gk", label: "GK" },
                      ] as Array<{ id: ScoutRole; label: string }>
                    ).map((opt) => {
                      const active = scoutFilters.role === opt.id;
                      return (
                        <button
                          key={opt.id || "any"}
                          type="button"
                          disabled={loading}
                          onClick={() =>
                            setScoutFilters((prev) => ({
                              ...prev,
                              role: opt.id,
                            }))
                          }
                          className={`h-7 px-2.5 rounded-[7px] text-[11px] font-semibold transition cursor-pointer ${
                            active
                              ? "surface-card ink-primary"
                              : "ink-secondary hover:ink-primary"
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    disabled={loading}
                    onClick={() =>
                      setScoutFilters((prev) => ({
                        ...prev,
                        freeAgent: !prev.freeAgent,
                      }))
                    }
                    className={`h-8 px-3 rounded-[9px] text-[11.5px] font-semibold transition cursor-pointer ${
                      scoutFilters.freeAgent
                        ? "bg-accent-soft text-accent"
                        : "surface-well ink-secondary hover:ink-primary"
                    }`}
                  >
                    Chỉ tự do (Free Agent)
                  </button>
                </div>
              </div>
            )}

            {/* Live Multi-Page Search Progress Bar */}
            {progress && (
              <div className="surface-elevated rounded-[12px] px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <Loader2 className="w-4 h-4 text-accent animate-spin shrink-0" />
                  <span className="text-[12.5px] font-semibold ink-primary tabular-nums">
                    Đang quét #{progress.scannedFrom}..#{progress.scannedTo} · Tìm thấy{" "}
                    <span className="text-accent">{progress.matched}</span>
                  </span>
                  <span className="text-[11.5px] ink-muted tabular-nums">
                    (Trang {progress.page}/{progress.totalPages})
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  <div className="w-28 h-1.5 rounded-full surface-well overflow-hidden">
                    <div
                      className="h-full bg-accent transition-all duration-200"
                      style={{
                        width: `${Math.round(
                          (progress.page / progress.totalPages) * 100
                        )}%`,
                      }}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={stopScan}
                    className={`text-[11.5px] font-semibold cursor-pointer ${
                      dark
                        ? "text-rose-400 hover:text-rose-300"
                        : "text-rose-600 hover:text-rose-700"
                    }`}
                  >
                    Dừng
                  </button>
                </div>
              </div>
            )}

            {/* Quick Filter Chips */}
            {items.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  {chips.map((c) => {
                    const active = chipFilter === c.id;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => setChipFilter(c.id)}
                        className={`inline-flex items-center gap-1.5 h-7 px-3 rounded-full text-[11.5px] font-semibold transition cursor-pointer ${
                          active
                            ? "bg-accent-soft text-accent"
                            : "btn-tonal ink-secondary"
                        }`}
                      >
                        <span>{c.label}</span>
                        <span className="tabular-nums opacity-75">
                          {c.count}
                        </span>
                      </button>
                    );
                  })}
                </div>
                <div className="text-[11.5px] ink-muted tabular-nums">
                  Hiển thị {filteredItems.length} / {items.length} kết quả · Từ #
                  {startIdx}
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Bridge Version Notice for Competition / Nation / National Team */}
      {effectiveMode === "scan" && versionNotice && (
        <div className="surface-elevated rounded-[16px] p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3 min-w-0 flex-1">
            <div
              className={`w-9 h-9 rounded-[10px] shrink-0 flex items-center justify-center ${
                dark
                  ? "bg-amber-500/15 text-amber-300"
                  : "bg-amber-500/15 text-amber-700"
              }`}
            >
              <Info className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-[13px] font-semibold ink-primary">
                {isV2NationalTeamNotice
                  ? `FM27 Bridge v${bridgeVersion} đang chạy trong RAM chưa hỗ trợ quét bảng Đội tuyển QG`
                  : `FM27 Bridge v${bridgeVersion} đang chạy trong RAM chưa hỗ trợ quét bảng này`}
              </div>
              <p className="text-[12px] ink-secondary mt-0.5 leading-relaxed">
                FM27 Bridge v3.0 đã bổ sung quét đầy đủ Giải đấu, Quốc gia & Đội tuyển QG — hãy khởi động lại FM27 sau khi cập nhật DLL. Ngay lúc này bạn vẫn có thể mở đối tượng trong game rồi bấm{" "}
                <span className="font-semibold ink-primary">
                  &ldquo;Đọc màn hình đang xem&rdquo;
                </span>{" "}
                để chỉnh sửa tức thì.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={!connected}
            onClick={onLoadViewed}
            className="btn-primary inline-flex items-center gap-1.5 h-8 px-3.5 rounded-[9px] text-[12px] cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-45 disabled:cursor-not-allowed"
          >
            <Eye className="w-3.5 h-3.5" />
            Đọc màn hình đang xem
          </button>
        </div>
      )}

      {/* Results Grid */}
      {effectiveMode === "global" ? (
        <div className="surface-card rounded-[16px] p-4">
          {filteredGlobalResults.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {filteredGlobalResults.map((item) => {
                const badge = getKindBadge(item.kind, dark);
                return (
                  <button
                    key={`${item.kind}-${item.uid}-${item.refKey}`}
                    type="button"
                    disabled={!connected}
                    title={!connected ? "Chưa kết nối FM27" : undefined}
                    onClick={() => {
                      if (!connected) return;
                      onOpenRef(item.refKey, item.kind, item.name, item.uid);
                    }}
                    className="surface-elevated hover:bg-[var(--bg-elevated-hover)] rounded-[12px] p-3.5 text-left transition-all duration-150 hover:-translate-y-[1px] cursor-pointer group disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:translate-y-0"
                  >
                    <div className="flex items-start justify-between gap-2 mb-2">
                      <div className="min-w-0 flex-1">
                        <div className="text-[13.5px] font-semibold ink-primary truncate group-hover:text-accent transition-colors">
                          {item.name}
                        </div>
                        {item.category && (
                          <div className="text-[11px] ink-muted truncate mt-0.5">
                            {item.category}
                          </div>
                        )}
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-semibold shrink-0 ${badge.cls}`}
                      >
                        {badge.label}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2 text-[11.5px] tabular-nums">
                      <span className="font-mono-code ink-muted truncate">
                        UID #{item.uid}
                      </span>
                      <span className="font-semibold text-accent shrink-0">
                        Mở Trình sửa →
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="py-14 text-center space-y-2.5">
              <div className="w-11 h-11 rounded-[13px] surface-elevated mx-auto flex items-center justify-center">
                {globalLoading ? (
                  <Loader2 className="w-5 h-5 text-accent animate-spin" />
                ) : (
                  <Zap className="w-5 h-5 text-accent" />
                )}
              </div>
              <div className="text-[13.5px] font-medium ink-secondary max-w-lg mx-auto">
                {globalLoading
                  ? `Đang tìm kiếm toàn cầu "${globalQuery.trim()}" trong nhân C++ FM27...`
                  : !connected
                  ? "Chưa kết nối FM27 — hãy mở game và Load Save để dùng Tìm nhanh toàn cầu."
                  : globalLastQuery
                  ? `Không tìm thấy kết quả khớp "${globalLastQuery}". Thử từ khóa ngắn hơn hoặc chuyển sang Quét & Lọc Scout.`
                  : "Nhập tên cầu thủ, HLV, CLB, giải đấu, quốc gia hoặc đội tuyển QG rồi nhấn Enter — trả kết quả toàn save trong tích tắc."}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="surface-card rounded-[16px] p-4">
          {filteredItems.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {filteredItems.map((it) => {
                const badge = getKindBadge(it.kind, dark);
                const isPerson = it.kind === "player" || it.kind === "staff";
                const paNum = it.pa ?? 0;
                const effPa = effectivePotential(paNum);
                const paBadge =
                  it.pa !== undefined ? formatPotentialBadge(it.pa) : null;
                const formattedWage = formatWeeklyWage(it.wage, currencySymbol);
                const hasHiddenAttrs =
                  isPerson &&
                  ((it.consistency ?? 0) > 0 ||
                    (it.importantMatches ?? 0) > 0 ||
                    (it.professionalism ?? 0) > 0 ||
                    (it.injuryProneness ?? 0) > 0);

                return (
                  <button
                    key={`${it.kind}-${it.index}-${it.uid}-${it.refKey}`}
                    type="button"
                    disabled={!connected}
                    title={!connected ? "Chưa kết nối FM27" : undefined}
                    onClick={() => {
                      if (!connected) return;
                      onOpenRef(
                        it.refKey,
                        mapScanKindToEntityKind(it.kind),
                        it.name,
                        it.uid
                      );
                    }}
                    className="surface-elevated hover:bg-[var(--bg-elevated-hover)] rounded-[12px] p-3.5 text-left transition-all duration-150 hover:-translate-y-[1px] cursor-pointer group flex flex-col justify-between gap-2 disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:translate-y-0"
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="text-[13.5px] font-semibold ink-primary truncate group-hover:text-accent transition-colors">
                            {it.name}
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          {isPerson && it.position && (
                            <span className="surface-well px-1.5 py-0.5 rounded-[6px] text-[10px] font-bold ink-primary uppercase tracking-wide">
                              {it.position}
                            </span>
                          )}
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${badge.cls}`}
                          >
                            {badge.label}
                          </span>
                        </div>
                      </div>

                      {/* Rich v3.0 Person metadata row */}
                      {isPerson &&
                        ((it.age ?? 0) > 0 ||
                          it.nationality ||
                          it.clubName ||
                          it.isUnemployed ||
                          it.isInjured) && (
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] ink-secondary">
                            {(it.age ?? 0) > 0 && (
                              <span className="font-semibold tabular-nums ink-primary">
                                {it.age}t
                              </span>
                            )}
                            {it.nationality && (
                              <span className="truncate max-w-[110px]">
                                {it.nationality}
                              </span>
                            )}
                            {it.clubName ? (
                              <span className="truncate max-w-[140px] ink-muted">
                                · {it.clubName}
                              </span>
                            ) : it.isUnemployed ? (
                              <span
                                className={`px-1.5 py-0.5 rounded-[5px] text-[10px] font-semibold ${
                                  dark
                                    ? "bg-emerald-500/15 text-emerald-300"
                                    : "bg-emerald-600/12 text-emerald-700"
                                }`}
                              >
                                Tự do
                              </span>
                            ) : null}
                            {it.isInjured && (
                              <span
                                className={`px-1.5 py-0.5 rounded-[5px] text-[10px] font-semibold ${
                                  dark
                                    ? "bg-rose-500/15 text-rose-300"
                                    : "bg-rose-600/12 text-rose-700"
                                }`}
                              >
                                Chấn thương
                              </span>
                            )}
                          </div>
                        )}

                      {/* Value / Wage strip */}
                      {isPerson && (it.value || formattedWage) && (
                        <div className="flex flex-wrap items-center gap-2 text-[11px] ink-muted tabular-nums">
                          {it.value && (
                            <span className="truncate">Giá {it.value}</span>
                          )}
                          {formattedWage && (
                            <span className="truncate">
                              {it.value ? "· " : ""}Lương {formattedWage}
                            </span>
                          )}
                        </div>
                      )}

                      {/* Subtle Hidden Attributes Badges */}
                      {hasHiddenAttrs && (
                        <div className="flex flex-wrap items-center gap-1 pt-0.5 text-[10px] font-semibold tabular-nums">
                          {(it.consistency ?? 0) > 0 && (
                            <span className="surface-well px-1.5 py-0.5 rounded-[5px] ink-secondary">
                              Ổn định {it.consistency}
                            </span>
                          )}
                          {(it.importantMatches ?? 0) > 0 && (
                            <span className="surface-well px-1.5 py-0.5 rounded-[5px] ink-secondary">
                              Trận lớn {it.importantMatches}
                            </span>
                          )}
                          {(it.professionalism ?? 0) > 0 && (
                            <span className="surface-well px-1.5 py-0.5 rounded-[5px] ink-secondary">
                              Chuyên nghiệp {it.professionalism}
                            </span>
                          )}
                          {(it.injuryProneness ?? 0) > 0 && (
                            <span
                              className={`px-1.5 py-0.5 rounded-[5px] ${
                                (it.injuryProneness ?? 0) >= 14
                                  ? dark
                                    ? "bg-rose-500/15 text-rose-300"
                                    : "bg-rose-600/12 text-rose-700"
                                  : "surface-well ink-muted"
                              }`}
                            >
                              Dễ chấn thương {it.injuryProneness}
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-2 text-[11.5px] tabular-nums pt-0.5">
                      <span className="font-mono-code ink-muted truncate">
                        #{it.index} · UID {it.uid}
                      </span>

                      {it.kind === "club" ? (
                        <span className="font-semibold text-accent shrink-0">
                          Rep {it.reputation ?? "—"} ·{" "}
                          {formatMoney(it.balance, currencySymbol)}
                        </span>
                      ) : isPerson ? (
                        <span className="inline-flex items-center gap-1.5 shrink-0 font-semibold">
                          <span className="text-accent">CA {it.ca ?? "—"}</span>
                          <span className="ink-muted">/</span>
                          <span
                            title={
                              paBadge?.isDynamic
                                ? `PA động ${paBadge.label}`
                                : undefined
                            }
                            className={
                              effPa >= 170
                                ? dark
                                  ? "text-amber-400"
                                  : "text-amber-600"
                                : dark
                                ? "text-sky-300"
                                : "text-sky-600"
                            }
                          >
                            PA {paBadge ? paBadge.label : "—"}
                          </span>
                        </span>
                      ) : (
                        <span className="font-semibold text-accent shrink-0">
                          {it.reputation !== undefined
                            ? `Rep ${it.reputation.toLocaleString("en-US")}`
                            : "Mở Trình sửa →"}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="py-14 text-center space-y-2">
              <div className="text-[13.5px] font-medium ink-secondary">
                {loading
                  ? progress
                    ? `Đang quét tự động #${progress.scannedFrom}..#${progress.scannedTo}...`
                    : "Đang đọc trực tiếp từ nhân C++ FM27..."
                  : !connected
                  ? "Chưa kết nối FM27 — hãy mở game và Load Save để quét Database."
                  : items.length > 0
                  ? "Không có bản ghi nào khớp bộ lọc nhanh hiện tại."
                  : isMultiPageMode
                  ? `Bấm "Quét Scout" hoặc nhấn Enter để quét tự động 900 bản ghi khớp điều kiện hiện tại.`
                  : `Bấm "Quét ${BROWSE_PAGE_SIZE} bản ghi" hoặc dùng "Đọc màn hình đang xem" để mở bất kỳ đối tượng nào trong save.`}
              </div>
              {!loading && items.length > 0 && chipFilter !== "all" && (
                <button
                  type="button"
                  onClick={() => setChipFilter("all")}
                  className="btn-tonal h-8 px-3.5 rounded-[9px] text-[12px] cursor-pointer"
                >
                  Hiện tất cả ({items.length})
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
