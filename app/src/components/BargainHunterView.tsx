import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowUpRight,
  Award,
  Briefcase,
  Building2,
  CalendarClock,
  ChevronDown,
  CloudSun,
  Compass,
  Database,
  FileText,
  Flag,
  Flame,
  Globe,
  HeartPulse,
  Info,
  Languages,
  Loader2,
  MapPin,
  Medal,
  Newspaper,
  Percent,
  Radar,
  RefreshCw,
  Scale,
  Search,
  Shield,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Tag,
  TrendingUp,
  Trophy,
  UserCheck,
  Users,
  WifiOff,
  X,
  Zap,
} from "lucide-react";
import type {
  CustomWeightProfile,
  RamReleaseClauseHit,
  ScanItem,
  WagePeriod,
} from "../types";
import { formatIsoDateDisplay } from "../utils/fieldMeta";
import { formatWageByPeriod, getWagePeriodLabel } from "../utils/displayUnits";
import { formatMoney } from "../utils/text";
import {
  getVerdictBadgeStyle,
  predictPeakCa,
  type PeakCaProjection,
} from "../utils/peakCaPredictor";
import {
  computePlayerMetaScore,
  getMetaVerdictBadgeClass,
  type MetaScoreResult,
} from "../utils/metaScore";
import {
  dbTableTypeToKind,
  getWomenBadgeClass,
  getWomenBadgeLabel,
  inferIsWomenEntity,
  type GenderFilter,
} from "../utils/gender";
import {
  MultiSortChainBar,
  MultiSortToggleButton,
  SortHeaderIndicator,
} from "./MultiSortBar";
import { usePersistedMultiSort, type SortRule } from "../utils/tableSort";
import {
  buildFallbackBargainsFromScan,
  computeBargainSummary,
  EXTENDED_DB_TABLES,
  filterAndSortBargains,
  formatGbpCompact,
  getBargainTagMeta,
  isBridgeV6OrNewer,
  resolveBargainBridgeState,
  resolveEffectivePa,
  type BargainFilterState,
  type BargainItem,
  type BargainMode,
  type BargainSortField,
  type BargainsResponse,
  type ExtendedDbTableMeta,
} from "../utils/bargains";
import { BargainScatterChart } from "./charts/BargainScatterChart";
import { ReleaseClauseScannerPanel } from "./ReleaseClauseScannerPanel";
import { TransferIntelPanel } from "./TransferIntelPanel";
import { bridgeApi } from "../api";
import { usePersonContextMenu } from "./context/PersonContextMenu";

import { AppSelect } from "./ui/AppSelect";
export interface BargainHunterViewProps {
  dark: boolean;
  connected: boolean;
  gameDate?: string;
  scanItems: ScanItem[];
  bridgeVersion?: string;
  currencySymbol?: string;
  wagePeriod?: WagePeriod;
  customWeightProfile?: CustomWeightProfile | null;
  onOpenRoleWeightEditor?: () => void;
  onFetchBargains: (params: {
    mode: BargainMode;
    maxAge: number;
    minPa: number;
    maxFee: number;
    contractMonths: number;
    limit: number;
    gender?: GenderFilter;
  }) => Promise<BargainsResponse | null>;
  onSearchExtendedDb?: (
    tableType: number,
    query: string
  ) => Promise<{
    ok: boolean;
    results: Array<{
      refKey: string;
      uid: number;
      name: string;
      tableType: number;
      isFemale?: boolean;
    }>;
  }>;
  onOpenEntity: (
    refKey: string,
    name: string,
    kind?: "person" | "club",
    keepTeam?: boolean
  ) => void;
  onComparePlayers?: (refKey: string) => void;
  onToast?: (
    title: string,
    detail?: string,
    tone?: "success" | "error" | "info" | "warning"
  ) => void;
  onClausesLoaded?: (items: RamReleaseClauseHit[]) => void;
  readOnlyMode?: boolean;
  onGlobalSearchPlayers?: (
    query: string
  ) => Promise<Array<{ refKey: string; uid?: number; name: string; subtitle?: string }>>;
  renderAvatar?: (
    uid: number,
    name: string,
    kind: "person" | "club"
  ) => React.ReactNode;
}

type SubViewTab = "hunter" | "release_clauses" | "transfer_intel" | "extended_db";
type ExtendedDbCategoryFilter = "all" | "extended" | "core" | "history";

const BARGAIN_SUBVIEW_STORAGE_KEY = "fm27.bargains.subView.v1";
const VALID_SUBVIEWS: ReadonlyArray<SubViewTab> = [
  "hunter",
  "release_clauses",
  "transfer_intel",
  "extended_db",
];

function readStoredBargainSubView(): SubViewTab {
  try {
    const raw = window.sessionStorage.getItem(BARGAIN_SUBVIEW_STORAGE_KEY);
    if (raw && (VALID_SUBVIEWS as readonly string[]).includes(raw)) {
      return raw as SubViewTab;
    }
  } catch {
    // sessionStorage unavailable
  }
  return "hunter";
}

interface ModeOption {
  id: BargainMode;
  label: string;
  hint: string;
}

const MODE_OPTIONS: ModeOption[] = [
  { id: "all", label: "Tất cả", hint: "Tổng hợp mọi kèo hời nổi bật" },
  {
    id: "release_clause",
    label: "Phí phá vỡ",
    hint: "Điều khoản giải phóng thấp hơn giá thị trường",
  },
  {
    id: "expiring",
    label: "Hết HĐ ≤12t",
    hint: "Sắp đáo hạn hợp đồng / Bosman",
  },
  { id: "free", label: "Tự do", hint: "Cầu thủ tự do không tốn phí chuyển nhượng" },
  {
    id: "unhappy",
    label: "Bất mãn & Rao bán",
    hint: "Đang bất mãn hoặc bị CLB đưa lên sàn",
  },
  {
    id: "undervalued",
    label: "Giá hời vs PA",
    hint: "Định giá thị trường thấp vượt trội so với tiềm năng",
  },
];

const BUDGET_PRESETS: Array<{ label: string; value: number }> = [
  { label: "Mọi ngân sách", value: 0 },
  { label: "≤ £5M", value: 5_000_000 },
  { label: "≤ £15M", value: 15_000_000 },
  { label: "≤ £30M", value: 30_000_000 },
  { label: "≤ £50M", value: 50_000_000 },
  { label: "≤ £80M", value: 80_000_000 },
];

const CONTRACT_PRESETS: Array<{ label: string; value: number }> = [
  { label: "≤ 6 tháng (Bosman)", value: 6 },
  { label: "≤ 12 tháng", value: 12 },
  { label: "≤ 18 tháng", value: 18 },
  { label: "≤ 24 tháng", value: 24 },
];

function renderTableIcon(iconName: string, className = "w-4 h-4"): React.ReactNode {
  switch (iconName) {
    case "building":
      return <Building2 className={className} />;
    case "trophy":
      return <Trophy className={className} />;
    case "flame":
      return <Flame className={className} />;
    case "heart-pulse":
      return <HeartPulse className={className} />;
    case "map-pin":
      return <MapPin className={className} />;
    case "newspaper":
      return <Newspaper className={className} />;
    case "languages":
      return <Languages className={className} />;
    case "globe":
      return <Globe className={className} />;
    case "compass":
      return <Compass className={className} />;
    case "cloud-sun":
      return <CloudSun className={className} />;
    case "file-text":
      return <FileText className={className} />;
    case "users":
      return <Users className={className} />;
    case "shield":
      return <Shield className={className} />;
    case "medal":
      return <Medal className={className} />;
    case "flag":
      return <Flag className={className} />;
    default:
      return <Database className={className} />;
  }
}

function getScoreBarColor(score: number): string {
  if (score >= 82) return "bg-emerald-500";
  if (score >= 68) return "bg-sky-500";
  if (score >= 52) return "bg-amber-500";
  return "bg-slate-400";
}

function getScoreTextColor(score: number, dark: boolean): string {
  if (score >= 82) return dark ? "text-emerald-300" : "text-emerald-700";
  if (score >= 68) return dark ? "text-sky-300" : "text-sky-700";
  if (score >= 52) return dark ? "text-amber-300" : "text-amber-700";
  return "ink-secondary";
}

function getHiddenPillClass(val: number, dark: boolean): string {
  if (val >= 15) {
    return dark
      ? "bg-emerald-500/18 text-emerald-300"
      : "bg-emerald-500/14 text-emerald-700";
  }
  if (val >= 11) {
    return dark ? "bg-sky-500/16 text-sky-300" : "bg-sky-500/13 text-sky-700";
  }
  if (val > 0) {
    return dark
      ? "bg-amber-500/15 text-amber-300"
      : "bg-amber-500/13 text-amber-700";
  }
  return "surface-elevated ink-muted";
}

function formatScanDurationMs(ms?: number): string | null {
  if (typeof ms !== "number" || !Number.isFinite(ms) || ms < 0) return null;
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(2)}s`;
}

function formatClauseTypeVi(raw: string): string {
  switch (raw) {
    case "Minimum Fee":
      return "Phá vỡ chuẩn";
    case "CL Clubs":
      return "CLB dự C1";
    case "Foreign Clubs":
      return "CLB nước ngoài";
    case "Relegation":
      return "Xuống hạng";
    default:
      return raw || "Điều khoản";
  }
}

function isGoalkeeperPosition(position?: string): boolean {
  if (!position) return false;
  return /(^|[\s,/(])(gk|tm)([\s,/)]|$)|goalkeeper|thủ môn/i.test(position);
}

function getBargainAnalyticsKey(item: BargainItem): string {
  return item.refKey || `bargain_${item.uid}`;
}

export const BargainHunterView: React.FC<BargainHunterViewProps> = ({
  dark,
  connected,
  gameDate,
  scanItems,
  bridgeVersion,
  currencySymbol,
  wagePeriod,
  customWeightProfile,
  onOpenRoleWeightEditor,
  onFetchBargains,
  onSearchExtendedDb,
  onOpenEntity,
  onComparePlayers,
  onToast,
  onClausesLoaded,
  readOnlyMode = false,
  onGlobalSearchPlayers,
  renderAvatar,
}) => {
  const personMenu = usePersonContextMenu();
  const activeCurrency = currencySymbol || "£";
  const activeWagePeriod: WagePeriod = wagePeriod ?? "weekly";
  const [subView, setSubViewState] = useState<SubViewTab>(readStoredBargainSubView);
  const setSubView = useCallback((next: SubViewTab) => {
    setSubViewState(next);
    try {
      window.sessionStorage.setItem(BARGAIN_SUBVIEW_STORAGE_KEY, next);
    } catch {
      // ignore storage failures
    }
  }, []);
  const [liveResponse, setLiveResponse] = useState<BargainsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [hasTriggeredLive, setHasTriggeredLive] = useState(false);
  const autoScanTriggeredRef = useRef(false);
  const prevConnectedRef = useRef(connected);

  const BARGAIN_SORT_KEYS: readonly BargainSortField[] = useMemo(
    () => [
      "bargainScore",
      "pa",
      "ca",
      "gap",
      "age",
      "estimatedValueMax",
      "releaseClause",
      "valueDiscountPct",
      "monthsLeft",
      "wage",
    ],
    []
  );
  const BARGAIN_DEFAULT_RULES: readonly SortRule<BargainSortField>[] = useMemo(
    () => [{ key: "bargainScore", dir: "desc" }],
    []
  );
  const BARGAIN_ASC_KEYS: readonly BargainSortField[] = useMemo(
    () => ["age", "releaseClause", "monthsLeft"],
    []
  );
  const BARGAIN_SORT_LABELS: Record<BargainSortField, string> = useMemo(
    () => ({
      bargainScore: "Điểm Hời",
      pa: "CA / PA",
      ca: "CA",
      gap: "Phát triển",
      age: "Tuổi",
      estimatedValueMax: "Giá thị trường",
      releaseClause: "Điều khoản",
      valueDiscountPct: "% Chiết khấu",
      monthsLeft: "Hạn HĐ",
      wage: `Lương ${getWagePeriodLabel(activeWagePeriod).toLowerCase()}`,
    }),
    [activeWagePeriod]
  );

  const bargainSort = usePersistedMultiSort<BargainSortField>({
    storageKey: "fm27.sort.bargains.v1",
    validKeys: BARGAIN_SORT_KEYS,
    defaultRules: BARGAIN_DEFAULT_RULES,
    defaultAscKeys: BARGAIN_ASC_KEYS,
  });

  const [filter, setFilter] = useState<BargainFilterState>({
    mode: "all",
    query: "",
    maxAge: 28,
    minPa: 135,
    maxFee: 0,
    contractMonths: 12,
    gender: "all",
    sortBy: "bargainScore",
    sortDir: "desc",
  });
  const [hidePaTrap, setHidePaTrap] = useState(false);
  const [onlyBuyNow, setOnlyBuyNow] = useState(false);

  // Extended Database Browser state
  const [dbCategory, setDbCategory] = useState<ExtendedDbCategoryFilter>("all");
  const [selectedTable, setSelectedTable] = useState<ExtendedDbTableMeta>(
    EXTENDED_DB_TABLES[0]
  );
  const [dbQuery, setDbQuery] = useState("");
  const [dbSearching, setDbSearching] = useState(false);
  const [dbError, setDbError] = useState<string | null>(null);
  const [dbResults, setDbResults] = useState<
    Array<{
      refKey: string;
      uid: number;
      name: string;
      tableType: number;
      isFemale?: boolean;
    }>
  >([]);
  const [dbHasSearched, setDbHasSearched] = useState(false);

  const handleLoadTransferIntel = useCallback(
    (personRefKey?: string) => bridgeApi.getTransferIntel(personRefKey),
    []
  );
  const handleRunTransferIntelAction = useCallback(
    async (op: string, refKey: string, _label: string) => {
      const isClause =
        op === "buy_clause" || op === "sell_clause" || op === "buyback_clause";
      return bridgeApi.runTransferIntelAction(
        isClause ? { op, clauseAction: op, refKey } : { op, refKey }
      );
    },
    []
  );
  const handleOpenTransferIntelEntity = useCallback(
    (refKey: string, name: string) => onOpenEntity(refKey, name, "person"),
    [onOpenEntity]
  );
  const handleTransferIntelToast = useCallback(
    (
      title: string,
      detail?: string,
      tone?: "success" | "error" | "info" | "warning"
    ) => {
      onToast?.(title, detail, tone);
    },
    [onToast]
  );

  const fallbackResponse = useMemo(
    () => buildFallbackBargainsFromScan(scanItems, gameDate ?? ""),
    [scanItems, gameDate]
  );

  const activeResponse = useMemo<BargainsResponse>(() => {
    if (liveResponse && liveResponse.ok) return liveResponse;
    return fallbackResponse;
  }, [liveResponse, fallbackResponse]);

  const bridgeState = useMemo(
    () =>
      resolveBargainBridgeState({
        connected,
        bridgeVersion,
        liveResponse,
        scanError,
        loading,
        hasTriggeredLive,
      }),
    [connected, bridgeVersion, liveResponse, scanError, loading, hasTriggeredLive]
  );

  const baseDisplayItems = useMemo(
    () =>
      filterAndSortBargains(activeResponse.items, {
        ...filter,
        sortBy: bargainSort.rules[0]?.key ?? "bargainScore",
        sortDir: bargainSort.rules[0]?.dir ?? "desc",
        sortRules: bargainSort.rules,
      }),
    [activeResponse.items, filter, bargainSort.rules]
  );

  const analyticsByKey = useMemo(() => {
    const map = new Map<
      string,
      { peak: PeakCaProjection; meta: MetaScoreResult }
    >();
    for (const item of baseDisplayItems) {
      const isGk = isGoalkeeperPosition(item.position);
      const askingPrice =
        item.releaseClause > 0
          ? item.releaseClause
          : item.estimatedValueMax > 0
            ? item.estimatedValueMax
            : undefined;
      const peak = predictPeakCa({
        age: item.age,
        ca: item.ca,
        pa: item.pa,
        isGoalkeeper: isGk,
        professionalism:
          item.professionalism > 0 ? item.professionalism : undefined,
        injuryProneness:
          item.injuryProneness > 0 ? item.injuryProneness : undefined,
        weeklyWage: item.wage > 0 ? item.wage : undefined,
        askingPrice,
      });
      const meta = computePlayerMetaScore(
        {
          ca: item.ca,
          pa: item.pa,
          age: item.age,
          position: item.position,
          isGoalkeeper: isGk,
        },
        customWeightProfile
      );
      map.set(getBargainAnalyticsKey(item), { peak, meta });
    }
    return map;
  }, [baseDisplayItems, customWeightProfile]);

  const moneyballCounts = useMemo(() => {
    let buyNowCount = 0;
    let paTrapCount = 0;
    for (const item of baseDisplayItems) {
      const verdict = analyticsByKey.get(getBargainAnalyticsKey(item))?.peak.verdict;
      if (verdict === "buy_now") buyNowCount += 1;
      else if (verdict === "pa_trap") paTrapCount += 1;
    }
    return { buyNowCount, paTrapCount };
  }, [baseDisplayItems, analyticsByKey]);

  const displayItems = useMemo(() => {
    if (!hidePaTrap && !onlyBuyNow) return baseDisplayItems;
    return baseDisplayItems.filter((item) => {
      const verdict = analyticsByKey.get(getBargainAnalyticsKey(item))?.peak.verdict;
      if (onlyBuyNow && verdict !== "buy_now") return false;
      if (hidePaTrap && verdict === "pa_trap") return false;
      return true;
    });
  }, [baseDisplayItems, analyticsByKey, hidePaTrap, onlyBuyNow]);

  const summary = useMemo(
    () => computeBargainSummary(displayItems),
    [displayItems]
  );

  const filteredTables = useMemo(() => {
    if (dbCategory === "all") return EXTENDED_DB_TABLES;
    return EXTENDED_DB_TABLES.filter((t) => t.category === dbCategory);
  }, [dbCategory]);

  const handleRunScan = useCallback(
    async (overrideMode?: BargainMode) => {
      const targetMode = overrideMode ?? filter.mode;
      setLoading(true);
      setScanError(null);
      setHasTriggeredLive(true);
      try {
        const res = await onFetchBargains({
          mode: targetMode,
          maxAge: filter.maxAge,
          minPa: filter.minPa,
          maxFee: filter.maxFee,
          contractMonths: filter.contractMonths,
          limit: 100,
          gender: filter.gender ?? "all",
        });
        if (res && res.ok) {
          setLiveResponse({ ...res, isFallback: Boolean(res.isFallback) });
          if (res.isFallback && isBridgeV6OrNewer(bridgeVersion)) {
            setScanError(
              "Endpoint quét Release Clause tạm thời không phản hồi — đang hiển thị kết quả phân tích nhanh."
            );
          }
        } else {
          setLiveResponse(res);
          setScanError(
            res?.error ||
              (connected
                ? "Bridge tạm bận hoặc chưa phản hồi yêu cầu quét hàng hời."
                : "Chưa kết nối với FM27.")
          );
        }
      } catch (err) {
        setLiveResponse(null);
        setScanError(
          err instanceof Error
            ? err.message
            : "Không thể kết nối endpoint quét hàng hời v6.0"
        );
      } finally {
        setLoading(false);
      }
    },
    [
      bridgeVersion,
      connected,
      filter.mode,
      filter.maxAge,
      filter.minPa,
      filter.maxFee,
      filter.contractMonths,
      filter.gender,
      onFetchBargains,
    ]
  );

  // Auto-scan once on mount (or reconnect false -> true) ONLY when on the Bargain Hunter sub-tab,
  // deferred by 180ms so immediately switching to Agent & Điều khoản Pro never fires the heavy scan.
  useEffect(() => {
    const wasConnected = prevConnectedRef.current;
    prevConnectedRef.current = connected;

    if (!connected) {
      autoScanTriggeredRef.current = false;
      return;
    }

    const justReconnected = !wasConnected && connected;
    if (justReconnected) {
      autoScanTriggeredRef.current = false;
      setHasTriggeredLive(false);
    }

    if (subView !== "hunter") {
      return;
    }

    if (
      isBridgeV6OrNewer(bridgeVersion) &&
      (!hasTriggeredLive || justReconnected) &&
      !loading &&
      !autoScanTriggeredRef.current
    ) {
      const timer = window.setTimeout(() => {
        if (!autoScanTriggeredRef.current) {
          autoScanTriggeredRef.current = true;
          void handleRunScan();
        }
      }, 180);
      return () => window.clearTimeout(timer);
    }
  }, [connected, bridgeVersion, hasTriggeredLive, loading, subView, handleRunScan]);

  const handleToggleSort = (field: BargainSortField, e?: React.MouseEvent) => {
    bargainSort.onHeaderClick(field, e);
  };

  const handleSearchDb = async () => {
    if (!onSearchExtendedDb) return;
    setDbSearching(true);
    setDbError(null);
    setDbHasSearched(true);
    try {
      const res = await onSearchExtendedDb(selectedTable.tableType, dbQuery.trim());
      if (res && res.ok) {
        setDbResults(res.results ?? []);
      } else {
        setDbResults([]);
        setDbError("Không tìm thấy dữ liệu hoặc bảng chưa hỗ trợ tìm kiếm trực tiếp.");
      }
    } catch (err) {
      setDbResults([]);
      setDbError(
        err instanceof Error ? err.message : "Lỗi khi truy vấn bảng cơ sở dữ liệu."
      );
    } finally {
      setDbSearching(false);
    }
  };

  const renderSortIcon = (field: BargainSortField) => {
    const idx = bargainSort.getRuleIndex(field);
    const rule = bargainSort.getRule(field);
    return <SortHeaderIndicator ruleIndex={idx} dir={rule?.dir} />;
  };
  const bargainSortTip =
    "Click để sắp xếp · Giữ Shift+Click (hoặc bật Đa cột) để sắp xếp nhiều cột theo thứ tự 1, 2, 3...";

  const effectiveGameDate = activeResponse.gameDate || gameDate || "";
  const activeTurboMeta = activeResponse as BargainsResponse & {
    ramTurbo?: boolean;
    ramScanMs?: number;
    elapsedMs?: number;
  };
  const isRamTurbo = Boolean(
    !activeResponse.isFallback &&
      (activeTurboMeta.ramTurbo || activeResponse.scanned >= 50_000)
  );
  const ramScanMs =
    typeof activeTurboMeta.ramScanMs === "number" &&
    Number.isFinite(activeTurboMeta.ramScanMs)
      ? activeTurboMeta.ramScanMs
      : undefined;
  const elapsedMs =
    typeof activeTurboMeta.elapsedMs === "number" &&
    Number.isFinite(activeTurboMeta.elapsedMs)
      ? activeTurboMeta.elapsedMs
      : undefined;
  const ramTurboDuration = formatScanDurationMs(elapsedMs ?? ramScanMs);
  const ramTurboTooltip = (() => {
    const parts = [
      `Quét nhanh toàn thế giới · Quét toàn bộ ${activeResponse.scanned.toLocaleString("en-US")} nhân sự trực tiếp trong game FM27`,
    ];
    const ramStr = formatScanDurationMs(ramScanMs);
    const elapsedStr = formatScanDurationMs(elapsedMs);
    if (ramStr && elapsedStr && ramStr !== elapsedStr) {
      parts.push(`Quét ${ramStr} · Tổng ${elapsedStr}`);
    } else if (elapsedStr) {
      parts.push(`Hoàn tất trong ${elapsedStr}`);
    } else if (ramStr) {
      parts.push(`Quét trong ${ramStr}`);
    }
    return parts.join(" — ");
  })();

  return (
    <div className="space-y-4 animate-enter pb-10">
      {/* Top Header & Sub-mode Switcher */}
      <div className="surface-hero rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-accent-soft text-accent">
                <Sparkles className="w-3.5 h-3.5" />
                {bridgeState.versionBadgeLabel}
              </span>
              {isRamTurbo && (
                <span
                  title={ramTurboTooltip}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-accent-soft text-accent tabular-nums"
                >
                  <Zap className="w-3 h-3 shrink-0" />
                  <span>Đọc nhanh</span>
                  {activeResponse.scanned > 0 && (
                    <span className="opacity-85 font-medium">
                      · {activeResponse.scanned.toLocaleString("en-US")} nhân sự
                      {ramTurboDuration ? ` · ${ramTurboDuration}` : ""}
                    </span>
                  )}
                </span>
              )}
              {effectiveGameDate && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium surface-elevated ink-secondary tabular-nums">
                  <CalendarClock className="w-3 h-3" />
                  Ngày game: {formatIsoDateDisplay(effectiveGameDate)}
                </span>
              )}
              {!connected && (
                <span
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium ${
                    dark
                      ? "bg-rose-500/18 text-rose-300"
                      : "bg-rose-500/14 text-rose-700"
                  }`}
                >
                  <WifiOff className="w-3 h-3" />
                  Chưa kết nối FM27
                </span>
              )}
            </div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight ink-primary">
              Thợ săn Hàng Hời & Release Clause
            </h1>
            <p className="text-xs sm:text-sm ink-secondary max-w-2xl">
              Săn lùng cầu thủ có phí phá vỡ hời, sắp hết hợp đồng Bosman, cầu thủ tự do,
              bất mãn hoặc định giá thấp hơn tiềm năng — kèm trình duyệt 16 bảng cơ sở dữ liệu mở rộng.
            </p>
          </div>

          {/* Sub-mode Switcher */}
          <div className="surface-well p-1 rounded-xl flex flex-wrap items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setSubView("hunter")}
              className={`h-8 px-3.5 rounded-lg text-xs font-semibold leading-none inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
                subView === "hunter"
                  ? "bg-accent"
                  : "ink-secondary hover:ink-primary"
              }`}
            >
              <Tag className="w-3.5 h-3.5 shrink-0" />
              Thợ săn Hàng Hời
            </button>
            <button
              type="button"
              onClick={() => setSubView("release_clauses")}
              className={`h-8 px-3.5 rounded-lg text-xs font-semibold leading-none inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
                subView === "release_clauses"
                  ? "bg-accent"
                  : "ink-secondary hover:ink-primary"
              }`}
            >
              <Zap className="w-3.5 h-3.5 shrink-0" />
              Phá vỡ HĐ (quét nhanh)
            </button>
            <button
              type="button"
              onClick={() => setSubView("transfer_intel")}
              className={`h-8 px-3.5 rounded-lg text-xs font-semibold leading-none inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
                subView === "transfer_intel"
                  ? "bg-accent"
                  : "ink-secondary hover:ink-primary"
              }`}
            >
              <Briefcase className="w-3.5 h-3.5 shrink-0" />
              Agent &amp; Điều khoản Pro
            </button>
            <button
              type="button"
              onClick={() => setSubView("extended_db")}
              className={`h-8 px-3.5 rounded-lg text-xs font-semibold leading-none inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
                subView === "extended_db"
                  ? "bg-accent"
                  : "ink-secondary hover:ink-primary"
              }`}
            >
              <Database className="w-3.5 h-3.5 shrink-0" />
              Kho Bảng Mở Rộng (16 bảng DB)
            </button>
          </div>
        </div>

        {/* Non-intrusive v5.3 fallback banner (ONLY on confirmed legacy bridge) */}
        {subView === "hunter" && bridgeState.bannerKind === "legacy_v5" && (
          <div
            className={`rounded-xl px-3.5 py-2.5 flex items-center gap-2.5 text-xs ${
              dark
                ? "bg-amber-500/14 text-amber-200"
                : "bg-amber-500/12 text-amber-800"
            }`}
          >
            <Info className="w-4 h-4 shrink-0" />
            <span className="leading-relaxed">
              Đang phân tích từ dữ liệu Genie Scout live (v5.3) — khởi động lại FM27 với Bridge v6.0 để quét trực tiếp điều khoản Release Clause ẩn
            </span>
          </div>
        )}
      </div>

      {subView === "hunter" ? (
        <>
          {/* Top Hero Summary Strip: 4 KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
            {/* KPI 1: Total Bargains */}
            <div className="surface-card rounded-2xl p-4 flex flex-col justify-between gap-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider ink-muted">
                  Tổng hàng hời phát hiện
                </span>
                <span
                  className={`w-8 h-8 rounded-xl flex items-center justify-center ${
                    dark
                      ? "bg-emerald-500/16 text-emerald-300"
                      : "bg-emerald-500/14 text-emerald-700"
                  }`}
                >
                  <Radar className="w-4 h-4" />
                </span>
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-extrabold tabular-nums ink-primary">
                  {bridgeState.isInitialScanning && activeResponse.scanned === 0
                    ? "…"
                    : summary.totalCount}
                </span>
                <span
                  className="text-xs ink-muted tabular-nums"
                  title={isRamTurbo ? ramTurboTooltip : undefined}
                >
                  {bridgeState.isInitialScanning && activeResponse.scanned === 0
                    ? "Đang quét trực tiếp..."
                    : `/ ${activeResponse.scanned.toLocaleString("en-US")} đã quét${
                        isRamTurbo && ramTurboDuration
                          ? ` · ${ramTurboDuration}`
                          : ""
                      }`}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <span
                  className={`px-2 py-0.5 rounded-md font-medium ${
                    dark
                      ? "bg-sky-500/16 text-sky-300"
                      : "bg-sky-500/13 text-sky-700"
                  }`}
                >
                  {summary.wonderkidCount} Wonderkid
                </span>
                <span
                  className={`px-2 py-0.5 rounded-md font-medium ${
                    dark
                      ? "bg-emerald-500/16 text-emerald-300"
                      : "bg-emerald-500/13 text-emerald-700"
                  }`}
                >
                  {summary.freeAgentCount} Tự do
                </span>
              </div>
            </div>

            {/* KPI 2: Best Release Clause / Avg Discount */}
            <div className="surface-card rounded-2xl p-4 flex flex-col justify-between gap-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider ink-muted">
                  Phí phá vỡ hời nhất / Chiết khấu TB
                </span>
                <span
                  className={`w-8 h-8 rounded-xl flex items-center justify-center ${
                    dark
                      ? "bg-amber-500/16 text-amber-300"
                      : "bg-amber-500/14 text-amber-700"
                  }`}
                >
                  <Percent className="w-4 h-4" />
                </span>
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-extrabold tabular-nums ink-primary">
                  {summary.bestDiscountItem
                    ? `-${summary.bestDiscountItem.valueDiscountPct}%`
                    : `${summary.releaseClauseCount}`}
                </span>
                <span className="text-xs ink-muted tabular-nums">
                  {summary.avgDiscountPct > 0
                    ? `TB -${summary.avgDiscountPct}%`
                    : "điều khoản phá vỡ"}
                </span>
              </div>
              <div className="text-[11px] ink-secondary truncate">
                {summary.bestDiscountItem ? (
                  <button
                    type="button"
                    onClick={() =>
                      onOpenEntity(
                        summary.bestDiscountItem!.refKey,
                        summary.bestDiscountItem!.name,
                        "person"
                      )
                    }
                    className="hover:text-accent transition-colors font-medium truncate cursor-pointer"
                  >
                    {summary.bestDiscountItem.name}
                    {summary.bestDiscountItem.releaseClause > 0
                      ? ` • ${formatGbpCompact(summary.bestDiscountItem.releaseClause)}`
                      : ""}
                  </button>
                ) : (
                  <span>{bridgeState.releaseClauseEmptySubtitle}</span>
                )}
              </div>
            </div>

            {/* KPI 3: Expiring <= 12m & Bosman */}
            <div className="surface-card rounded-2xl p-4 flex flex-col justify-between gap-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider ink-muted">
                  Sắp hết HĐ ≤12t & Bosman
                </span>
                <span
                  className={`w-8 h-8 rounded-xl flex items-center justify-center ${
                    dark
                      ? "bg-rose-500/16 text-rose-300"
                      : "bg-rose-500/14 text-rose-700"
                  }`}
                >
                  <CalendarClock className="w-4 h-4" />
                </span>
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-extrabold tabular-nums ink-primary">
                  {summary.expiringCount}
                </span>
                <span className="text-xs ink-muted">cầu thủ sắp đáo hạn</span>
              </div>
              <div className="flex items-center gap-1.5 text-[11px]">
                <span
                  className={`px-2 py-0.5 rounded-md font-semibold tabular-nums ${
                    dark
                      ? "bg-rose-500/18 text-rose-300"
                      : "bg-rose-500/14 text-rose-700"
                  }`}
                >
                  {summary.bosmanCount} Bosman ≤6t
                </span>
                {summary.unhappyCount > 0 && (
                  <span
                    className={`px-2 py-0.5 rounded-md font-medium tabular-nums ${
                      dark
                        ? "bg-orange-500/16 text-orange-300"
                        : "bg-orange-500/14 text-orange-700"
                    }`}
                  >
                    {summary.unhappyCount} bất mãn
                  </span>
                )}
              </div>
            </div>

            {/* KPI 4: Highest Bargain Score */}
            <div className="surface-card rounded-2xl p-4 flex flex-col justify-between gap-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider ink-muted">
                  Điểm Bargain cao nhất
                </span>
                <span className="w-8 h-8 rounded-xl flex items-center justify-center bg-accent-soft text-accent">
                  <Award className="w-4 h-4" />
                </span>
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-extrabold tabular-nums text-accent">
                  {summary.topScore}
                </span>
                <span className="text-xs ink-muted">/ 100 điểm</span>
              </div>
              <div className="text-[11px] ink-secondary truncate">
                {summary.topItem ? (
                  <button
                    type="button"
                    onClick={() =>
                      onOpenEntity(
                        summary.topItem!.refKey,
                        summary.topItem!.name,
                        "person"
                      )
                    }
                    className="hover:text-accent transition-colors font-semibold truncate cursor-pointer"
                  >
                    {summary.topItem.name} • PA {summary.topItem.pa} ({summary.topItem.age}t)
                  </button>
                ) : (
                  <span>Chưa có dữ liệu hàng hời</span>
                )}
              </div>
            </div>
          </div>

          {/* Mode Pills + Compact Filter Bar */}
          <div className="surface-card rounded-2xl p-4 space-y-3.5">
            {/* Bargain Mode Switcher Pills + Men/Women Filter */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {MODE_OPTIONS.map((opt) => {
                  const active = filter.mode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      title={opt.hint}
                      onClick={() =>
                        setFilter((prev) => ({ ...prev, mode: opt.id }))
                      }
                      className={`h-8 px-3 rounded-xl text-xs font-semibold leading-none inline-flex items-center justify-center whitespace-nowrap transition-all cursor-pointer ${
                        active
                          ? "bg-accent"
                          : "surface-elevated ink-secondary hover:ink-primary"
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>

              <div
                role="group"
                aria-label="Lọc bóng đá Nam / Nữ"
                className="surface-well inline-flex p-0.5 rounded-xl items-center gap-0.5 shrink-0"
              >
                {(
                  [
                    { id: "all", label: "Nam & Nữ" },
                    { id: "male", label: "Nam" },
                    { id: "female", label: "Nữ (Women)" },
                  ] as Array<{ id: GenderFilter; label: string }>
                ).map((g) => {
                  const active = (filter.gender ?? "all") === g.id;
                  return (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() =>
                        setFilter((prev) => ({ ...prev, gender: g.id }))
                      }
                      className={`h-7 px-2.5 rounded-[10px] text-[11px] font-semibold transition cursor-pointer whitespace-nowrap inline-flex items-center ${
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

            {/* Compact Filter Controls — strictly uniform h-9 (36px) across all inputs, selects & button */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5 items-end">
              {/* Search Name / Club / Position */}
              <div className="lg:col-span-3 space-y-1.5">
                <label className="text-[11px] font-medium leading-4 ink-muted block">
                  Tìm tên, CLB, vị trí
                </label>
                <div className="h-9 surface-well rounded-xl px-3 flex items-center gap-2">
                  <Search className="w-3.5 h-3.5 ink-muted shrink-0" />
                  <input
                    type="text"
                    value={filter.query}
                    onChange={(e) =>
                      setFilter((prev) => ({ ...prev, query: e.target.value }))
                    }
                    placeholder="VD: Yamal, ST, Real Madrid..."
                    className="w-full h-full bg-transparent text-[12.5px] leading-none ink-primary placeholder:ink-muted outline-none"
                  />
                  {filter.query && (
                    <button
                      type="button"
                      onClick={() =>
                        setFilter((prev) => ({ ...prev, query: "" }))
                      }
                      className="ink-muted hover:ink-primary inline-flex items-center justify-center shrink-0 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {/* Max Age */}
              <div className="lg:col-span-2 space-y-1.5">
                <label className="text-[11px] font-medium leading-4 ink-muted block">
                  Tuổi tối đa
                </label>
                <div className="h-9 surface-well rounded-xl px-3 flex items-center justify-between gap-2">
                  <input
                    type="number"
                    min={15}
                    max={45}
                    value={filter.maxAge || ""}
                    onChange={(e) => {
                      const v = parseInt(e.target.value, 10);
                      setFilter((prev) => ({
                        ...prev,
                        maxAge: Number.isFinite(v) ? Math.max(0, Math.min(45, v)) : 0,
                      }));
                    }}
                    placeholder="45"
                    className="w-full h-full bg-transparent text-[12.5px] leading-none font-semibold tabular-nums ink-primary outline-none"
                  />
                  <span className="text-[11px] leading-none ink-muted shrink-0">tuổi</span>
                </div>
              </div>

              {/* Min PA */}
              <div className="lg:col-span-2 space-y-1.5">
                <label className="text-[11px] font-medium leading-4 ink-muted block">
                  PA tối thiểu
                </label>
                <div className="h-9 surface-well rounded-xl px-3 flex items-center justify-between gap-2">
                  <input
                    type="number"
                    min={0}
                    max={200}
                    value={filter.minPa || ""}
                    onChange={(e) => {
                      const v = parseInt(e.target.value, 10);
                      setFilter((prev) => ({
                        ...prev,
                        minPa: Number.isFinite(v) ? Math.max(0, Math.min(200, v)) : 0,
                      }));
                    }}
                    placeholder="135"
                    className="w-full h-full bg-transparent text-[12.5px] leading-none font-semibold tabular-nums ink-primary outline-none"
                  />
                  <span className="text-[11px] leading-none ink-muted shrink-0">PA</span>
                </div>
              </div>

              {/* Max Fee */}
              <div className="lg:col-span-2 space-y-1.5">
                <label className="text-[11px] font-medium leading-4 ink-muted block">
                  Ngân sách tối đa
                </label>
                <div className="relative h-9 surface-well rounded-xl flex items-center">
                  <AppSelect
                    value={String(filter.maxFee)}
                    onChange={(v) =>
                      setFilter((prev) => ({
                        ...prev,
                        maxFee: Number(v) || 0,
                      }))
                    }
                    options={BUDGET_PRESETS.map((b) => ({ value: String(b.value), label: b.label }))}
                    hideChevron
                    className="w-full h-full bg-transparent pl-3 pr-7 py-0 text-[12.5px] leading-none font-semibold ink-primary outline-none"
                  />
                  <ChevronDown className="w-3.5 h-3.5 ink-muted pointer-events-none absolute right-2.5 shrink-0" />
                </div>
              </div>

              {/* Contract Months */}
              <div className="lg:col-span-1 space-y-1.5">
                <label className="text-[11px] font-medium leading-4 ink-muted block">
                  Hạn HĐ
                </label>
                <div className="relative h-9 surface-well rounded-xl flex items-center">
                  <AppSelect
                    value={String(filter.contractMonths)}
                    onChange={(v) =>
                      setFilter((prev) => ({
                        ...prev,
                        contractMonths: Number(v) || 12,
                      }))
                    }
                    options={CONTRACT_PRESETS.map((c) => ({ value: String(c.value), label: `${c.value}t` }))}
                    hideChevron
                    className="w-full h-full bg-transparent pl-2.5 pr-6 py-0 text-[12.5px] leading-none font-semibold ink-primary outline-none"
                  />
                  <ChevronDown className="w-3.5 h-3.5 ink-muted pointer-events-none absolute right-2 shrink-0" />
                </div>
              </div>

              {/* Scan Action Button */}
              <div className="lg:col-span-2">
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => handleRunScan()}
                  className="w-full h-9 btn-primary rounded-xl px-4 text-[12.5px] leading-none inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer disabled:opacity-50"
                >
                  {loading ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                      Đang quét...
                    </>
                  ) : (
                    <>
                      <Radar className="w-3.5 h-3.5 shrink-0" />
                      Quét Hàng Hời
                    </>
                  )}
                </button>
              </div>
            </div>

            {bridgeState.bannerKind === "v6_error" && (
              <div
                className={`rounded-xl px-3.5 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2.5 ${
                  dark
                    ? "bg-rose-500/14 text-rose-200"
                    : "bg-rose-500/12 text-rose-800"
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span className="leading-relaxed">
                    {scanError ||
                      "Không thể hoàn tất quét hàng hời từ Bridge v6.0 lúc này."}
                  </span>
                </div>
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => handleRunScan()}
                  className={`h-8 px-3 rounded-lg text-xs font-semibold leading-none inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 transition-colors ${
                    dark
                      ? "bg-rose-500/24 text-rose-100 hover:bg-rose-500/32"
                      : "bg-rose-500/18 text-rose-900 hover:bg-rose-500/26"
                  }`}
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
                  Thử quét lại
                </button>
              </div>
            )}
          </div>

          {/* Interactive Bargain Matrix Scatter Chart (Collapsible) */}
          <BargainScatterChart
            items={displayItems}
            dark={dark}
            onOpenPlayer={(refKey, name) => onOpenEntity(refKey, name, "person")}
          />

          {/* Rich Sortable Data Table */}
          <div className="surface-card rounded-2xl overflow-hidden">
            <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-2 surface-elevated">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-bold ink-primary">
                  Danh sách Hàng Hời
                </span>
                <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-accent-soft text-accent tabular-nums">
                  {displayItems.length} kết quả
                </span>
                {bridgeState.isInitialScanning && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium surface-well ink-secondary">
                    <Loader2 className="w-3 h-3 animate-spin text-accent" />
                    Đang quét trực tiếp từ FM27...
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setHidePaTrap((prev) => !prev)}
                  title="Ẩn các cầu thủ bị đánh dấu Bẫy PA ảo (xác suất chạm trần PA thấp)"
                  className={`h-7 px-2.5 rounded-lg text-[11px] font-semibold leading-none inline-flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
                    hidePaTrap
                      ? dark
                        ? "bg-rose-500/22 text-rose-200"
                        : "bg-rose-500/16 text-rose-700"
                      : "surface-well ink-secondary hover:ink-primary"
                  }`}
                >
                  <ShieldAlert className="w-3 h-3 shrink-0" />
                  <span>Lọc Bẫy PA ảo</span>
                  {moneyballCounts.paTrapCount > 0 && (
                    <span className="tabular-nums opacity-80">
                      ({moneyballCounts.paTrapCount})
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setOnlyBuyNow((prev) => !prev)}
                  title="Chỉ hiển thị các kèo Moneyball được khuyến nghị Mua ngay"
                  className={`h-7 px-2.5 rounded-lg text-[11px] font-semibold leading-none inline-flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
                    onlyBuyNow
                      ? dark
                        ? "bg-emerald-500/22 text-emerald-200"
                        : "bg-emerald-500/16 text-emerald-700"
                      : "surface-well ink-secondary hover:ink-primary"
                  }`}
                >
                  <TrendingUp className="w-3 h-3 shrink-0" />
                  <span>Chỉ Mua ngay</span>
                  {moneyballCounts.buyNowCount > 0 && (
                    <span className="tabular-nums opacity-80">
                      ({moneyballCounts.buyNowCount})
                    </span>
                  )}
                </button>

                {onOpenRoleWeightEditor ? (
                  <button
                    type="button"
                    onClick={onOpenRoleWeightEditor}
                    title={
                      customWeightProfile
                        ? `Đang dùng bộ trọng số Meta: ${customWeightProfile.name} — nhấn để tùy chỉnh`
                        : "Tùy chỉnh bộ trọng số FM-Arena Meta & Vai trò"
                    }
                    className={`h-7 px-2.5 rounded-lg text-[11px] font-semibold leading-none inline-flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
                      customWeightProfile
                        ? "bg-accent-soft text-accent"
                        : "surface-well ink-secondary hover:ink-primary"
                    }`}
                  >
                    <SlidersHorizontal className="w-3 h-3 shrink-0" />
                    <span className="max-w-[140px] truncate">
                      {customWeightProfile
                        ? customWeightProfile.name
                        : "Trọng số Meta"}
                    </span>
                  </button>
                ) : customWeightProfile ? (
                  <span
                    title={`Đang áp dụng bộ trọng số: ${customWeightProfile.name}`}
                    className="h-7 px-2.5 rounded-lg text-[11px] font-semibold leading-none inline-flex items-center gap-1.5 bg-accent-soft text-accent whitespace-nowrap max-w-[160px]"
                  >
                    <SlidersHorizontal className="w-3 h-3 shrink-0" />
                    <span className="truncate">{customWeightProfile.name}</span>
                  </span>
                ) : null}
              </div>
            </div>

            {bridgeState.isInitialScanning && displayItems.length === 0 ? (
              <div className="py-14 px-6 text-center space-y-3">
                <div className="w-12 h-12 rounded-2xl bg-accent-soft text-accent mx-auto flex items-center justify-center">
                  <Loader2 className="w-6 h-6 animate-spin" />
                </div>
                <div className="space-y-1">
                  <p className="text-sm font-semibold ink-primary">
                    Đang quét hàng hời & điều khoản Release Clause...
                  </p>
                  <p className="text-xs ink-secondary max-w-md mx-auto">
                    Đang đọc dữ liệu hợp đồng, phí phá vỡ ẩn và định giá thị trường trực tiếp từ{" "}
                    <strong className="ink-primary">{bridgeState.versionBadgeLabel}</strong>.
                  </p>
                </div>
              </div>
            ) : displayItems.length === 0 ? (
              <div className="py-14 px-6 text-center space-y-3">
                <div className="w-12 h-12 rounded-2xl surface-elevated mx-auto flex items-center justify-center ink-muted">
                  <Tag className="w-6 h-6" />
                </div>
                <div className="space-y-1">
                  <p className="text-sm font-semibold ink-primary">
                    Chưa tìm thấy cầu thủ hàng hời phù hợp bộ lọc hiện tại
                  </p>
                  <p className="text-xs ink-secondary max-w-md mx-auto">
                    Hãy nới lỏng bộ lọc (Tuổi, PA tối thiểu hoặc Ngân sách) hoặc nhấn{" "}
                    <strong className="ink-primary">Quét Hàng Hời</strong> để quét trực tiếp từ save FM27.
                  </p>
                </div>
                <div className="flex items-center justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setHidePaTrap(false);
                      setOnlyBuyNow(false);
                      setFilter((prev) => ({
                        ...prev,
                        mode: "all",
                        query: "",
                        maxAge: 35,
                        minPa: 115,
                        maxFee: 0,
                      }));
                    }}
                    className="btn-tonal h-9 px-3.5 rounded-xl text-[12.5px] leading-none inline-flex items-center justify-center cursor-pointer"
                  >
                    Đặt lại bộ lọc
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRunScan("all")}
                    disabled={loading}
                    className="btn-primary h-9 px-4 rounded-xl text-[12.5px] leading-none inline-flex items-center justify-center cursor-pointer disabled:opacity-50"
                  >
                    Quét ngay
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between gap-2 px-3 py-1.5 surface-elevated">
                  <div className="flex-1 min-w-0">
                    <MultiSortChainBar sort={bargainSort} labels={BARGAIN_SORT_LABELS} />
                  </div>
                  <MultiSortToggleButton sort={bargainSort} compact />
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left min-w-[1160px]">
                    <thead>
                      <tr className="text-[11px] font-semibold uppercase tracking-wider ink-muted surface-well">
                        <th className="py-2.5 pl-4 pr-3">Cầu thủ</th>
                        <th className="py-2.5 px-2.5">Vị trí</th>
                        <th className="py-2.5 px-2.5">
                          <button
                            type="button"
                            title={bargainSortTip}
                            onClick={(e) => handleToggleSort("age", e)}
                            className={`group/sort inline-flex items-center gap-1 cursor-pointer transition ${
                              bargainSort.getRuleIndex("age") >= 0
                                ? "text-accent"
                                : "hover:ink-primary"
                            }`}
                          >
                            Tuổi {renderSortIcon("age")}
                          </button>
                        </th>
                        <th className="py-2.5 px-2.5">CLB</th>
                        <th className="py-2.5 px-2.5">
                          <button
                            type="button"
                            title={bargainSortTip}
                            onClick={(e) => handleToggleSort("pa", e)}
                            className={`group/sort inline-flex items-center gap-1 cursor-pointer transition ${
                              bargainSort.getRuleIndex("pa") >= 0
                                ? "text-accent"
                                : "hover:ink-primary"
                            }`}
                          >
                            CA / PA {renderSortIcon("pa")}
                          </button>
                        </th>
                        <th
                          className="py-2.5 px-2.5"
                          title="Đánh giá Moneyball (Đỉnh CA thực tế) & Điểm FM-Arena Meta"
                        >
                          Moneyball / Meta
                        </th>
                        <th className="py-2.5 px-2.5">
                          <button
                            type="button"
                            title={bargainSortTip}
                            onClick={(e) => handleToggleSort("estimatedValueMax", e)}
                            className={`group/sort inline-flex items-center gap-1 cursor-pointer transition ${
                              bargainSort.getRuleIndex("estimatedValueMax") >= 0
                                ? "text-accent"
                                : "hover:ink-primary"
                            }`}
                          >
                            Giá thị trường {renderSortIcon("estimatedValueMax")}
                          </button>
                        </th>
                        <th className="py-2.5 px-2.5">
                          <button
                            type="button"
                            title={bargainSortTip}
                            onClick={(e) => handleToggleSort("releaseClause", e)}
                            className={`group/sort inline-flex items-center gap-1 cursor-pointer transition ${
                              bargainSort.getRuleIndex("releaseClause") >= 0
                                ? "text-accent"
                                : "hover:ink-primary"
                            }`}
                          >
                            Điều khoản / Phá vỡ {renderSortIcon("releaseClause")}
                          </button>
                        </th>
                        <th className="py-2.5 px-2.5">
                          <button
                            type="button"
                            title={bargainSortTip}
                            onClick={(e) => handleToggleSort("monthsLeft", e)}
                            className={`group/sort inline-flex items-center gap-1 cursor-pointer transition ${
                              bargainSort.getRuleIndex("monthsLeft") >= 0
                                ? "text-accent"
                                : "hover:ink-primary"
                            }`}
                          >
                            Hạn HĐ {renderSortIcon("monthsLeft")}
                          </button>
                        </th>
                        <th className="py-2.5 px-2.5">Chỉ số ẩn</th>
                        <th className="py-2.5 px-2.5">
                          <button
                            type="button"
                            title={bargainSortTip}
                            onClick={(e) => handleToggleSort("bargainScore", e)}
                            className={`group/sort inline-flex items-center gap-1 cursor-pointer transition ${
                              bargainSort.getRuleIndex("bargainScore") >= 0
                                ? "text-accent"
                                : "hover:ink-primary"
                            }`}
                          >
                            Điểm Hời {renderSortIcon("bargainScore")}
                          </button>
                        </th>
                        <th className="py-2.5 pl-2.5 pr-4 text-right">Thao tác</th>
                      </tr>
                    </thead>
                  <tbody>
                    {displayItems.map((item: BargainItem) => {
                      const effPa = resolveEffectivePa(item.pa);
                      const wageDisplay = formatWageByPeriod(
                        item.wage,
                        activeCurrency,
                        activeWagePeriod
                      );
                      const isWonderkid = item.age > 0 && item.age <= 21 && effPa >= 150;
                      const isBosman =
                        !item.isFreeAgent && item.monthsLeft >= 0 && item.monthsLeft <= 6;
                      const isExpiringSoon =
                        !item.isFreeAgent && item.monthsLeft > 6 && item.monthsLeft <= 12;
                      const analytics = analyticsByKey.get(
                        getBargainAnalyticsKey(item)
                      );
                      const peak =
                        analytics?.peak ??
                        predictPeakCa({
                          age: item.age,
                          ca: item.ca,
                          pa: item.pa,
                          isGoalkeeper: isGoalkeeperPosition(item.position),
                          professionalism:
                            item.professionalism > 0
                              ? item.professionalism
                              : undefined,
                          injuryProneness:
                            item.injuryProneness > 0
                              ? item.injuryProneness
                              : undefined,
                          weeklyWage: item.wage > 0 ? item.wage : undefined,
                          askingPrice:
                            item.releaseClause > 0
                              ? item.releaseClause
                              : item.estimatedValueMax > 0
                                ? item.estimatedValueMax
                                : undefined,
                        });
                      const meta =
                        analytics?.meta ??
                        computePlayerMetaScore(
                          {
                            ca: item.ca,
                            pa: item.pa,
                            age: item.age,
                            position: item.position,
                            isGoalkeeper: isGoalkeeperPosition(item.position),
                          },
                          customWeightProfile
                        );
                      const usingCustomMeta = Boolean(
                        customWeightProfile && meta.customScore !== undefined
                      );
                      const displayMetaScore = usingCustomMeta
                        ? meta.customScore!
                        : meta.metaScore;
                      const fairValueText =
                        peak.estimatedFairValue > 0
                          ? formatMoney(peak.estimatedFairValue, activeCurrency)
                          : "—";
                      const moneyballTooltip = `${peak.verdictLabel} · Đỉnh CA thực tế ~${peak.realisticPeakCa}/${peak.effectivePa} (${peak.paReachProbability}% chạm PA · đỉnh ~${peak.peakAge}t)\nGiá trị hợp lý ước tính: ${fairValueText}\n${peak.verdictReason}`;
                      const metaTooltip = `FM-Arena Meta: ${meta.metaScore}/100 (${meta.verdictLabel}) · Thể chất: ${meta.physicalIndex}${
                        usingCustomMeta && customWeightProfile
                          ? `\nTrọng số "${customWeightProfile.name}": ${meta.customScore}/100 (${meta.customVerdictLabel ?? meta.verdictLabel})`
                          : customWeightProfile && meta.isEstimated
                          ? `\nTrọng số "${customWeightProfile.name}": cần chỉ số thật (mở Trình sửa để xem)`
                          : ""
                      }${
                        meta.isEstimated
                          ? "\nƯớc lượng theo CA/PA/Tuổi — mở Trình sửa để xem đủ 36 chỉ số"
                          : ""
                      }`;

                      return (
                        <tr
                          key={item.refKey || `bargain_${item.uid}`}
                          className="row-zebra row-interactive text-xs align-middle"
                          onContextMenu={
                            item.refKey
                              ? (e) =>
                                  personMenu.open(e, {
                                    refKey: item.refKey,
                                    name: item.name,
                                    uid: item.uid,
                                    clubName: item.club,
                                  })
                              : undefined
                          }
                        >
                          {/* Player Name + Avatar + Tags */}
                          <td className="py-2.5 pl-4 pr-3">
                            <div className="flex items-center gap-2.5 min-w-[200px]">
                              {renderAvatar ? (
                                <div className="shrink-0">
                                  {renderAvatar(item.uid, item.name, "person")}
                                </div>
                              ) : (
                                <div className="w-8 h-8 rounded-xl surface-elevated flex items-center justify-center text-[11px] font-bold ink-secondary shrink-0">
                                  {item.name.slice(0, 2).toUpperCase()}
                                </div>
                              )}
                              <div className="min-w-0 space-y-0.5">
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onOpenEntity(item.refKey, item.name, "person")
                                    }
                                    className="font-semibold ink-primary hover:text-accent transition-colors truncate block max-w-[190px] text-left cursor-pointer"
                                    title={item.name}
                                  >
                                    {item.name}
                                  </button>
                                  {inferIsWomenEntity({
                                    name: item.name,
                                    kind: "person",
                                    isFemale: item.isFemale,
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
                                </div>
                                <div className="flex flex-wrap items-center gap-1">
                                  {item.nationality && (
                                    <span className="text-[10px] ink-muted mr-0.5">
                                      {item.nationality}
                                    </span>
                                  )}
                                  {item.bargainTags.slice(0, 3).map((tag) => {
                                    const meta = getBargainTagMeta(tag, dark);
                                    return (
                                      <span
                                        key={tag}
                                        className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${meta.className}`}
                                      >
                                        {meta.shortLabel}
                                      </span>
                                    );
                                  })}
                                </div>
                              </div>
                            </div>
                          </td>

                          {/* Position */}
                          <td className="py-2.5 px-2.5 whitespace-nowrap">
                            <span className="px-2 py-0.5 rounded-lg surface-elevated text-[11px] font-semibold ink-primary">
                              {item.position || "—"}
                            </span>
                          </td>

                          {/* Age */}
                          <td className="py-2.5 px-2.5 tabular-nums whitespace-nowrap">
                            <span
                              className={`font-semibold ${
                                isWonderkid
                                  ? dark
                                    ? "text-sky-300"
                                    : "text-sky-700"
                                  : "ink-primary"
                              }`}
                            >
                              {item.age > 0 ? item.age : "—"}
                            </span>
                          </td>

                          {/* Club */}
                          <td className="py-2.5 px-2.5">
                            {item.isFreeAgent ? (
                              <span
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-semibold ${
                                  dark
                                    ? "bg-emerald-500/18 text-emerald-300"
                                    : "bg-emerald-500/14 text-emerald-700"
                                }`}
                              >
                                <UserCheck className="w-3 h-3" />
                                Tự do
                              </span>
                            ) : (
                              <span
                                className="ink-secondary truncate block max-w-[140px]"
                                title={item.club}
                              >
                                {item.club || "—"}
                              </span>
                            )}
                          </td>

                          {/* CA / PA (Gap) */}
                          <td className="py-2.5 px-2.5 whitespace-nowrap tabular-nums">
                            <div className="flex items-center gap-1.5">
                              <span className="font-semibold ink-secondary">
                                {item.ca}
                              </span>
                              <span className="ink-muted">/</span>
                              <span
                                className={`font-bold ${
                                  effPa >= 165
                                    ? dark
                                      ? "text-emerald-300"
                                      : "text-emerald-700"
                                    : effPa >= 145
                                      ? dark
                                        ? "text-sky-300"
                                        : "text-sky-700"
                                      : "ink-primary"
                                }`}
                              >
                                {item.pa}
                              </span>
                              {item.gap > 0 && (
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                                    item.gap >= 25
                                      ? dark
                                        ? "bg-emerald-500/16 text-emerald-300"
                                        : "bg-emerald-500/14 text-emerald-700"
                                      : "surface-elevated ink-muted"
                                  }`}
                                >
                                  +{item.gap}
                                </span>
                              )}
                            </div>
                          </td>

                          {/* Moneyball Verdict + Peak CA + FM-Arena Meta Score */}
                          <td className="py-2.5 px-2.5 whitespace-nowrap tabular-nums">
                            <div className="space-y-1">
                              <div className="flex items-center gap-1">
                                <span
                                  title={moneyballTooltip}
                                  className={`inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-bold leading-tight ${getVerdictBadgeStyle(
                                    peak.verdict,
                                    dark
                                  )}`}
                                >
                                  {peak.verdictLabel}
                                </span>
                              </div>
                              <div className="flex items-center gap-1">
                                <span
                                  title={moneyballTooltip}
                                  className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold leading-none ${
                                    peak.verdict === "pa_trap"
                                      ? dark
                                        ? "bg-rose-500/15 text-rose-300"
                                        : "bg-rose-500/12 text-rose-700"
                                      : peak.verdict === "buy_now"
                                        ? dark
                                          ? "bg-emerald-500/15 text-emerald-300"
                                          : "bg-emerald-500/12 text-emerald-700"
                                        : "surface-elevated ink-secondary"
                                  }`}
                                >
                                  Đỉnh ~{peak.realisticPeakCa}
                                </span>
                                <span
                                  title={metaTooltip}
                                  className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold leading-none ${getMetaVerdictBadgeClass(
                                    usingCustomMeta && meta.customVerdict
                                      ? meta.customVerdict
                                      : meta.verdict,
                                    dark
                                  )}`}
                                >
                                  Meta {Math.round(displayMetaScore)}
                                </span>
                              </div>
                            </div>
                          </td>

                          {/* Market Value + Wage */}
                          <td className="py-2.5 px-2.5 whitespace-nowrap tabular-nums">
                            <div className="font-semibold ink-primary">
                              {item.valueRange ||
                                (item.estimatedValueMax > 0
                                  ? formatGbpCompact(item.estimatedValueMax)
                                  : item.isFreeAgent
                                    ? "£0"
                                    : "—")}
                            </div>
                            {wageDisplay && (
                              <div className="text-[10px] ink-muted">
                                Lương {wageDisplay}
                              </div>
                            )}
                          </td>

                          {/* Release Clause / Discount */}
                          <td className="py-2.5 px-2.5 whitespace-nowrap tabular-nums">
                            {item.releaseClause > 0 ? (
                              <div className="space-y-0.5">
                                <div className="flex items-center gap-1.5">
                                  <span
                                    className={`font-bold ${
                                      dark ? "text-amber-300" : "text-amber-700"
                                    }`}
                                  >
                                    {formatGbpCompact(item.releaseClause)}
                                  </span>
                                  {item.valueDiscountPct > 0 && (
                                    <span
                                      className={`px-1.5 py-0.5 rounded-md text-[10px] font-extrabold ${
                                        dark
                                          ? "bg-emerald-500/22 text-emerald-300"
                                          : "bg-emerald-500/18 text-emerald-800"
                                      }`}
                                    >
                                      -{item.valueDiscountPct}%
                                    </span>
                                  )}
                                </div>
                                <div className="text-[10px] ink-muted">
                                  {formatClauseTypeVi(item.releaseClauseType)}
                                </div>
                              </div>
                            ) : item.valueDiscountPct > 0 ? (
                              <span
                                className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold ${
                                  dark
                                    ? "bg-teal-500/18 text-teal-300"
                                    : "bg-teal-500/14 text-teal-700"
                                }`}
                              >
                                Hời -{item.valueDiscountPct}%
                              </span>
                            ) : item.isTransferListed ? (
                              <span
                                className={`px-2 py-0.5 rounded-md text-[11px] font-semibold ${
                                  dark
                                    ? "bg-fuchsia-500/18 text-fuchsia-300"
                                    : "bg-fuchsia-500/14 text-fuchsia-700"
                                }`}
                              >
                                Đang rao bán
                              </span>
                            ) : item.isUnhappy ? (
                              <span
                                className={`px-2 py-0.5 rounded-md text-[11px] font-semibold ${
                                  dark
                                    ? "bg-orange-500/18 text-orange-300"
                                    : "bg-orange-500/14 text-orange-700"
                                }`}
                              >
                                Đang bất mãn
                              </span>
                            ) : (
                              <span className="ink-muted">—</span>
                            )}
                          </td>

                          {/* Contract Expiry + Months Left */}
                          <td className="py-2.5 px-2.5 whitespace-nowrap tabular-nums">
                            {item.isFreeAgent ? (
                              <span
                                className={`px-2 py-0.5 rounded-md text-[11px] font-semibold ${
                                  dark
                                    ? "bg-emerald-500/16 text-emerald-300"
                                    : "bg-emerald-500/14 text-emerald-700"
                                }`}
                              >
                                Ký tự do ngay
                              </span>
                            ) : (
                              <div className="space-y-0.5">
                                <div className="text-[11px] ink-secondary">
                                  {item.contractExpiry
                                    ? formatIsoDateDisplay(item.contractExpiry)
                                    : "—"}
                                </div>
                                {item.monthsLeft >= 0 && (
                                  <span
                                    className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                      isBosman
                                        ? dark
                                          ? "bg-rose-500/20 text-rose-300"
                                          : "bg-rose-500/15 text-rose-700"
                                        : isExpiringSoon
                                          ? dark
                                            ? "bg-amber-500/18 text-amber-300"
                                            : "bg-amber-500/15 text-amber-700"
                                          : "surface-elevated ink-muted"
                                    }`}
                                  >
                                    {isBosman
                                      ? `Bosman • ${item.monthsLeft}t`
                                      : `Còn ${item.monthsLeft} tháng`}
                                  </span>
                                )}
                              </div>
                            )}
                          </td>

                          {/* Hidden Attributes: Consistency / Important Matches / Professionalism */}
                          <td className="py-2.5 px-2.5 whitespace-nowrap tabular-nums">
                            <div className="flex items-center gap-1">
                              <span
                                title="Ổn định (Consistency)"
                                className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${getHiddenPillClass(
                                  item.consistency,
                                  dark
                                )}`}
                              >
                                ÔĐ {item.consistency || "—"}
                              </span>
                              <span
                                title="Trận đấu lớn (Important Matches)"
                                className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${getHiddenPillClass(
                                  item.importantMatches,
                                  dark
                                )}`}
                              >
                                TL {item.importantMatches || "—"}
                              </span>
                              <span
                                title="Chuyên nghiệp (Professionalism)"
                                className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${getHiddenPillClass(
                                  item.professionalism,
                                  dark
                                )}`}
                              >
                                CN {item.professionalism || "—"}
                              </span>
                              {item.injuryProneness >= 15 && (
                                <span
                                  title={`Dễ chấn thương: ${item.injuryProneness}/20`}
                                  className={`px-1 py-0.5 rounded text-[10px] font-bold ${
                                    dark
                                      ? "bg-rose-500/20 text-rose-300"
                                      : "bg-rose-500/15 text-rose-700"
                                  }`}
                                >
                                  CT {item.injuryProneness}
                                </span>
                              )}
                            </div>
                          </td>

                          {/* Bargain Score 0-100 Progress Bar */}
                          <td className="py-2.5 px-2.5 whitespace-nowrap tabular-nums">
                            <div className="w-24 space-y-1">
                              <div className="flex items-center justify-between text-[11px]">
                                <span
                                  className={`font-extrabold ${getScoreTextColor(
                                    item.bargainScore,
                                    dark
                                  )}`}
                                >
                                  {item.bargainScore}
                                </span>
                                <span className="text-[10px] ink-muted">/100</span>
                              </div>
                              <div className="h-1.5 w-full rounded-full surface-well overflow-hidden">
                                <div
                                  className={`h-full rounded-full transition-all ${getScoreBarColor(
                                    item.bargainScore
                                  )}`}
                                  style={{
                                    width: `${Math.max(4, Math.min(100, item.bargainScore))}%`,
                                  }}
                                />
                              </div>
                            </div>
                          </td>

                          {/* Actions */}
                          <td className="py-2.5 pl-2.5 pr-4 whitespace-nowrap text-right">
                            <div className="inline-flex items-center gap-1.5">
                              {onComparePlayers && (
                                <button
                                  type="button"
                                  title="Thêm vào So sánh cầu thủ"
                                  onClick={() => onComparePlayers(item.refKey)}
                                  className="btn-ghost p-1.5 rounded-lg cursor-pointer"
                                >
                                  <Scale className="w-3.5 h-3.5" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() =>
                                  onOpenEntity(item.refKey, item.name, "person")
                                }
                                className="btn-tonal px-2.5 py-1.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                              >
                                Mở Trình sửa
                                <ArrowUpRight className="w-3 h-3" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              </>
            )}
          </div>
        </>
      ) : subView === "release_clauses" ? (
        <ReleaseClauseScannerPanel
          dark={dark}
          connected={connected}
          currencySymbol={currencySymbol || "£"}
          wagePeriod={wagePeriod}
          onOpenEntity={(refKey, name, kind) =>
            onOpenEntity(refKey, name, kind === "club" ? "club" : "person")
          }
          onToast={onToast}
          onClausesLoaded={onClausesLoaded}
        />
      ) : subView === "transfer_intel" ? (
        <TransferIntelPanel
          dark={dark}
          connected={connected}
          readOnlyMode={readOnlyMode}
          currencySymbol={currencySymbol || "£"}
          onLoadIntel={handleLoadTransferIntel}
          onRunAction={handleRunTransferIntelAction}
          onSearchPlayers={onGlobalSearchPlayers}
          onOpenEntity={handleOpenTransferIntelEntity}
          onToast={handleTransferIntelToast}
        />
      ) : (
        /* ================= EXTENDED DATABASE TABLES (16 TABLES) ================= */
        <div className="space-y-4">
          {/* Category Filter + Table Selector Grid */}
          <div className="surface-card rounded-2xl p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold ink-primary">
                  Kho Bảng Cơ Sở Dữ Liệu Mở Rộng FM27 (Đủ 29 bảng)
                </h2>
                <p className="text-xs ink-secondary">
                  Tra cứu trực tiếp toàn bộ 29 bảng `FM.UI.DatabaseTableType` của FM27 (Cốt lõi, Mở rộng, Đội bóng riêng &amp; Lịch sử).
                </p>
              </div>
              <div className="surface-well p-1 rounded-xl flex flex-wrap items-center gap-1">
                {(
                  [
                    { id: "all", label: `Tất cả (${EXTENDED_DB_TABLES.length})` },
                    {
                      id: "core",
                      label: `Cốt lõi (${EXTENDED_DB_TABLES.filter((t) => t.category === "core").length})`,
                    },
                    {
                      id: "extended",
                      label: `Mở rộng (${EXTENDED_DB_TABLES.filter((t) => t.category === "extended").length})`,
                    },
                    {
                      id: "history",
                      label: `Lịch sử (${EXTENDED_DB_TABLES.filter((t) => t.category === "history").length})`,
                    },
                  ] as const
                ).map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setDbCategory(cat.id)}
                    className={`h-8 px-3 rounded-lg text-[11px] font-semibold leading-none inline-flex items-center justify-center whitespace-nowrap transition-colors cursor-pointer ${
                      dbCategory === cat.id
                        ? "bg-accent"
                        : "ink-secondary hover:ink-primary"
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              {filteredTables.map((tbl) => {
                const isSelected = selectedTable.tableType === tbl.tableType;
                return (
                  <button
                    key={tbl.tableType}
                    type="button"
                    onClick={() => {
                      setSelectedTable(tbl);
                      setDbResults([]);
                      setDbHasSearched(false);
                      setDbError(null);
                    }}
                    className={`text-left rounded-xl p-3.5 transition-all cursor-pointer space-y-2 ${
                      isSelected
                        ? "bg-accent-soft"
                        : "surface-card-interactive"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                            isSelected
                              ? "bg-accent"
                              : "surface-card ink-primary"
                          }`}
                        >
                          {renderTableIcon(tbl.icon, "w-4 h-4")}
                        </span>
                        <div className="min-w-0">
                          <div className="text-xs font-bold ink-primary truncate">
                            {tbl.label}
                          </div>
                          <div className="text-[10px] font-mono-code ink-muted">
                            {tbl.key} #{tbl.tableType}
                          </div>
                        </div>
                      </div>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-semibold shrink-0 ${
                          tbl.nativeSearch
                            ? dark
                              ? "bg-emerald-500/18 text-emerald-300"
                              : "bg-emerald-500/14 text-emerald-700"
                            : "surface-card ink-muted"
                        }`}
                      >
                        {tbl.nativeSearch ? "Gốc" : "Quét"}
                      </span>
                    </div>
                    <p className="text-[11px] ink-secondary line-clamp-2 leading-relaxed">
                      {tbl.description}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Selected Table Live Search Panel */}
          <div className="surface-card rounded-2xl p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="w-9 h-9 rounded-xl bg-accent-soft text-accent flex items-center justify-center">
                  {renderTableIcon(selectedTable.icon, "w-5 h-5")}
                </span>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-bold ink-primary">
                      {selectedTable.label}
                    </h3>
                    <span className="px-2 py-0.5 rounded-md surface-elevated text-[10px] font-mono-code ink-secondary">
                      DatabaseTableType.{selectedTable.key} ({selectedTable.tableType})
                    </span>
                  </div>
                  <p className="text-xs ink-secondary">
                    {selectedTable.description}
                  </p>
                </div>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-end gap-2.5">
              <div className="h-9 surface-well rounded-xl px-3.5 flex items-center gap-2 flex-1">
                <Search className="w-3.5 h-3.5 ink-muted shrink-0" />
                <input
                  type="text"
                  value={dbQuery}
                  onChange={(e) => setDbQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") handleSearchDb();
                  }}
                  placeholder={`Tìm kiếm trong bảng ${selectedTable.label} (VD: Old Trafford, Ballon d'Or, London...)`}
                  className="w-full h-full bg-transparent text-[12.5px] leading-none ink-primary placeholder:ink-muted outline-none"
                />
                {dbQuery && (
                  <button
                    type="button"
                    onClick={() => setDbQuery("")}
                    className="ink-muted hover:ink-primary inline-flex items-center justify-center shrink-0 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              <button
                type="button"
                disabled={dbSearching || !onSearchExtendedDb || !connected}
                onClick={handleSearchDb}
                className="h-9 btn-primary px-5 rounded-xl text-[12.5px] leading-none inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer disabled:opacity-50 shrink-0"
              >
                {dbSearching ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                    Đang tìm...
                  </>
                ) : (
                  <>
                    <Search className="w-3.5 h-3.5 shrink-0" />
                    Tìm trong bảng
                  </>
                )}
              </button>
            </div>

            {!onSearchExtendedDb && (
              <div
                className={`rounded-xl px-3.5 py-2.5 text-xs flex items-center gap-2 ${
                  dark
                    ? "bg-amber-500/14 text-amber-200"
                    : "bg-amber-500/12 text-amber-800"
                }`}
              >
                <Info className="w-4 h-4 shrink-0" />
                <span>
                  Tính năng tìm kiếm bảng DB mở rộng đang chờ kết nối handler `onSearchExtendedDb` từ ứng dụng chính.
                </span>
              </div>
            )}

            {dbError && (
              <div
                className={`rounded-xl px-3.5 py-2.5 text-xs flex items-center gap-2 ${
                  dark
                    ? "bg-rose-500/14 text-rose-300"
                    : "bg-rose-500/12 text-rose-700"
                }`}
              >
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{dbError}</span>
              </div>
            )}

            {/* Extended DB Results */}
            {dbResults.length > 0 ? (
              <div className="rounded-xl overflow-hidden surface-well">
                <div className="px-3.5 py-2 flex items-center justify-between text-[11px] font-semibold ink-muted">
                  <span>Kết quả bảng {selectedTable.label}</span>
                  <span className="tabular-nums">{dbResults.length} bản ghi</span>
                </div>
                <div className="max-h-[420px] overflow-y-auto">
                  {dbResults.map((rec) => {
                    const entityKind: "person" | "club" | undefined =
                      rec.tableType === 1
                        ? "person"
                        : rec.tableType === 3
                          ? "club"
                          : undefined;
                    return (
                      <div
                        key={`${rec.refKey}_${rec.uid}`}
                        className="row-zebra row-interactive px-3.5 py-2.5 flex items-center justify-between gap-3"
                        onContextMenu={
                          entityKind === "person" && rec.refKey
                            ? (e) =>
                                personMenu.open(e, {
                                  refKey: rec.refKey,
                                  name: rec.name || rec.refKey,
                                  uid: rec.uid,
                                })
                            : undefined
                        }
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="text-xs font-semibold ink-primary truncate">
                              {rec.name || rec.refKey}
                            </span>
                            {inferIsWomenEntity({
                              name: rec.name,
                              kind: dbTableTypeToKind(rec.tableType),
                              isFemale: rec.isFemale,
                            }) && (
                              <span
                                title="Bóng đá nữ (Women's Football)"
                                className={`px-1.5 py-0.5 rounded-full text-[9.5px] font-semibold leading-none shrink-0 whitespace-nowrap ${getWomenBadgeClass(
                                  dark
                                )}`}
                              >
                                {getWomenBadgeLabel(
                                  dbTableTypeToKind(rec.tableType)
                                )}
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] font-mono-code ink-muted flex items-center gap-2">
                            <span>UID: {rec.uid}</span>
                            <span>•</span>
                            <span>{rec.refKey}</span>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {rec.tableType === 24 && (
                            <button
                              type="button"
                              onClick={() =>
                                onOpenEntity(rec.refKey, rec.name, undefined, true)
                              }
                              title="Mở trực tiếp thực thể Đội bóng (TeamReference) thay vì tự chuyển về CLB chủ quản"
                              className="btn-tonal px-2.5 py-1.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                              Mở đội riêng
                              <ArrowUpRight className="w-3 h-3" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              onOpenEntity(rec.refKey, rec.name, entityKind)
                            }
                            className="btn-tonal px-3 py-1.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            Mở bản ghi
                            <ArrowUpRight className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : (
              dbHasSearched &&
              !dbSearching &&
              !dbError && (
                <div className="py-10 text-center space-y-1.5">
                  <p className="text-xs font-semibold ink-primary">
                    Không có bản ghi nào khớp với "{dbQuery}"
                  </p>
                  <p className="text-[11px] ink-muted">
                    Thử nhập từ khóa ngắn hơn (không dấu) hoặc chọn bảng khác hỗ trợ tìm kiếm gốc của game.
                  </p>
                </div>
              )
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default BargainHunterView;
