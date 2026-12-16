import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Languages,
  Loader2,
  RotateCcw,
  Search,
  Users,
  WifiOff,
  X,
} from "lucide-react";
import { bridgeApi } from "../api";
import type {
  BulkAddLanguageRequest,
  BulkAddLanguageResponse,
  RamLanguageEntry,
} from "../types";
import { formatProficiencyLabel } from "../utils/languageHelpers";
import { normalizeSearch } from "../utils/text";

export interface BulkLanguageTarget {
  refKey: string;
  name: string;
}

export interface BulkLanguageModalProps {
  open: boolean;
  dark: boolean;
  connected: boolean;
  selectedTargets: Array<{ refKey: string; name: string }>;
  allTargets: Array<{ refKey: string; name: string }>;
  defaultScope: "selected" | "all";
  languagesCatalog: RamLanguageEntry[];
  onClose: () => void;
  onCompleted?: (res: BulkAddLanguageResponse) => void;
}

interface LanguagePickerOption {
  key: string;
  name: string;
  refKey?: string;
  dbIndex?: number;
  uid?: number;
  source: "ram" | "db";
}

const PROFICIENCY_PRESETS: ReadonlyArray<{ value: number; label: string }> = [
  { value: 10, label: "10 Lưu loát" },
  { value: 7, label: "7 Khá" },
  { value: 4, label: "4 Cơ bản" },
];

function getProficiencyToneClass(proficiency: number, dark: boolean): string {
  if (proficiency >= 10) {
    return dark
      ? "bg-emerald-400/18 text-emerald-300"
      : "bg-emerald-500/15 text-emerald-700";
  }
  if (proficiency >= 7) {
    return dark
      ? "bg-sky-400/18 text-sky-300"
      : "bg-sky-500/15 text-sky-700";
  }
  if (proficiency >= 4) {
    return dark
      ? "bg-amber-400/18 text-amber-300"
      : "bg-amber-500/16 text-amber-800";
  }
  return "surface-elevated ink-secondary";
}

function formatElapsed(ms?: number): string | null {
  if (typeof ms !== "number" || !Number.isFinite(ms) || ms <= 0) return null;
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

export const BulkLanguageModal: React.FC<BulkLanguageModalProps> = ({
  open,
  dark,
  connected,
  selectedTargets,
  allTargets,
  defaultScope,
  languagesCatalog,
  onClose,
  onCompleted,
}) => {
  const [scope, setScope] = useState<"selected" | "all">(defaultScope);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedLanguage, setSelectedLanguage] =
    useState<LanguagePickerOption | null>(null);
  const [proficiency, setProficiency] = useState<number>(10);

  const [fetchedCatalog, setFetchedCatalog] = useState<RamLanguageEntry[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogChecked, setCatalogChecked] = useState(false);

  const [dbResults, setDbResults] = useState<LanguagePickerOption[]>([]);
  const [dbSearching, setDbSearching] = useState(false);
  const [dbSearchError, setDbSearchError] = useState<string | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [result, setResult] = useState<BulkAddLanguageResponse | null>(null);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const dbSearchSeqRef = useRef(0);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const effectiveCatalog = useMemo(
    () => (languagesCatalog.length > 0 ? languagesCatalog : fetchedCatalog),
    [languagesCatalog, fetchedCatalog]
  );

  // Initialize modal state strictly when opening (avoid resetting during live background refreshes)
  useEffect(() => {
    if (!open) return;

    const initialScope: "selected" | "all" =
      defaultScope === "selected" && selectedTargets.length > 0
        ? "selected"
        : allTargets.length > 0
        ? "all"
        : selectedTargets.length > 0
        ? "selected"
        : "all";

    setScope(initialScope);
    setSearchQuery("");
    setSelectedLanguage(null);
    setProficiency(10);
    setSubmitting(false);
    setSubmitError(null);
    setResult(null);
    setDbResults([]);
    setDbSearchError(null);

    const timer = window.setTimeout(() => {
      searchInputRef.current?.focus();
    }, 40);

    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Keep scope valid if selectedTargets becomes empty while modal is open before submission
  useEffect(() => {
    if (!open || submitting || result) return;
    if (scope === "selected" && selectedTargets.length === 0 && allTargets.length > 0) {
      setScope("all");
    }
  }, [open, submitting, result, scope, selectedTargets.length, allTargets.length]);

  // Fallback fetch of RAM languages catalog if parent didn't pass one
  useEffect(() => {
    if (!open) {
      setCatalogLoading(false);
      return;
    }
    if (languagesCatalog.length > 0 || fetchedCatalog.length > 0) {
      setCatalogChecked(true);
      setCatalogLoading(false);
      return;
    }
    if (!connected) {
      setCatalogChecked(true);
      setCatalogLoading(false);
      return;
    }

    let cancelled = false;
    setCatalogLoading(true);
    setCatalogChecked(false);

    bridgeApi
      .getRamLanguages()
      .then((res) => {
        if (cancelled) return;
        if (res.ok && Array.isArray(res.languages) && res.languages.length > 0) {
          setFetchedCatalog(res.languages);
        }
      })
      .catch(() => {
        // Silently degrade to DB search fallback
      })
      .finally(() => {
        if (!cancelled) {
          setCatalogLoading(false);
          setCatalogChecked(true);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [open, connected, languagesCatalog.length, fetchedCatalog.length]);

  // Fallback DB search (tableType=8: Language) when RAM catalog is unavailable/empty
  const useDbFallback =
    open && catalogChecked && !catalogLoading && effectiveCatalog.length === 0;

  useEffect(() => {
    if (!useDbFallback) {
      setDbSearching(false);
      setDbSearchError(null);
      return;
    }
    if (!connected) {
      setDbResults([]);
      setDbSearching(false);
      return;
    }

    let cancelled = false;
    const seq = ++dbSearchSeqRef.current;
    const q = searchQuery.trim();
    const delayMs = q.length === 0 ? 0 : 220;

    setDbSearching(true);
    setDbSearchError(null);

    const timer = window.setTimeout(() => {
      bridgeApi
        .searchDbRecords(8, q, 30)
        .then((res) => {
          if (cancelled || dbSearchSeqRef.current !== seq) return;
          if (!res.ok && res.error) {
            setDbSearchError(res.error);
            setDbResults([]);
            return;
          }
          const mapped: LanguagePickerOption[] = (res.results ?? [])
            .filter((r) => r && (r.name || r.refKey))
            .map((r) => ({
              key: r.refKey || `db:${r.dbIndex ?? r.uid}`,
              name: (r.name || r.refKey).trim(),
              refKey: r.refKey || undefined,
              dbIndex:
                typeof r.dbIndex === "number" && Number.isFinite(r.dbIndex)
                  ? r.dbIndex
                  : undefined,
              uid: r.uid,
              source: "db",
            }));
          setDbResults(mapped);
        })
        .catch((err) => {
          if (cancelled || dbSearchSeqRef.current !== seq) return;
          setDbSearchError(
            err instanceof Error && err.message
              ? err.message
              : "Không thể tìm ngôn ngữ từ CSDL FM27."
          );
          setDbResults([]);
        })
        .finally(() => {
          if (!cancelled && dbSearchSeqRef.current === seq) {
            setDbSearching(false);
          }
        });
    }, delayMs);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [useDbFallback, connected, searchQuery]);

  // Escape closes modal safely unless submitting
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === "Escape" && !submitting) {
        e.preventDefault();
        e.stopPropagation();
        onCloseRef.current();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [open, submitting]);

  const activeTargets = useMemo(
    () => (scope === "selected" ? selectedTargets : allTargets),
    [scope, selectedTargets, allTargets]
  );

  const targetNameByRefKey = useMemo(() => {
    const map = new Map<string, string>();
    for (const t of allTargets) {
      if (t.refKey) map.set(t.refKey, t.name);
    }
    for (const t of selectedTargets) {
      if (t.refKey && !map.has(t.refKey)) map.set(t.refKey, t.name);
    }
    return map;
  }, [allTargets, selectedTargets]);

  const ramPickerOptions = useMemo<LanguagePickerOption[]>(() => {
    if (effectiveCatalog.length === 0) return [];

    const normQ = normalizeSearch(searchQuery);
    const trimmedLower = searchQuery.trim().toLowerCase();

    const matched: Array<{ opt: LanguagePickerOption; rank: number }> = [];
    for (const entry of effectiveCatalog) {
      const name = (entry.name ?? "").trim();
      if (!name) continue;
      const opt: LanguagePickerOption = {
        key: entry.refKey || `ram:${entry.dbIndex}`,
        name,
        refKey: entry.refKey || undefined,
        dbIndex: entry.dbIndex,
        uid: entry.uid,
        source: "ram",
      };

      if (!normQ) {
        matched.push({ opt, rank: 2 });
        continue;
      }

      const normName = normalizeSearch(name);
      const exactRef =
        Boolean(entry.refKey) && entry.refKey.trim().toLowerCase() === trimmedLower;
      const exactIdx =
        typeof entry.dbIndex === "number" &&
        Number.isFinite(entry.dbIndex) &&
        String(entry.dbIndex) === searchQuery.trim();

      if (exactRef || exactIdx || normName === normQ) {
        matched.push({ opt, rank: 0 });
      } else if (normName.startsWith(normQ)) {
        matched.push({ opt, rank: 1 });
      } else if (normName.includes(normQ)) {
        matched.push({ opt, rank: 2 });
      }
    }

    matched.sort(
      (a, b) =>
        a.rank - b.rank ||
        a.opt.name.localeCompare(b.opt.name, "vi", { sensitivity: "base" })
    );

    return matched.map((m) => m.opt);
  }, [effectiveCatalog, searchQuery]);

  const visibleOptions = useDbFallback ? dbResults : ramPickerOptions;

  const failedItems = useMemo(() => {
    if (!result || !Array.isArray(result.results)) return [];
    return result.results.filter(
      (item) => item.status === "failed" || Boolean(item.error)
    );
  }, [result]);

  const handleSubmit = async () => {
    if (
      submitting ||
      !connected ||
      !selectedLanguage ||
      activeTargets.length === 0
    ) {
      return;
    }

    const refKeys = Array.from(
      new Set(activeTargets.map((t) => t.refKey).filter(Boolean))
    );
    if (refKeys.length === 0) return;

    setSubmitting(true);
    setSubmitError(null);

    try {
      const req: BulkAddLanguageRequest = {
        refKeys,
        proficiency,
        ...(selectedLanguage.refKey
          ? { languageRefKey: selectedLanguage.refKey }
          : {}),
        ...(typeof selectedLanguage.dbIndex === "number" &&
        Number.isFinite(selectedLanguage.dbIndex) &&
        selectedLanguage.dbIndex >= 0
          ? { languageDbIndex: selectedLanguage.dbIndex }
          : {}),
      };

      const res = await bridgeApi.bulkAddLanguage(req);
      setResult(res);
      onCompleted?.(res);
    } catch (err) {
      setSubmitError(
        err instanceof Error && err.message
          ? err.message
          : "Không thể thực hiện thêm ngôn ngữ qua FM27 Bridge."
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (!open || typeof document === "undefined") return null;

  const accent =
    document.querySelector("[data-accent]")?.getAttribute("data-accent") ??
    "emerald";
  const elapsedLabel = formatElapsed(result?.elapsedMs);
  const canSubmit =
    connected &&
    !submitting &&
    Boolean(selectedLanguage) &&
    activeTargets.length > 0;

  return createPortal(
    <div
      data-accent={accent}
      className={`${
        dark ? "dark" : ""
      } fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4`}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !submitting) {
          onClose();
        }
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Học ngôn ngữ hàng loạt"
    >
      <div className="surface-modal rounded-2xl w-full max-w-[540px] max-h-[88vh] flex flex-col overflow-hidden animate-enter min-w-0">
        {/* Header */}
        <div className="px-4 py-3.5 flex items-start justify-between gap-3 shrink-0">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-accent-soft text-accent flex items-center justify-center shrink-0">
              <Languages className="w-4.5 h-4.5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-[15px] font-bold ink-primary tracking-tight leading-snug">
                Học ngôn ngữ hàng loạt
              </h2>
              <p className="text-[11.5px] ink-muted leading-snug mt-0.5">
                Bổ sung ngôn ngữ và trình độ giao tiếp cho cầu thủ đã chọn hoặc toàn đội.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label="Đóng cửa sổ"
            className="btn-ghost w-8 h-8 rounded-full flex items-center justify-center cursor-pointer shrink-0 disabled:opacity-45 disabled:cursor-not-allowed"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto px-4 pb-4 space-y-3.5">
          {!connected && (
            <div
              className={`rounded-xl px-3 py-2.5 flex items-center gap-2 text-[12px] font-medium ${
                dark
                  ? "bg-rose-500/14 text-rose-300"
                  : "bg-rose-500/12 text-rose-700"
              }`}
            >
              <WifiOff className="w-4 h-4 shrink-0" />
              <span>Chưa kết nối FM27 Bridge — không thể thêm ngôn ngữ lúc này.</span>
            </div>
          )}

          {result ? (
            /* Result Summary View */
            <div className="space-y-3 animate-enter">
              <div
                className={`rounded-xl p-3 flex items-start gap-2.5 ${
                  result.failed === 0 && (result.added > 0 || result.skipped > 0)
                    ? dark
                      ? "bg-emerald-500/14 text-emerald-200"
                      : "bg-emerald-500/12 text-emerald-800"
                    : result.added > 0 || result.skipped > 0
                    ? dark
                      ? "bg-amber-500/14 text-amber-200"
                      : "bg-amber-500/12 text-amber-800"
                    : dark
                    ? "bg-rose-500/14 text-rose-200"
                    : "bg-rose-500/12 text-rose-800"
                }`}
              >
                {result.failed === 0 && result.ok ? (
                  <CheckCircle2 className="w-4.5 h-4.5 shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle className="w-4.5 h-4.5 shrink-0 mt-0.5" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="text-[13px] font-bold leading-snug">
                    {result.failed === 0 && result.ok
                      ? `Hoàn tất cập nhật ngôn ngữ "${selectedLanguage?.name ?? ""}"`
                      : result.added > 0
                      ? `Hoàn tất một phần cho "${selectedLanguage?.name ?? ""}"`
                      : "Không thể áp dụng ngôn ngữ"}
                  </div>
                  <div className="text-[11.5px] opacity-85 mt-0.5 leading-snug">
                    Trình độ {proficiency}/10 ({formatProficiencyLabel(proficiency)}) · Tổng{" "}
                    {result.total} người
                    {elapsedLabel ? ` · ${elapsedLabel}` : ""}
                  </div>
                  {result.error && (
                    <div className="text-[11.5px] font-semibold mt-1.5 leading-snug">
                      {result.error}
                    </div>
                  )}
                </div>
              </div>

              {/* 3-Metric Breakdown */}
              <div className="grid grid-cols-3 gap-2">
                <div className="surface-card rounded-xl px-3 py-2.5 text-center">
                  <div className="text-[10.5px] font-semibold ink-muted uppercase tracking-wider">
                    Đã thêm
                  </div>
                  <div
                    className={`text-xl font-extrabold tabular-nums mt-0.5 ${
                      result.added > 0
                        ? dark
                          ? "text-emerald-400"
                          : "text-emerald-600"
                        : "ink-secondary"
                    }`}
                  >
                    {result.added}
                  </div>
                </div>

                <div className="surface-card rounded-xl px-3 py-2.5 text-center">
                  <div className="text-[10.5px] font-semibold ink-muted uppercase tracking-wider">
                    Đã biết sẵn (bỏ qua)
                  </div>
                  <div
                    className={`text-xl font-extrabold tabular-nums mt-0.5 ${
                      result.skipped > 0
                        ? dark
                          ? "text-sky-400"
                          : "text-sky-600"
                        : "ink-secondary"
                    }`}
                  >
                    {result.skipped}
                  </div>
                </div>

                <div className="surface-card rounded-xl px-3 py-2.5 text-center">
                  <div className="text-[10.5px] font-semibold ink-muted uppercase tracking-wider">
                    Lỗi
                  </div>
                  <div
                    className={`text-xl font-extrabold tabular-nums mt-0.5 ${
                      result.failed > 0
                        ? dark
                          ? "text-rose-400"
                          : "text-rose-600"
                        : "ink-secondary"
                    }`}
                  >
                    {result.failed}
                  </div>
                </div>
              </div>

              {/* Per-person Error List */}
              {failedItems.length > 0 && (
                <div className="surface-card rounded-xl p-3 space-y-2">
                  <div className="text-[11px] font-bold uppercase tracking-wider ink-secondary">
                    Chi tiết lỗi ({failedItems.length})
                  </div>
                  <div className="max-h-40 overflow-y-auto space-y-1 pr-0.5">
                    {failedItems.map((item, idx) => {
                      const personName =
                        item.name?.trim() ||
                        targetNameByRefKey.get(item.refKey) ||
                        item.refKey;
                      const detail =
                        item.error?.trim() ||
                        item.reason?.trim() ||
                        "Không thể thêm ngôn ngữ";
                      return (
                        <div
                          key={`${item.refKey}-${idx}`}
                          className={`rounded-lg px-2.5 py-1.5 flex items-start justify-between gap-2 text-[11.5px] ${
                            dark ? "bg-rose-500/10" : "bg-rose-500/8"
                          }`}
                        >
                          <span className="font-semibold ink-primary truncate">
                            {personName}
                          </span>
                          <span
                            className={`text-right shrink-0 max-w-[60%] leading-snug ${
                              dark ? "text-rose-300" : "text-rose-700"
                            }`}
                          >
                            {detail}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          ) : (
            /* Configuration Form */
            <>
              {/* Scope Toggle Pills */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider ink-secondary">
                    Phạm vi áp dụng
                  </span>
                  <span className="text-[11px] ink-muted tabular-nums">
                    {activeTargets.length} cầu thủ
                  </span>
                </div>

                <div
                  role="tablist"
                  aria-label="Phạm vi áp dụng ngôn ngữ"
                  className="surface-well p-1 rounded-xl grid grid-cols-2 gap-1"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={scope === "selected"}
                    disabled={selectedTargets.length === 0 || submitting}
                    onClick={() => setScope("selected")}
                    className={`h-8 px-3 rounded-lg text-[12px] font-semibold transition cursor-pointer inline-flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed ${
                      scope === "selected"
                        ? dark
                          ? "surface-elevated text-accent shadow-sm"
                          : "surface-card text-accent shadow-sm"
                        : "ink-secondary hover:ink-primary"
                    }`}
                  >
                    <span>Đang chọn ({selectedTargets.length})</span>
                  </button>

                  <button
                    type="button"
                    role="tab"
                    aria-selected={scope === "all"}
                    disabled={submitting}
                    onClick={() => setScope("all")}
                    className={`h-8 px-3 rounded-lg text-[12px] font-semibold transition cursor-pointer inline-flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed ${
                      scope === "all"
                        ? dark
                          ? "surface-elevated text-accent shadow-sm"
                          : "surface-card text-accent shadow-sm"
                        : "ink-secondary hover:ink-primary"
                    }`}
                  >
                    <Users className="w-3.5 h-3.5 shrink-0 opacity-85" />
                    <span>Toàn đội ({allTargets.length})</span>
                  </button>
                </div>

                {activeTargets.length > 0 && (
                  <div className="text-[11px] ink-muted truncate px-0.5">
                    {activeTargets
                      .slice(0, 4)
                      .map((t) => t.name)
                      .join(", ")}
                    {activeTargets.length > 4
                      ? ` và +${activeTargets.length - 4} cầu thủ khác`
                      : ""}
                  </div>
                )}
              </div>

              {/* Language Search & Scrollable Pick List */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider ink-secondary">
                    Ngôn ngữ cần thêm
                  </span>
                  <span className="text-[10.5px] font-medium ink-muted tabular-nums">
                    {effectiveCatalog.length > 0
                      ? `Từ game · ${effectiveCatalog.length} ngôn ngữ`
                      : useDbFallback
                      ? "CSDL FM27"
                      : catalogLoading
                      ? "Đang tải danh mục..."
                      : ""}
                  </span>
                </div>

                {/* Search Input */}
                <div className="surface-well h-9 px-3 rounded-xl flex items-center gap-2">
                  <Search className="w-3.5 h-3.5 ink-muted shrink-0" />
                  <input
                    ref={searchInputRef}
                    type="text"
                    disabled={submitting}
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Tìm ngôn ngữ (VD: Tiếng Anh, English, Spanish...)"
                    className="flex-1 min-w-0 bg-transparent outline-none text-[12.5px] ink-primary placeholder:opacity-55 disabled:opacity-60"
                  />
                  {searchQuery.length > 0 && (
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => setSearchQuery("")}
                      aria-label="Xóa từ khóa tìm ngôn ngữ"
                      className="w-5 h-5 rounded-full flex items-center justify-center btn-ghost cursor-pointer shrink-0"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>

                {/* Selected Language Banner */}
                {selectedLanguage && (
                  <div className="bg-accent-soft rounded-xl px-3 py-1.5 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0 text-[12px]">
                      <Check className="w-3.5 h-3.5 text-accent shrink-0" />
                      <span className="ink-secondary shrink-0">Đã chọn:</span>
                      <span className="font-bold text-accent truncate">
                        {selectedLanguage.name}
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => setSelectedLanguage(null)}
                      aria-label="Bỏ chọn ngôn ngữ"
                      className="btn-ghost w-5 h-5 rounded-full flex items-center justify-center cursor-pointer shrink-0"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                )}

                {/* Scrollable Language Pick List */}
                <div className="surface-well rounded-xl p-1.5 max-h-52 overflow-y-auto space-y-0.5">
                  {catalogLoading || dbSearching ? (
                    <div className="py-8 flex items-center justify-center gap-2 text-[12px] ink-muted">
                      <Loader2 className="w-4 h-4 text-accent animate-spin" />
                      <span>
                        {catalogLoading
                          ? "Đang đọc danh mục ngôn ngữ từ game..."
                          : "Đang tìm ngôn ngữ trong CSDL FM27..."}
                      </span>
                    </div>
                  ) : dbSearchError ? (
                    <div className="py-6 px-3 text-center text-[12px] ink-muted">
                      {dbSearchError}
                    </div>
                  ) : visibleOptions.length === 0 ? (
                    <div className="py-6 px-3 text-center text-[12px] ink-muted">
                      {searchQuery.trim()
                        ? `Không tìm thấy ngôn ngữ nào khớp với "${searchQuery.trim()}".`
                        : connected
                        ? "Nhập tên ngôn ngữ để tìm kiếm trong FM27."
                        : "Kết nối FM27 để tải danh sách ngôn ngữ."}
                    </div>
                  ) : (
                    visibleOptions.map((opt) => {
                      const isPicked = selectedLanguage?.key === opt.key;
                      return (
                        <button
                          key={opt.key}
                          type="button"
                          disabled={submitting}
                          onClick={() => setSelectedLanguage(opt)}
                          className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-left transition cursor-pointer disabled:opacity-50 ${
                            isPicked
                              ? "bg-accent-soft text-accent font-semibold"
                              : "row-interactive ink-primary font-medium"
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className={`w-4 h-4 rounded-[5px] flex items-center justify-center shrink-0 ${
                                isPicked
                                  ? "bg-accent"
                                  : dark
                                  ? "bg-white/[0.06]"
                                  : "bg-black/[0.06]"
                              }`}
                            >
                              {isPicked && (
                                <Check className="w-2.5 h-2.5 stroke-[3]" />
                              )}
                            </span>
                            <span className="text-[12.5px] truncate">
                              {opt.name}
                            </span>
                          </div>
                          <span className="text-[10.5px] font-mono-code ink-muted tabular-nums shrink-0">
                            {typeof opt.dbIndex === "number"
                              ? `#${opt.dbIndex}`
                              : opt.refKey ?? ""}
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Proficiency Selector (1..10 + Quick Presets) */}
              <div className="surface-card rounded-xl p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider ink-secondary">
                    Trình độ (1 – 10)
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[11px] font-bold tabular-nums ${getProficiencyToneClass(
                      proficiency,
                      dark
                    )}`}
                  >
                    {proficiency}/10 · {formatProficiencyLabel(proficiency)}
                  </span>
                </div>

                {/* Quick Buttons */}
                <div className="flex flex-wrap items-center gap-1.5">
                  {PROFICIENCY_PRESETS.map((preset) => {
                    const active = proficiency === preset.value;
                    return (
                      <button
                        key={preset.value}
                        type="button"
                        disabled={submitting}
                        onClick={() => setProficiency(preset.value)}
                        className={`h-7 px-2.5 rounded-lg text-[11.5px] font-semibold transition cursor-pointer whitespace-nowrap disabled:opacity-50 ${
                          active
                            ? "bg-accent text-[var(--accent-fg)]"
                            : "btn-tonal"
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>

                {/* Slider 1..10 */}
                <div className="space-y-1 pt-0.5">
                  <input
                    type="range"
                    aria-label="Chọn trình độ ngôn ngữ từ 1 đến 10"
                    min={1}
                    max={10}
                    step={1}
                    disabled={submitting}
                    value={proficiency}
                    onChange={(e) =>
                      setProficiency(
                        Math.max(1, Math.min(10, Number(e.target.value) || 1))
                      )
                    }
                    className="studio-slider w-full"
                  />
                  <div className="flex items-center justify-between text-[10px] ink-muted tabular-nums px-0.5">
                    <span>1 · Sơ cấp</span>
                    <span>4 · Cơ bản</span>
                    <span>7 · Khá tốt</span>
                    <span>10 · Lưu loát</span>
                  </div>
                </div>
              </div>

              {/* Submit Error Banner */}
              {submitError && (
                <div
                  className={`rounded-xl px-3 py-2.5 flex items-start gap-2 text-[12px] ${
                    dark
                      ? "bg-rose-500/14 text-rose-300"
                      : "bg-rose-500/12 text-rose-700"
                  }`}
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span className="leading-snug">{submitError}</span>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div
          className={`px-4 py-3 flex items-center justify-between gap-2 shrink-0 ${
            dark ? "bg-white/[0.03]" : "bg-black/[0.03]"
          }`}
        >
          <div className="text-[11px] ink-muted truncate min-w-0">
            {result
              ? `Đã xử lý ${result.total} người`
              : selectedLanguage
              ? `${selectedLanguage.name} · ${proficiency}/10`
              : "Chọn một ngôn ngữ để áp dụng"}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {result ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setResult(null);
                    setSubmitError(null);
                  }}
                  className="btn-tonal inline-flex items-center gap-1.5 h-8.5 px-3 rounded-xl text-[12px] cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                  <span>Thêm ngôn ngữ khác</span>
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="btn-primary inline-flex items-center gap-1.5 h-8.5 px-4 rounded-xl text-[12px] cursor-pointer whitespace-nowrap"
                >
                  <span>Đóng</span>
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={onClose}
                  className="btn-tonal inline-flex items-center h-8.5 px-3.5 rounded-xl text-[12px] cursor-pointer whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  Đóng
                </button>
                <button
                  type="button"
                  disabled={!canSubmit}
                  onClick={() => void handleSubmit()}
                  className="btn-primary inline-flex items-center gap-1.5 h-8.5 px-4 rounded-xl text-[12px] cursor-pointer whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                      <span>Đang áp dụng ({activeTargets.length})...</span>
                    </>
                  ) : (
                    <>
                      <Languages className="w-3.5 h-3.5 shrink-0" />
                      <span>Áp dụng cho {activeTargets.length} người</span>
                    </>
                  )}
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
