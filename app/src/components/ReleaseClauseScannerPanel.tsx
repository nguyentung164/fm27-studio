import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  Building2,
  ChevronDown,
  Flame,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
  Tag,
  TrendingDown,
  WifiOff,
  X,
  Zap,
} from "lucide-react";
import { bridgeApi } from "../api";
import type {
  EntityKind,
  RamReleaseClauseHit,
  WagePeriod,
} from "../types";
import { formatIsoDateDisplay } from "../utils/fieldMeta";
import { formatWageForPeriod } from "../utils/personIntel";
import {
  DEFAULT_RELEASE_CLAUSE_FILTER,
  RELEASE_CLAUSE_PRESETS,
  RELEASE_CLAUSE_TYPE_OPTIONS,
  filterAndSortReleaseClauses,
  summarizeReleaseClauses,
  type ReleaseClauseFilterState,
  type ReleaseClauseSortBy,
  type ReleaseClauseVerdict,
  type ScoredReleaseClauseHit,
} from "../utils/releaseClauseScanner";
import { formatMoney } from "../utils/text";
import { usePersonContextMenu } from "./context/PersonContextMenu";

import { AppSelect } from "./ui/AppSelect";
export interface ReleaseClauseScannerPanelProps {
  dark: boolean;
  connected: boolean;
  currencySymbol: string;
  wagePeriod?: WagePeriod;
  onOpenEntity: (refKey: string, name: string, kind?: EntityKind) => void;
  onToast?: (
    title: string,
    detail?: string,
    tone?: "success" | "error" | "info" | "warning"
  ) => void;
  onClausesLoaded?: (items: RamReleaseClauseHit[]) => void;
}

const FEE_CAP_PRESETS: readonly number[] = [
  0,
  5_000_000,
  15_000_000,
  25_000_000,
  45_000_000,
  65_000_000,
  100_000_000,
];

const SORT_OPTIONS: ReadonlyArray<{
  value: ReleaseClauseSortBy;
  label: string;
}> = [
  { value: "bargain", label: "Điểm hời cao nhất" },
  { value: "fee_asc", label: "Phí phá vỡ thấp nhất" },
  { value: "pa_desc", label: "PA cao nhất" },
  { value: "ca_desc", label: "CA cao nhất" },
  { value: "age_asc", label: "Trẻ nhất trước" },
];

function formatLatencyText(ms?: number): string {
  if (typeof ms !== "number" || !Number.isFinite(ms)) return "—";
  if (ms < 1) return "<1ms";
  return `${Math.round(ms)}ms`;
}

function getVerdictPillClass(
  verdict: ReleaseClauseVerdict,
  dark: boolean
): string {
  switch (verdict) {
    case "steal":
      return dark
        ? "bg-emerald-500/20 text-emerald-300"
        : "bg-emerald-500/15 text-emerald-700";
    case "bargain":
      return dark
        ? "bg-sky-500/18 text-sky-300"
        : "bg-sky-500/14 text-sky-700";
    case "fair":
      return dark
        ? "bg-amber-500/16 text-amber-300"
        : "bg-amber-500/14 text-amber-800";
    case "overpriced":
    default:
      return dark
        ? "bg-rose-500/18 text-rose-300"
        : "bg-rose-500/14 text-rose-700";
  }
}

function getHiddenChipClass(
  value: number | undefined,
  dark: boolean,
  inverted = false
): string {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    return "surface-well ink-muted";
  }
  const effective = inverted ? 21 - value : value;
  if (effective >= 15) {
    return dark
      ? "bg-emerald-500/18 text-emerald-300"
      : "bg-emerald-500/14 text-emerald-700";
  }
  if (effective >= 11) {
    return dark ? "bg-sky-500/16 text-sky-300" : "bg-sky-500/13 text-sky-700";
  }
  if (effective >= 7) {
    return dark
      ? "bg-amber-500/15 text-amber-300"
      : "bg-amber-500/14 text-amber-800";
  }
  return dark ? "bg-rose-500/18 text-rose-300" : "bg-rose-500/14 text-rose-700";
}

function isPhase4UpgradeError(message: string): boolean {
  return /404|not\s*found|unknown\s*endpoint|unsupported|phase\s*4|release-clauses/i.test(
    message
  );
}

export const ReleaseClauseScannerPanel: React.FC<
  ReleaseClauseScannerPanelProps
> = ({
  dark,
  connected,
  currencySymbol,
  wagePeriod = "weekly",
  onOpenEntity,
  onToast,
  onClausesLoaded,
}) => {
  const personMenu = usePersonContextMenu();
  const [filter, setFilter] = useState<ReleaseClauseFilterState>({
    ...DEFAULT_RELEASE_CLAUSE_FILTER,
  });
  const [activePresetId, setActivePresetId] = useState<string | null>(null);
  const [rawItems, setRawItems] = useState<RamReleaseClauseHit[]>([]);
  const [loading, setLoading] = useState(false);
  const [hasScannedOnce, setHasScannedOnce] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [meta, setMeta] = useState<{
    elapsedMs?: number;
    scannedPersons?: number;
    matchedTotal?: number;
  }>({});

  const fetchSeqRef = useRef(0);
  const filterRef = useRef(filter);
  filterRef.current = filter;

  const runScan = useCallback(
    async (
      overrideFilter?: Partial<ReleaseClauseFilterState>,
      showToast = false
    ) => {
      if (!connected) return;
      const effective: ReleaseClauseFilterState = {
        ...filterRef.current,
        ...overrideFilter,
      };
      const seq = ++fetchSeqRef.current;
      setLoading(true);
      setScanError(null);

      try {
        const res = await bridgeApi.getRamReleaseClauses({
          ...(effective.maxFee > 0 ? { maxFee: effective.maxFee } : {}),
          ...(effective.minCa > 0 ? { minCa: effective.minCa } : {}),
          ...(effective.minPa > 0 ? { minPa: effective.minPa } : {}),
          ...(effective.maxAge > 0 ? { maxAge: effective.maxAge } : {}),
          ...(effective.clauseType && effective.clauseType !== "all"
            ? { clauseType: effective.clauseType }
            : {}),
          ...(effective.newgenOnly ? { newgenOnly: true } : {}),
          limit: 250,
        });
        if (fetchSeqRef.current !== seq) return;

        if (!res || !res.ok) {
          const errMsg =
            res?.error ||
            "Không thể đọc danh sách điều khoản phá vỡ từ game.";
          setScanError(errMsg);
          setHasScannedOnce(true);
          if (showToast) {
            onToast?.("Quét điều khoản thất bại", errMsg, "error");
          }
          return;
        }

        const items = Array.isArray(res.items) ? res.items : [];
        setRawItems(items);
        setMeta({
          elapsedMs: res.elapsedMs,
          scannedPersons: res.scannedPersons,
          matchedTotal: res.matchedTotal ?? res.count ?? items.length,
        });
        setHasScannedOnce(true);
        setScanError(null);
        onClausesLoaded?.(items);

        if (showToast) {
          onToast?.(
            `Đã quét ${items.length} điều khoản phá vỡ`,
            `${formatLatencyText(res.elapsedMs)}${
              typeof res.scannedPersons === "number" && res.scannedPersons > 0
                ? ` · ${res.scannedPersons.toLocaleString("en-US")} nhân sự`
                : ""
            }`,
            "success"
          );
        }
      } catch (err) {
        if (fetchSeqRef.current !== seq) return;
        const msg =
          err instanceof Error ? err.message : "Lỗi kết nối khi quét điều khoản phá vỡ.";
        setScanError(msg);
        setHasScannedOnce(true);
        if (showToast) {
          onToast?.("Quét điều khoản thất bại", msg, "error");
        }
      } finally {
        if (fetchSeqRef.current === seq) {
          setLoading(false);
        }
      }
    },
    [connected, onClausesLoaded, onToast]
  );

  // Auto-fetch on connect
  useEffect(() => {
    if (!connected) {
      fetchSeqRef.current += 1;
      setLoading(false);
      return;
    }
    void runScan(undefined, false);
  }, [connected, runScan]);

  const displayedItems = useMemo<ScoredReleaseClauseHit[]>(
    () => filterAndSortReleaseClauses(rawItems, filter),
    [rawItems, filter]
  );

  const summary = useMemo(
    () => summarizeReleaseClauses(displayedItems),
    [displayedItems]
  );

  const handleApplyPreset = (presetId: string) => {
    const preset = RELEASE_CLAUSE_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    const nextFilter: ReleaseClauseFilterState = {
      ...DEFAULT_RELEASE_CLAUSE_FILTER,
      query: filter.query,
      ...preset.patch,
    };
    setActivePresetId(presetId);
    setFilter(nextFilter);
    void runScan(nextFilter, false);
  };

  const handleResetFilters = () => {
    const reset = { ...DEFAULT_RELEASE_CLAUSE_FILTER };
    setActivePresetId(null);
    setFilter(reset);
    if (connected) {
      void runScan(reset, false);
    }
  };

  const updateFilter = (patch: Partial<ReleaseClauseFilterState>) => {
    setActivePresetId(null);
    setFilter((prev) => ({ ...prev, ...patch }));
  };

  const hasActiveFilter =
    filter.query.trim() !== "" ||
    filter.maxFee > 0 ||
    filter.minCa > 0 ||
    filter.minPa > 0 ||
    filter.maxAge > 0 ||
    filter.clauseType !== "all" ||
    filter.newgenOnly ||
    filter.onlyBargains;

  // Offline state
  if (!connected) {
    return (
      <div className="surface-card rounded-2xl p-8 text-center space-y-3">
        <div className="w-12 h-12 rounded-2xl surface-elevated mx-auto flex items-center justify-center ink-muted">
          <WifiOff className="w-6 h-6" />
        </div>
        <div className="space-y-1">
          <p className="text-sm font-bold ink-primary">
            Chưa kết nối FM27 Bridge
          </p>
          <p className="text-xs ink-secondary max-w-md mx-auto">
            Hãy mở Football Manager 27 kèm{" "}
            <strong className="ink-primary">FM27StudioBridge.dll</strong> để
            quét toàn bộ điều khoản phá vỡ hợp đồng trực tiếp từ game chỉ trong tích tắc.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3.5">
      {/* Header & RAM Scan Telemetry */}
      <div className="surface-card rounded-2xl p-4 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-accent-soft text-accent shrink-0">
              <Zap className="w-4.5 h-4.5" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-bold ink-primary tracking-tight">
                  Quét Phí Phá Vỡ Hợp Đồng
                </h2>
                {typeof meta.elapsedMs === "number" && (
                  <span
                    className={`px-2 py-0.5 rounded-md text-[11px] font-bold tabular-nums ${
                      dark
                        ? "bg-emerald-500/18 text-emerald-300"
                        : "bg-emerald-500/14 text-emerald-700"
                    }`}
                  >
                    {formatLatencyText(meta.elapsedMs)}
                  </span>
                )}
                {typeof meta.scannedPersons === "number" &&
                  meta.scannedPersons > 0 && (
                    <span className="px-2 py-0.5 rounded-md text-[11px] font-medium tabular-nums surface-elevated ink-secondary">
                      {meta.scannedPersons.toLocaleString("en-US")} nhân sự đã quét
                    </span>
                  )}
              </div>
              <p className="text-[11.5px] ink-secondary truncate">
                Đọc trực tiếp hợp đồng trong game FM27, định giá thị trường theo
                CA/PA/Tuổi và phát hiện kèo phá vỡ giá hời.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {hasActiveFilter && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="btn-tonal h-9 px-3 rounded-xl text-xs inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Đặt lại
              </button>
            )}
            <button
              type="button"
              disabled={loading}
              onClick={() => void runScan(undefined, true)}
              className="btn-primary h-9 px-4 rounded-xl text-xs inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              {loading ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                  Đang quét...
                </>
              ) : (
                <>
                  <RefreshCw className="w-3.5 h-3.5 shrink-0" />
                  Quét nhanh
                </>
              )}
            </button>
          </div>
        </div>

        {/* 4 Compact KPI Tiles */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
          <div className="surface-elevated rounded-xl px-3.5 py-2.5 space-y-0.5">
            <div className="text-[11px] font-medium ink-muted flex items-center gap-1.5">
              <Tag className="w-3.5 h-3.5 text-accent shrink-0" />
              Tổng điều khoản tìm thấy
            </div>
            <div className="text-lg font-extrabold tabular-nums ink-primary">
              {summary.total.toLocaleString("en-US")}
            </div>
            <div className="text-[11px] ink-secondary tabular-nums">
              {meta.matchedTotal && meta.matchedTotal > rawItems.length
                ? `Hiển thị từ ${rawItems.length}/${meta.matchedTotal} kết quả khớp`
                : `Trong ${rawItems.length} kết quả đã nạp`}
            </div>
          </div>

          <div className="surface-elevated rounded-xl px-3.5 py-2.5 space-y-0.5">
            <div className="text-[11px] font-medium ink-muted flex items-center gap-1.5">
              <Flame className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              Món hời cực lớn
            </div>
            <div
              className={`text-lg font-extrabold tabular-nums ${
                dark ? "text-emerald-300" : "text-emerald-700"
              }`}
            >
              {summary.stealCount.toLocaleString("en-US")}
            </div>
            <div className="text-[11px] ink-secondary tabular-nums">
              {summary.bargainCount > 0 ? (
                <>
                  Tiết kiệm TB nhóm hời:{" "}
                  <strong className="ink-primary">
                    {summary.avgBargainDiscountPct > 0
                      ? `-${summary.avgBargainDiscountPct}%`
                      : "0%"}
                  </strong>
                  {summary.bargainCount > summary.stealCount
                    ? ` (${summary.bargainCount} kèo)`
                    : ""}
                </>
              ) : (
                "Chưa có kèo hời trong danh sách lọc"
              )}
            </div>
          </div>

          <div className="surface-elevated rounded-xl px-3.5 py-2.5 space-y-0.5">
            <div className="text-[11px] font-medium ink-muted flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-violet-400 shrink-0" />
              Wonderkid U21
            </div>
            <div
              className={`text-lg font-extrabold tabular-nums ${
                dark ? "text-violet-300" : "text-violet-700"
              }`}
            >
              {summary.wonderkidCount.toLocaleString("en-US")}
            </div>
            <div className="text-[11px] ink-secondary">
              Tuổi ≤ 21 · PA ≥ 145
            </div>
          </div>

          <div className="surface-elevated rounded-xl px-3.5 py-2.5 space-y-0.5">
            <div className="text-[11px] font-medium ink-muted flex items-center gap-1.5">
              <TrendingDown className="w-3.5 h-3.5 text-sky-400 shrink-0" />
              Giá thấp nhất PA ≥ 155
            </div>
            <div className="text-lg font-extrabold tabular-nums ink-primary">
              {summary.cheapestEliteFee !== null
                ? formatMoney(summary.cheapestEliteFee, currencySymbol)
                : "—"}
            </div>
            <div className="text-[11px] ink-secondary">
              Mức phí phá vỡ rẻ nhất nhóm Elite
            </div>
          </div>
        </div>

        {/* 1-Click Quick Presets */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-semibold ink-muted mr-1">
            Bộ lọc nhanh:
          </span>
          {RELEASE_CLAUSE_PRESETS.map((preset) => {
            const active = activePresetId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                title={preset.description}
                onClick={() => handleApplyPreset(preset.id)}
                className={`h-7 px-2.5 rounded-lg text-[11px] font-semibold leading-none inline-flex items-center gap-1.5 whitespace-nowrap transition-all cursor-pointer ${
                  active
                    ? "bg-accent"
                    : "surface-elevated ink-secondary hover:ink-primary"
                }`}
              >
                {preset.label}
              </button>
            );
          })}
          <div className="ml-auto inline-flex items-center gap-0.5 p-0.5 rounded-lg surface-well">
            {(
              [
                { id: "all", label: "Tất cả" },
                { id: "male", label: "Bóng đá Nam" },
                { id: "female", label: "Bóng đá Nữ" },
              ] as const
            ).map((g) => {
              const isAct = (filter.gender ?? "all") === g.id;
              return (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => updateFilter({ gender: g.id })}
                  className={`h-6 px-2 rounded-md text-[10.5px] font-semibold transition-colors cursor-pointer ${
                    isAct
                      ? "bg-accent-soft text-accent"
                      : "ink-muted hover:ink-primary"
                  }`}
                >
                  {g.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Compact Filter Row — uniform h-9 controls */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2 items-end">
          {/* Search */}
          <div className="lg:col-span-3 space-y-1">
            <label className="text-[11px] font-medium ink-muted block">
              Tìm cầu thủ / CLB
            </label>
            <div className="h-9 surface-well rounded-xl px-3 flex items-center gap-2">
              <Search className="w-3.5 h-3.5 ink-muted shrink-0" />
              <input
                type="text"
                value={filter.query}
                onChange={(e) => updateFilter({ query: e.target.value })}
                placeholder="VD: Yamal, Benfica, xuống hạng..."
                className="w-full h-full bg-transparent text-xs ink-primary placeholder:ink-muted outline-none"
              />
              {filter.query && (
                <button
                  type="button"
                  onClick={() => updateFilter({ query: "" })}
                  className="ink-muted hover:ink-primary cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Max Fee */}
          <div className="lg:col-span-2 space-y-1">
            <label className="text-[11px] font-medium ink-muted block">
              Phí phá vỡ tối đa
            </label>
            <div className="relative h-9 surface-well rounded-xl flex items-center">
              <AppSelect
                value={String(filter.maxFee)}
                onChange={(v) => updateFilter({ maxFee: Number(v) || 0 })}
                options={FEE_CAP_PRESETS.map((cap) => ({
                  value: String(cap),
                  label: cap === 0 ? "Mọi mức phí" : `≤ ${formatMoney(cap, currencySymbol)}`,
                }))}
                aria-label="Phí phá vỡ tối đa"
                hideChevron
                className="w-full h-full bg-transparent pl-3 pr-7 text-xs font-semibold ink-primary outline-none"
              />
              <ChevronDown className="w-3.5 h-3.5 ink-muted pointer-events-none absolute right-2.5" />
            </div>
          </div>

          {/* Min PA */}
          <div className="lg:col-span-1 space-y-1">
            <label className="text-[11px] font-medium ink-muted block">
              PA từ
            </label>
            <div className="h-9 surface-well rounded-xl px-2.5 flex items-center">
              <input
                type="number"
                min={0}
                max={200}
                value={filter.minPa || ""}
                onChange={(e) => {
                  const v = parseInt(e.target.value, 10);
                  updateFilter({
                    minPa: Number.isFinite(v)
                      ? Math.max(0, Math.min(200, v))
                      : 0,
                  });
                }}
                placeholder="0"
                className="w-full h-full bg-transparent text-xs font-semibold tabular-nums ink-primary outline-none"
              />
            </div>
          </div>

          {/* Max Age */}
          <div className="lg:col-span-1 space-y-1">
            <label className="text-[11px] font-medium ink-muted block">
              Tuổi ≤
            </label>
            <div className="h-9 surface-well rounded-xl px-2.5 flex items-center">
              <input
                type="number"
                min={0}
                max={45}
                value={filter.maxAge || ""}
                onChange={(e) => {
                  const v = parseInt(e.target.value, 10);
                  updateFilter({
                    maxAge: Number.isFinite(v)
                      ? Math.max(0, Math.min(45, v))
                      : 0,
                  });
                }}
                placeholder="45"
                className="w-full h-full bg-transparent text-xs font-semibold tabular-nums ink-primary outline-none"
              />
            </div>
          </div>

          {/* Clause Type */}
          <div className="lg:col-span-2 space-y-1">
            <label className="text-[11px] font-medium ink-muted block">
              Loại điều khoản
            </label>
            <div className="relative h-9 surface-well rounded-xl flex items-center">
              <AppSelect
                value={filter.clauseType}
                onChange={(v) => updateFilter({ clauseType: v })}
                options={RELEASE_CLAUSE_TYPE_OPTIONS.map((opt) => ({ value: opt.code, label: opt.label }))}
                aria-label="Loại điều khoản"
                hideChevron
                className="w-full h-full bg-transparent pl-3 pr-7 text-xs font-semibold ink-primary outline-none"
              />
              <ChevronDown className="w-3.5 h-3.5 ink-muted pointer-events-none absolute right-2.5" />
            </div>
          </div>

          {/* Sort */}
          <div className="lg:col-span-2 space-y-1">
            <label className="text-[11px] font-medium ink-muted block">
              Sắp xếp theo
            </label>
            <div className="relative h-9 surface-well rounded-xl flex items-center">
              <AppSelect
                value={filter.sortBy}
                onChange={(v) =>
                  updateFilter({
                    sortBy: v as ReleaseClauseSortBy,
                  })
                }
                options={SORT_OPTIONS}
                aria-label="Sắp xếp theo"
                hideChevron
                className="w-full h-full bg-transparent pl-3 pr-7 text-xs font-semibold ink-primary outline-none"
              />
              <ChevronDown className="w-3.5 h-3.5 ink-muted pointer-events-none absolute right-2.5" />
            </div>
          </div>

          {/* Toggles */}
          <div className="lg:col-span-1 flex items-center gap-1.5">
            <button
              type="button"
              title="Chỉ hiển thị cầu thủ Newgen"
              onClick={() => updateFilter({ newgenOnly: !filter.newgenOnly })}
              className={`h-9 flex-1 px-2 rounded-xl text-[11px] font-semibold inline-flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer transition-colors ${
                filter.newgenOnly
                  ? dark
                    ? "bg-violet-500/24 text-violet-200"
                    : "bg-violet-500/18 text-violet-700"
                  : "surface-well ink-secondary hover:ink-primary"
              }`}
            >
              <Sparkles className="w-3 h-3 shrink-0" />
              NG
            </button>
            <button
              type="button"
              title="Chỉ hiển thị kèo món hời (Món hời cực lớn & Giá phá vỡ tốt)"
              onClick={() =>
                updateFilter({ onlyBargains: !filter.onlyBargains })
              }
              className={`h-9 flex-1 px-2 rounded-xl text-[11px] font-semibold inline-flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer transition-colors ${
                filter.onlyBargains
                  ? dark
                    ? "bg-emerald-500/24 text-emerald-200"
                    : "bg-emerald-500/18 text-emerald-700"
                  : "surface-well ink-secondary hover:ink-primary"
              }`}
            >
              <Flame className="w-3 h-3 shrink-0" />
              Hời
            </button>
          </div>
        </div>

        {/* Bridge Error / Phase 4 Upgrade Hint */}
        {scanError && (
          <div
            className={`rounded-xl px-3.5 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2.5 ${
              dark
                ? "bg-amber-500/16 text-amber-200"
                : "bg-amber-500/14 text-amber-900"
            }`}
          >
            <div className="flex items-start gap-2 min-w-0">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <p className="font-semibold">
                  {isPhase4UpgradeError(scanError)
                    ? "FM27StudioBridge.dll hiện chưa hỗ trợ quét điều khoản phá vỡ hợp đồng"
                    : "Không thể hoàn tất quét điều khoản phá vỡ"}
                </p>
                <p className="text-[11px] opacity-90">
                  {isPhase4UpgradeError(scanError)
                    ? "Hãy cập nhật FM27StudioBridge.dll lên bản mới rồi khởi động lại game FM27 để mở khóa quét điều khoản phá vỡ hợp đồng."
                    : scanError}
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={loading}
              onClick={() => void runScan(undefined, true)}
              className={`h-8 px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0 ${
                dark
                  ? "bg-amber-500/24 text-amber-100 hover:bg-amber-500/32"
                  : "bg-amber-500/20 text-amber-900 hover:bg-amber-500/28"
              }`}
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`}
              />
              Thử lại
            </button>
          </div>
        )}
      </div>

      {/* Dense Standard Table */}
      <div className="surface-card rounded-2xl overflow-hidden">
        <div className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 surface-elevated">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold ink-primary">
              Danh sách điều khoản phá vỡ
            </span>
            <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-accent-soft text-accent tabular-nums">
              {displayedItems.length} cầu thủ
            </span>
            {filter.onlyBargains && (
              <span
                className={`px-2 py-0.5 rounded-full text-[10.5px] font-semibold ${
                  dark
                    ? "bg-emerald-500/18 text-emerald-300"
                    : "bg-emerald-500/14 text-emerald-700"
                }`}
              >
                Chỉ món hời
              </span>
            )}
            {filter.newgenOnly && (
              <span
                className={`px-2 py-0.5 rounded-full text-[10.5px] font-semibold ${
                  dark
                    ? "bg-violet-500/20 text-violet-300"
                    : "bg-violet-500/15 text-violet-700"
                }`}
              >
                Chỉ Newgen
              </span>
            )}
          </div>

          <div className="text-[11px] ink-muted flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-accent shrink-0" />
            <span>
              Chú thích chỉ số ẩn: <strong className="ink-secondary">Pro</strong>{" "}
              Chuyên nghiệp · <strong className="ink-secondary">Con</strong> Ổn
              định · <strong className="ink-secondary">InjP</strong> Chấn thương
            </span>
          </div>
        </div>

        {loading && !hasScannedOnce ? (
          <div className="py-12 px-6 text-center space-y-2.5">
            <Loader2 className="w-6 h-6 animate-spin text-accent mx-auto" />
            <p className="text-xs font-semibold ink-primary">
              Đang quét điều khoản phá vỡ trực tiếp từ game FM27...
            </p>
          </div>
        ) : displayedItems.length === 0 ? (
          <div className="py-12 px-6 text-center space-y-3">
            <div className="w-11 h-11 rounded-2xl surface-elevated mx-auto flex items-center justify-center ink-muted">
              <Tag className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-semibold ink-primary">
                Không có cầu thủ nào khớp bộ lọc điều khoản hiện tại
              </p>
              <p className="text-xs ink-secondary max-w-md mx-auto">
                Hãy nới lỏng mức phí tối đa, PA, độ tuổi hoặc nhấn{" "}
                <strong className="ink-primary">Quét nhanh</strong> để
                nạp lại danh sách mới nhất từ save FM27.
              </p>
            </div>
            <div className="flex items-center justify-center gap-2">
              {hasActiveFilter && (
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="btn-tonal h-8 px-3 rounded-xl text-xs cursor-pointer"
                >
                  Đặt lại bộ lọc
                </button>
              )}
              <button
                type="button"
                disabled={loading}
                onClick={() => void runScan(undefined, true)}
                className="btn-primary h-8 px-3.5 rounded-xl text-xs cursor-pointer disabled:opacity-50"
              >
                Quét lại
              </button>
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left min-w-[1140px]">
              <thead>
                <tr className="text-[11px] font-semibold uppercase tracking-wider ink-muted surface-well">
                  <th className="py-2 pl-4 pr-2.5">Cầu thủ</th>
                  <th className="py-2 px-2 text-center">Tuổi</th>
                  <th className="py-2 px-2.5">CLB</th>
                  <th className="py-2 px-2.5">CA / PA</th>
                  <th className="py-2 px-2.5">Loại điều khoản</th>
                  <th className="py-2 px-2.5 text-right">Phí phá vỡ</th>
                  <th className="py-2 px-2.5">Giá trị ước tính &amp; Mức hời</th>
                  <th className="py-2 px-2.5">Chỉ số ẩn</th>
                  <th className="py-2 px-2.5">Hết hạn HĐ</th>
                  <th className="py-2 pl-2 pr-4 text-right">Hành động</th>
                </tr>
              </thead>
              <tbody>
                {displayedItems.map((item) => {
                  const headroom =
                    typeof item.headroom === "number" &&
                    Number.isFinite(item.headroom)
                      ? Math.max(0, item.headroom)
                      : Math.max(0, item.pa - item.ca);
                  const discountDisplay =
                    item.discountPct > 0
                      ? `-${item.discountPct}%`
                      : item.discountPct < 0
                      ? `+${Math.abs(item.discountPct)}%`
                      : "0%";
                  const expiryText = item.expiryDateIso
                    ? formatIsoDateDisplay(item.expiryDateIso)
                    : "—";
                  const wageText =
                    item.weeklyWage > 0
                      ? formatWageForPeriod(
                          item.weeklyWage,
                          currencySymbol,
                          wagePeriod
                        )
                      : "";

                  return (
                    <tr
                      key={`${item.refKey}_${item.clauseTypeId}_${item.releaseFee}`}
                      className="row-zebra row-interactive text-xs"
                      onContextMenu={(e) =>
                        personMenu.open(e, {
                          refKey: item.refKey,
                          name: item.name,
                          uid: item.uid,
                          clubName: item.clubName,
                        })
                      }
                    >
                      {/* Cầu thủ */}
                      <td className="py-2 pl-4 pr-2.5">
                        <div className="flex flex-col min-w-[165px]">
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                onOpenEntity(item.refKey, item.name, "person")
                              }
                              className="font-semibold ink-primary hover:text-accent transition-colors text-left truncate max-w-[185px] cursor-pointer"
                            >
                              {item.name}
                            </button>
                            {item.isNewgen && (
                              <span
                                className={`inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded text-[9.5px] font-bold shrink-0 ${
                                  dark
                                    ? "bg-violet-500/20 text-violet-300"
                                    : "bg-violet-500/15 text-violet-700"
                                }`}
                              >
                                <Sparkles className="w-2.5 h-2.5" />
                                NG
                              </span>
                            )}
                            {item.isFemale && (
                              <span
                                className={`inline-flex items-center px-1.5 py-0.2 rounded text-[9.5px] font-bold shrink-0 ${
                                  dark
                                    ? "bg-pink-500/20 text-pink-300"
                                    : "bg-pink-500/15 text-pink-700"
                                }`}
                              >
                                Nữ
                              </span>
                            )}
                          </div>
                          {wageText && (
                            <span className="text-[10.5px] ink-muted tabular-nums">
                              {wageText}
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Tuổi */}
                      <td className="py-2 px-2 text-center font-semibold tabular-nums ink-primary">
                        {item.age > 0 ? item.age : "—"}
                      </td>

                      {/* CLB */}
                      <td className="py-2 px-2.5">
                        {item.clubRefKey && item.clubName ? (
                          <button
                            type="button"
                            onClick={() =>
                              onOpenEntity(
                                item.clubRefKey,
                                item.clubName,
                                "club"
                              )
                            }
                            className="inline-flex items-center gap-1 ink-secondary hover:text-accent transition-colors truncate max-w-[155px] cursor-pointer"
                          >
                            <Building2 className="w-3 h-3 shrink-0 opacity-70" />
                            <span className="truncate">{item.clubName}</span>
                          </button>
                        ) : (
                          <span className="ink-muted">
                            {item.clubName || "—"}
                          </span>
                        )}
                      </td>

                      {/* CA / PA (+headroom) */}
                      <td className="py-2 px-2.5 whitespace-nowrap">
                        <div className="inline-flex items-center gap-1 tabular-nums">
                          <span className="font-semibold ink-secondary">
                            {item.ca}
                          </span>
                          <span className="ink-muted">/</span>
                          <span className="font-bold ink-primary">
                            {item.pa}
                          </span>
                          {headroom > 0 && (
                            <span
                              className={`px-1.5 py-0.2 rounded text-[10px] font-bold ${
                                headroom >= 25
                                  ? dark
                                    ? "bg-emerald-500/18 text-emerald-300"
                                    : "bg-emerald-500/14 text-emerald-700"
                                  : "surface-well ink-secondary"
                              }`}
                            >
                              +{headroom}
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Loại điều khoản */}
                      <td className="py-2 px-2.5">
                        <span
                          title={item.clauseCode}
                          className="inline-flex px-2 py-0.5 rounded-md text-[11px] font-medium surface-elevated ink-secondary max-w-[205px] truncate"
                        >
                          {item.clauseLabelVi}
                        </span>
                      </td>

                      {/* Phí phá vỡ */}
                      <td className="py-2 px-2.5 text-right whitespace-nowrap">
                        <span className="font-bold text-[12.5px] tabular-nums ink-primary">
                          {formatMoney(item.releaseFee, currencySymbol)}
                        </span>
                      </td>

                      {/* Giá trị ước tính & Mức hời */}
                      <td className="py-2 px-2.5 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[11.5px] font-medium tabular-nums ink-secondary">
                            {formatMoney(
                              item.estimatedFairValue,
                              currencySymbol
                            )}
                          </span>
                          <span
                            className={`px-1.5 py-0.5 rounded-md text-[10.5px] font-bold tabular-nums ${getVerdictPillClass(
                              item.verdict,
                              dark
                            )}`}
                          >
                            {discountDisplay}
                          </span>
                          <span
                            title={`Điểm hời: ${item.bargainScore}/100`}
                            className={`px-1.5 py-0.5 rounded-md text-[10.5px] font-semibold ${getVerdictPillClass(
                              item.verdict,
                              dark
                            )}`}
                          >
                            {item.verdictLabel}
                          </span>
                        </div>
                      </td>

                      {/* Chỉ số ẩn (Pro / Con / InjP) */}
                      <td className="py-2 px-2.5 whitespace-nowrap">
                        <div className="inline-flex items-center gap-1 tabular-nums text-[10.5px] font-semibold">
                          <span
                            title="Chuyên nghiệp (Professionalism)"
                            className={`px-1.5 py-0.5 rounded ${getHiddenChipClass(
                              item.professionalism,
                              dark
                            )}`}
                          >
                            Pro{" "}
                            {item.professionalism && item.professionalism > 0
                              ? item.professionalism
                              : "—"}
                          </span>
                          <span
                            title="Ổn định (Consistency)"
                            className={`px-1.5 py-0.5 rounded ${getHiddenChipClass(
                              item.consistency,
                              dark
                            )}`}
                          >
                            Con{" "}
                            {item.consistency && item.consistency > 0
                              ? item.consistency
                              : "—"}
                          </span>
                          <span
                            title="Dễ chấn thương (Injury Proneness — càng thấp càng tốt)"
                            className={`px-1.5 py-0.5 rounded ${getHiddenChipClass(
                              item.injuryProneness,
                              dark,
                              true
                            )}`}
                          >
                            InjP{" "}
                            {item.injuryProneness && item.injuryProneness > 0
                              ? item.injuryProneness
                              : "—"}
                          </span>
                        </div>
                      </td>

                      {/* Hết hạn HĐ */}
                      <td className="py-2 px-2.5 whitespace-nowrap text-[11.5px] tabular-nums ink-secondary">
                        {expiryText}
                      </td>

                      {/* Hành động */}
                      <td className="py-2 pl-2 pr-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() =>
                            onOpenEntity(item.refKey, item.name, "person")
                          }
                          className="btn-tonal h-7 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 hover:text-accent cursor-pointer"
                        >
                          Mở hồ sơ
                          <ArrowUpRight className="w-3 h-3" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
