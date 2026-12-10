import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowUpDown,
  Biohazard,
  HeartPulse,
  RefreshCw,
  Repeat,
  Search,
  X,
} from "lucide-react";
import type { RamInjuryEntry } from "../types";
import {
  classifyInjurySeverity,
  formatInjuryDaysRange,
  getInjuryCategoryLabel,
} from "../utils/injuryCatalog";
import { matchesQuery } from "../utils/text";

export interface InjuryDictionaryModalProps {
  open: boolean;
  onClose: () => void;
  injuries: RamInjuryEntry[];
  loading: boolean;
  onRefresh?: () => void;
  dark: boolean;
  initialQuery?: string;
}

type InjuryFilterKey = "all" | "recurring" | "contagious" | "severe";
type InjurySortKey = "name" | "days" | "severity";

const SEVERITY_RANK: Readonly<Record<string, number>> = {
  mild: 1,
  moderate: 2,
  severe: 3,
  critical: 4,
};

function getEffectiveMaxDays(entry: RamInjuryEntry): number {
  if (typeof entry.maxDays === "number" && Number.isFinite(entry.maxDays) && entry.maxDays > 0) {
    return entry.maxDays;
  }
  const minD =
    typeof entry.minDays === "number" && Number.isFinite(entry.minDays) && entry.minDays > 0
      ? entry.minDays
      : 0;
  const extraD =
    typeof entry.extraDays === "number" && Number.isFinite(entry.extraDays) && entry.extraDays > 0
      ? entry.extraDays
      : 0;
  return minD + extraD;
}

export const InjuryDictionaryModal: React.FC<InjuryDictionaryModalProps> = ({
  open,
  onClose,
  injuries,
  loading,
  onRefresh,
  dark,
  initialQuery = "",
}) => {
  const [query, setQuery] = useState(initialQuery);
  const [filter, setFilter] = useState<InjuryFilterKey>("all");
  const [sortKey, setSortKey] = useState<InjurySortKey>("days");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // Reset / sync search query when modal opens or initialQuery changes while open
  useEffect(() => {
    if (!open) return;
    setQuery(initialQuery ?? "");
    setFilter("all");
    const timer = window.setTimeout(() => {
      searchInputRef.current?.focus();
    }, 40);
    return () => window.clearTimeout(timer);
  }, [open, initialQuery]);

  // Escape closes modal safely (with IME composition guard)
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

  const enriched = useMemo(
    () =>
      injuries.map((entry) => {
        const severity = classifyInjurySeverity(entry);
        const daysLabel = formatInjuryDaysRange(entry);
        const categoryLabel = getInjuryCategoryLabel(entry.category);
        const maxDays = getEffectiveMaxDays(entry);
        const isSevere =
          maxDays >= 30 || severity.level === "severe" || severity.level === "critical";
        const searchBlob = [
          entry.name,
          entry.shortName || "",
          categoryLabel,
          daysLabel,
          severity.label,
          entry.isRecurring ? "tai phat recurring" : "",
          entry.contagious ? "lay nhiem contagious" : "",
          String(entry.uid),
        ].join(" ");
        return {
          entry,
          severity,
          daysLabel,
          categoryLabel,
          maxDays,
          isSevere,
          searchBlob,
        };
      }),
    [injuries]
  );

  const kpis = useMemo(() => {
    let recurring = 0;
    let contagious = 0;
    let severe = 0;
    for (const item of enriched) {
      if (item.entry.isRecurring) recurring += 1;
      if (item.entry.contagious) contagious += 1;
      if (item.isSevere) severe += 1;
    }
    return {
      total: enriched.length,
      recurring,
      contagious,
      severe,
    };
  }, [enriched]);

  const filtered = useMemo(() => {
    const list = enriched.filter((item) => {
      if (filter === "recurring" && !item.entry.isRecurring) return false;
      if (filter === "contagious" && !item.entry.contagious) return false;
      if (filter === "severe" && !item.isSevere) return false;
      if (query.trim() && !matchesQuery(item.searchBlob, query)) return false;
      return true;
    });

    const dir = sortDir === "asc" ? 1 : -1;
    return list.sort((a, b) => {
      if (sortKey === "name") {
        return a.entry.name.localeCompare(b.entry.name, "vi") * dir;
      }
      if (sortKey === "severity") {
        const rankDiff =
          (SEVERITY_RANK[a.severity.level] ?? 0) - (SEVERITY_RANK[b.severity.level] ?? 0);
        if (rankDiff !== 0) return rankDiff * dir;
        if (a.maxDays !== b.maxDays) return (a.maxDays - b.maxDays) * dir;
        return a.entry.name.localeCompare(b.entry.name, "vi");
      }
      // days
      if (a.maxDays !== b.maxDays) return (a.maxDays - b.maxDays) * dir;
      return a.entry.name.localeCompare(b.entry.name, "vi");
    });
  }, [enriched, filter, query, sortKey, sortDir]);

  if (!open) return null;

  const toggleSort = (key: InjurySortKey) => {
    if (sortKey === key) {
      setSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir(key === "name" ? "asc" : "desc");
    }
  };

  const recurringTone = dark
    ? "bg-amber-500/18 text-amber-300"
    : "bg-amber-500/15 text-amber-800";
  const contagiousTone = dark
    ? "bg-purple-500/20 text-purple-300"
    : "bg-purple-500/14 text-purple-700";
  const severeTone = dark
    ? "bg-rose-500/18 text-rose-300"
    : "bg-rose-500/14 text-rose-700";

  const filterPills: Array<{ key: InjuryFilterKey; label: string; count: number }> = [
    { key: "all", label: "Tất cả", count: kpis.total },
    { key: "recurring", label: "Dễ tái phát", count: kpis.recurring },
    { key: "contagious", label: "Lây nhiễm", count: kpis.contagious },
    { key: "severe", label: "Nặng ≥30 ngày", count: kpis.severe },
  ];

  const kpiCards = [
    {
      key: "total",
      label: "Tổng số chấn thương",
      value: kpis.total,
      icon: HeartPulse,
      badgeCls: "bg-accent-soft text-accent",
    },
    {
      key: "recurring",
      label: "Dễ tái phát",
      value: kpis.recurring,
      icon: Repeat,
      badgeCls: recurringTone,
    },
    {
      key: "contagious",
      label: "Lây nhiễm",
      value: kpis.contagious,
      icon: Biohazard,
      badgeCls: contagiousTone,
    },
    {
      key: "severe",
      label: "Nặng / Nghiêm trọng",
      value: kpis.severe,
      icon: AlertTriangle,
      badgeCls: severeTone,
    },
  ];

  return (
    <div
      className="fixed inset-0 z-[70] bg-black/55 backdrop-blur-sm flex items-center justify-center p-4 animate-enter"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Từ điển Chấn thương FM27"
        className="surface-modal rounded-[20px] w-full max-w-[820px] max-h-[86vh] flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-5 pt-4 pb-3 flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-wider text-accent">
              <HeartPulse className="w-3.5 h-3.5 shrink-0" />
              <span>Danh mục RAM · db::INJURY</span>
              <span className="px-1.5 py-0.5 rounded-md surface-well ink-secondary text-[9.5px] font-semibold normal-case tracking-normal tabular-nums">
                {injuries.length.toLocaleString("en-US")} mục
              </span>
            </div>

            <h3 className="text-[16.5px] font-bold tracking-[-0.02em] ink-primary mt-1 leading-snug">
              Từ điển Chấn thương FM27
            </h3>

            <p className="text-[11.5px] ink-muted mt-0.5 leading-relaxed">
              Tra cứu toàn bộ danh mục chấn thương thực tế từ bộ nhớ save FM27, khung thời gian hồi phục,
              nguy cơ tái phát và khả năng lây nhiễm.
            </p>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {onRefresh && (
              <button
                type="button"
                disabled={loading}
                onClick={onRefresh}
                className="btn-tonal h-8 px-3 rounded-xl text-[11.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 whitespace-nowrap"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 shrink-0 ${loading ? "animate-spin" : ""}`}
                />
                <span>Làm mới</span>
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              aria-label="Đóng từ điển chấn thương"
              className="btn-ghost w-8 h-8 rounded-xl flex items-center justify-center cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* KPI Chips + Search & Filter Bar */}
        <div className="px-5 pb-3 space-y-3 shrink-0">
          {/* 4 KPI Chips */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {kpiCards.map((card) => {
              const Icon = card.icon;
              return (
                <div
                  key={card.key}
                  className="surface-elevated rounded-xl px-3 py-2.5 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="text-[10.5px] font-semibold ink-muted truncate">
                      {card.label}
                    </div>
                    {loading && injuries.length === 0 ? (
                      <div className="h-5 w-12 rounded-md skeleton mt-1" />
                    ) : (
                      <div className="text-[18px] font-extrabold tracking-[-0.02em] ink-primary tabular-nums leading-tight mt-0.5">
                        {card.value.toLocaleString("en-US")}
                      </div>
                    )}
                  </div>
                  <span
                    className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${card.badgeCls}`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                  </span>
                </div>
              );
            })}
          </div>

          {/* Search + Filter Pills */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
            <div className="surface-well h-9 px-3 rounded-xl flex items-center gap-2 flex-1 min-w-0">
              <Search className="w-3.5 h-3.5 ink-muted shrink-0" />
              <input
                ref={searchInputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Tìm tên chấn thương, nhóm, mức độ (hỗ trợ không dấu)..."
                className="flex-1 min-w-0 bg-transparent outline-none text-[12px] ink-primary placeholder:text-[var(--ink-muted)]"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  aria-label="Xóa từ khóa tìm kiếm"
                  className="btn-ghost w-5 h-5 rounded-md flex items-center justify-center cursor-pointer shrink-0"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              {filterPills.map((pill) => {
                const active = filter === pill.key;
                return (
                  <button
                    key={pill.key}
                    type="button"
                    onClick={() => setFilter(pill.key)}
                    className={`h-8 px-2.5 rounded-xl text-[11px] font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? "bg-accent-soft text-accent font-bold"
                        : "surface-elevated ink-secondary hover:text-[var(--ink-primary)]"
                    }`}
                  >
                    <span>{pill.label}</span>
                    <span
                      className={`px-1.5 py-0.2 rounded-md text-[10px] tabular-nums ${
                        active ? "bg-accent/15 text-accent" : "surface-well ink-muted"
                      }`}
                    >
                      {pill.count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Scrollable Compact Table */}
        <div className="px-5 pb-4 flex-1 min-h-0 flex flex-col">
          <div className="surface-card rounded-2xl flex-1 min-h-0 overflow-hidden flex flex-col">
            {loading && injuries.length === 0 ? (
              <div className="p-4 space-y-2.5 overflow-y-auto">
                {Array.from({ length: 7 }).map((_, idx) => (
                  <div
                    key={idx}
                    className="h-9 rounded-xl skeleton"
                  />
                ))}
              </div>
            ) : injuries.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center p-8 text-center gap-2.5">
                <span className="w-10 h-10 rounded-2xl surface-elevated ink-muted flex items-center justify-center">
                  <Activity className="w-5 h-5" />
                </span>
                <div className="text-[13px] font-bold ink-primary">
                  Chưa có dữ liệu danh mục chấn thương
                </div>
                <p className="text-[11.5px] ink-muted max-w-[360px] leading-relaxed">
                  Kết nối FM27 Bridge khi đang mở một file save để tải toàn bộ bảng chấn thương từ RAM.
                </p>
                {onRefresh && (
                  <button
                    type="button"
                    onClick={onRefresh}
                    className="btn-primary h-8 px-3.5 rounded-xl text-[12px] inline-flex items-center gap-1.5 cursor-pointer mt-1"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Tải danh mục ngay</span>
                  </button>
                )}
              </div>
            ) : filtered.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center p-8 text-center gap-2">
                <span className="w-9 h-9 rounded-2xl surface-elevated ink-muted flex items-center justify-center">
                  <Search className="w-4 h-4" />
                </span>
                <div className="text-[13px] font-bold ink-primary">
                  Không tìm thấy chấn thương phù hợp
                </div>
                <p className="text-[11.5px] ink-muted">
                  Thử đổi từ khóa hoặc quay về bộ lọc Tất cả.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setQuery("");
                    setFilter("all");
                  }}
                  className="btn-tonal h-8 px-3 rounded-xl text-[11.5px] font-semibold cursor-pointer mt-1"
                >
                  Đặt lại bộ lọc
                </button>
              </div>
            ) : (
              <div className="overflow-y-auto flex-1 min-h-0">
                <table className="w-full text-left border-collapse">
                  <thead className="sticky top-0 z-10 surface-elevated">
                    <tr className="text-[10.5px] font-bold uppercase tracking-wider ink-muted">
                      <th className="py-2.5 pl-4 pr-3">
                        <button
                          type="button"
                          onClick={() => toggleSort("name")}
                          className="inline-flex items-center gap-1 cursor-pointer hover:text-[var(--ink-primary)] transition-colors"
                        >
                          <span>Tên chấn thương</span>
                          <ArrowUpDown
                            className={`w-3 h-3 ${sortKey === "name" ? "text-accent" : "opacity-55"}`}
                          />
                        </button>
                      </th>
                      <th className="py-2.5 px-3 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => toggleSort("days")}
                          className="inline-flex items-center gap-1 cursor-pointer hover:text-[var(--ink-primary)] transition-colors"
                        >
                          <span>Khung ngày nghỉ</span>
                          <ArrowUpDown
                            className={`w-3 h-3 ${sortKey === "days" ? "text-accent" : "opacity-55"}`}
                          />
                        </button>
                      </th>
                      <th className="py-2.5 px-3 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => toggleSort("severity")}
                          className="inline-flex items-center gap-1 cursor-pointer hover:text-[var(--ink-primary)] transition-colors"
                        >
                          <span>Mức độ</span>
                          <ArrowUpDown
                            className={`w-3 h-3 ${sortKey === "severity" ? "text-accent" : "opacity-55"}`}
                          />
                        </button>
                      </th>
                      <th className="py-2.5 pl-3 pr-4 whitespace-nowrap text-right">Cờ</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map(({ entry, severity, daysLabel, categoryLabel, maxDays }) => {
                      const showShortName =
                        Boolean(entry.shortName?.trim()) &&
                        entry.shortName!.trim().toLowerCase() !== entry.name.trim().toLowerCase();
                      const rawDaysHint =
                        maxDays > 0
                          ? entry.minDays && entry.minDays > 0 && entry.minDays !== maxDays
                            ? `${entry.minDays}–${maxDays} ngày`
                            : `${maxDays} ngày`
                          : undefined;

                      return (
                        <tr
                          key={entry.refKey || `${entry.dbIndex}-${entry.uid}`}
                          className="row-zebra row-interactive text-[12px] align-middle"
                        >
                          <td className="py-2 pl-4 pr-3">
                            <div className="font-semibold ink-primary leading-snug">
                              {entry.name || `Chấn thương #${entry.uid}`}
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5 mt-0.5 text-[10.5px] ink-muted">
                              <span>{categoryLabel}</span>
                              {showShortName && (
                                <>
                                  <span className="opacity-50">·</span>
                                  <span className="italic truncate max-w-[260px]">
                                    {entry.shortName}
                                  </span>
                                </>
                              )}
                            </div>
                          </td>

                          <td
                            className="py-2 px-3 whitespace-nowrap tabular-nums font-semibold ink-secondary"
                            title={rawDaysHint}
                          >
                            {daysLabel}
                          </td>

                          <td className="py-2 px-3 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-lg text-[10.5px] font-bold ${
                                dark ? severity.darkClass : severity.lightClass
                              }`}
                            >
                              {severity.label}
                            </span>
                          </td>

                          <td className="py-2 pl-3 pr-4 whitespace-nowrap text-right">
                            <div className="inline-flex items-center justify-end gap-1.5">
                              {entry.isRecurring && (
                                <span
                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-bold ${recurringTone}`}
                                >
                                  <Repeat className="w-2.5 h-2.5 shrink-0" />
                                  <span>Tái phát</span>
                                </span>
                              )}
                              {entry.contagious && (
                                <span
                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-bold ${contagiousTone}`}
                                >
                                  <Biohazard className="w-2.5 h-2.5 shrink-0" />
                                  <span>Lây nhiễm</span>
                                </span>
                              )}
                              {!entry.isRecurring && !entry.contagious && (
                                <span className="ink-muted text-[11px]">—</span>
                              )}
                            </div>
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

        {/* Footer */}
        <div className="px-5 py-3 surface-well shrink-0 rounded-b-[20px] flex flex-wrap items-center justify-between gap-2 text-[11px] ink-muted">
          <span className="tabular-nums">
            Hiển thị <strong className="ink-primary">{filtered.length}</strong> /{" "}
            {injuries.length} chấn thương
          </span>
          <div className="flex items-center gap-2">
            <span>Nhấn Esc để đóng</span>
            <button
              type="button"
              onClick={onClose}
              className="btn-tonal h-8 px-3.5 rounded-xl text-[12px] font-semibold cursor-pointer"
            >
              Đóng
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default InjuryDictionaryModal;
