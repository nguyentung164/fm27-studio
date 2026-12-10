import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUpRight,
  Bell,
  BellOff,
  CheckCheck,
  Loader2,
  Radar,
  RefreshCw,
  RotateCcw,
  Settings2,
  X,
} from "lucide-react";
import type {
  EntityKind,
  LiveAlertCategory,
  LiveAlertItem,
  LiveAlertPrefs,
  LiveAlertSeverity,
  NavTab,
} from "../types";
import {
  LIVE_ALERT_CATEGORIES,
  LIVE_ALERT_CATEGORY_META,
} from "../utils/liveAlerts";
import { formatMoney } from "../utils/text";

export interface LiveAlertCenterProps {
  alerts: LiveAlertItem[];
  unreadCount: number;
  prefs: LiveAlertPrefs;
  loadingClauses: boolean;
  connected?: boolean;
  currencySymbol?: string;
  onMarkRead: (id: string) => void;
  onMarkAllRead: () => void;
  onDismiss: (id: string) => void;
  onResetDismissed: () => void;
  onUpdatePrefs: (
    patch:
      | Partial<LiveAlertPrefs>
      | ((prev: LiveAlertPrefs) => LiveAlertPrefs)
  ) => void;
  onToggleCategory: (category: LiveAlertCategory) => void;
  onRefreshClauses: () => void | Promise<unknown>;
  onOpenEntity?: (refKey: string, kind: EntityKind, name?: string) => void;
  onNavigate?: (tab: NavTab) => void;
}

type FilterKey = "all" | LiveAlertCategory;

const SEVERITY_DOT_CLASS: Readonly<Record<LiveAlertSeverity, string>> = {
  critical: "bg-rose-500",
  opportunity: "bg-emerald-500",
  warning: "bg-amber-500",
  info: "bg-sky-500",
};

const SEVERITY_BADGE_CLASS: Readonly<Record<LiveAlertSeverity, string>> = {
  critical: "bg-rose-500/15 text-rose-500 dark:text-rose-300",
  opportunity: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-300",
  warning: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  info: "bg-sky-500/15 text-sky-600 dark:text-sky-300",
};

const CATEGORY_PILL_CLASS: Readonly<Record<LiveAlertCategory, string>> = {
  contract: "bg-amber-500/12 text-amber-700 dark:text-amber-300",
  development: "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300",
  intake: "bg-sky-500/12 text-sky-700 dark:text-sky-300",
  release_clause: "bg-violet-500/14 text-violet-700 dark:text-violet-300",
  injury: "bg-rose-500/12 text-rose-600 dark:text-rose-300",
};

export const LiveAlertCenter: React.FC<LiveAlertCenterProps> = ({
  alerts,
  unreadCount,
  prefs,
  loadingClauses,
  connected = true,
  currencySymbol = "£",
  onMarkRead,
  onMarkAllRead,
  onDismiss,
  onResetDismissed,
  onUpdatePrefs,
  onToggleCategory,
  onRefreshClauses,
  onOpenEntity,
  onNavigate,
}) => {
  const [open, setOpen] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [activeFilter, setActiveFilter] = useState<FilterKey>("all");
  const containerRef = useRef<HTMLDivElement>(null);

  // Local numeric input drafts for smooth editing inside Settings drawer
  const [feeMillionDraft, setFeeMillionDraft] = useState(() =>
    String(Math.round((prefs.maxReleaseFee / 1_000_000) * 10) / 10)
  );
  const [minPaDraft, setMinPaDraft] = useState(() =>
    String(prefs.minReleaseClausePa)
  );

  useEffect(() => {
    setFeeMillionDraft(
      String(Math.round((prefs.maxReleaseFee / 1_000_000) * 10) / 10)
    );
  }, [prefs.maxReleaseFee]);

  useEffect(() => {
    setMinPaDraft(String(prefs.minReleaseClausePa));
  }, [prefs.minReleaseClausePa]);

  // Click-outside & Escape close
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [open]);

  const readSet = useMemo(() => new Set(prefs.readIds), [prefs.readIds]);

  const hasUnreadCritical = useMemo(
    () =>
      prefs.enabled &&
      alerts.some((a) => a.severity === "critical" && !readSet.has(a.id)),
    [alerts, prefs.enabled, readSet]
  );

  const countsByCategory = useMemo(() => {
    const counts: Record<LiveAlertCategory, number> = {
      contract: 0,
      development: 0,
      intake: 0,
      release_clause: 0,
      injury: 0,
    };
    for (const item of alerts) {
      counts[item.category] += 1;
    }
    return counts;
  }, [alerts]);

  const filteredAlerts = useMemo(() => {
    if (activeFilter === "all") return alerts;
    return alerts.filter((a) => a.category === activeFilter);
  }, [alerts, activeFilter]);

  const commitMaxFeeDraft = () => {
    const num = Number(feeMillionDraft.replace(",", "."));
    if (Number.isFinite(num) && num > 0) {
      onUpdatePrefs({ maxReleaseFee: Math.round(num * 1_000_000) });
    } else {
      setFeeMillionDraft(
        String(Math.round((prefs.maxReleaseFee / 1_000_000) * 10) / 10)
      );
    }
  };

  const commitMinPaDraft = () => {
    const num = Number(minPaDraft);
    if (Number.isFinite(num) && num >= 1) {
      onUpdatePrefs({ minReleaseClausePa: Math.min(200, Math.round(num)) });
    } else {
      setMinPaDraft(String(prefs.minReleaseClausePa));
    }
  };

  const handleJump = (alert: LiveAlertItem) => {
    if (!readSet.has(alert.id)) {
      onMarkRead(alert.id);
    }
    if (alert.entityRefKey && onOpenEntity) {
      onOpenEntity(
        alert.entityRefKey,
        alert.entityKind ?? "person",
        alert.entityName
      );
      setOpen(false);
      return;
    }
    if (alert.targetTab && onNavigate) {
      onNavigate(alert.targetTab);
      setOpen(false);
    }
  };

  const badgeText = unreadCount > 99 ? "99+" : String(unreadCount);

  return (
    <div ref={containerRef} className="relative">
      {/* Titlebar Bell Trigger Button */}
      <button
        type="button"
        data-tauri-drag-region="false"
        onClick={() => setOpen((prev) => !prev)}
        className={`relative h-7 rounded-lg inline-flex items-center justify-center gap-1.5 transition cursor-pointer ${
          unreadCount > 0 && prefs.enabled ? "px-2" : "w-7"
        } ${open ? "bg-accent-soft text-accent" : "btn-ghost"}`}
        title={
          prefs.enabled
            ? `Radar Cảnh báo (${unreadCount} chưa đọc / ${alerts.length} tổng)`
            : "Radar Cảnh báo (Đang tạm tắt)"
        }
        aria-label="Radar Cảnh báo Chuyển nhượng & Phát triển"
        aria-expanded={open}
        aria-haspopup="dialog"
      >
        <span className="relative inline-flex items-center justify-center">
          {prefs.enabled ? (
            <Bell className="w-3.5 h-3.5" />
          ) : (
            <BellOff className="w-3.5 h-3.5 opacity-60" />
          )}

          {unreadCount > 0 && prefs.enabled && (
            <span className="absolute -top-0.5 -right-0.5 flex h-2 w-2">
              <span
                className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${
                  hasUnreadCritical ? "bg-rose-500" : "bg-emerald-400"
                }`}
              />
              <span
                className={`relative inline-flex rounded-full h-2 w-2 ${
                  hasUnreadCritical ? "bg-rose-500" : "bg-emerald-500"
                }`}
              />
            </span>
          )}
        </span>

        {unreadCount > 0 && prefs.enabled && (
          <span
            className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold leading-none tabular-nums ${
              hasUnreadCritical
                ? "bg-rose-500 text-white"
                : "bg-accent text-[var(--accent-fg)]"
            }`}
          >
            {badgeText}
          </span>
        )}
      </button>

      {/* Anchored Borderless Tonal Popover Panel */}
      {open && (
        <div
          role="dialog"
          aria-label="Trung tâm Radar Cảnh báo"
          data-tauri-drag-region="false"
          className="animate-enter surface-modal shadow-2xl absolute right-0 top-8 z-50 w-[430px] max-w-[calc(100vw-24px)] rounded-2xl overflow-hidden flex flex-col"
        >
          {/* Header */}
          <div className="px-3.5 pt-3 pb-2.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-7 h-7 rounded-xl bg-accent-soft text-accent flex items-center justify-center shrink-0">
                <Radar className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-[13px] font-bold ink-primary leading-tight truncate">
                  Radar Cảnh báo
                </div>
                <div className="text-[10.5px] ink-muted tabular-nums leading-tight mt-0.5">
                  {prefs.enabled
                    ? `${unreadCount} chưa đọc · ${alerts.length} tổng cảnh báo`
                    : "Radar đang tạm tắt"}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={onMarkAllRead}
                disabled={unreadCount === 0}
                className="h-7 px-2 rounded-lg text-[11px] font-medium inline-flex items-center gap-1 surface-elevated ink-secondary hover:ink-primary disabled:opacity-40 disabled:cursor-not-allowed transition cursor-pointer"
                title="Đánh dấu đã đọc tất cả"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Đánh dấu đã đọc</span>
              </button>

              <button
                type="button"
                onClick={() => void onRefreshClauses()}
                disabled={loadingClauses || !connected}
                className="h-7 px-2 rounded-lg text-[11px] font-medium inline-flex items-center gap-1 surface-elevated ink-secondary hover:ink-primary disabled:opacity-40 disabled:cursor-not-allowed transition cursor-pointer"
                title={
                  connected
                    ? "Quét lại điều khoản phá vỡ hợp đồng từ RAM"
                    : "Cần kết nối FM27 Bridge để quét RAM"
                }
              >
                {loadingClauses ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-accent" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" />
                )}
                <span className="hidden sm:inline">Quét Phá vỡ HĐ</span>
              </button>

              <button
                type="button"
                onClick={() => setShowSettings((prev) => !prev)}
                className={`w-7 h-7 rounded-lg inline-flex items-center justify-center transition cursor-pointer ${
                  showSettings
                    ? "bg-accent-soft text-accent"
                    : "surface-elevated ink-secondary hover:ink-primary"
                }`}
                title="Cài đặt Radar"
                aria-label="Cài đặt Radar"
                aria-expanded={showSettings}
              >
                <Settings2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Collapsible Settings Drawer */}
          {showSettings && (
            <div className="mx-3 mb-2.5 p-3 rounded-xl surface-card space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[11.5px] font-semibold ink-primary">
                    Cài đặt Radar Tự động
                  </div>
                  <div className="text-[10px] ink-muted">
                    Tự đánh giá đội hình, lịch Intake & quét phá vỡ HĐ
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={prefs.enabled}
                  aria-label="Bật tắt Radar Cảnh báo"
                  onClick={() => onUpdatePrefs({ enabled: !prefs.enabled })}
                  className={`relative w-9 h-5 rounded-full transition-colors shrink-0 cursor-pointer ${
                    prefs.enabled ? "bg-accent" : "surface-well"
                  }`}
                >
                  <span
                    className={`block w-3.5 h-3.5 rounded-full bg-white shadow-sm transition-transform duration-150 ${
                      prefs.enabled ? "translate-x-[19px]" : "translate-x-[3px]"
                    }`}
                  />
                </button>
              </div>

              {/* 5 Per-Category Toggles */}
              <div className="space-y-1.5">
                <div className="text-[10px] font-semibold uppercase tracking-wider ink-muted">
                  Danh mục theo dõi
                </div>
                <div className="grid grid-cols-1 gap-1">
                  {LIVE_ALERT_CATEGORIES.map((cat) => {
                    const meta = LIVE_ALERT_CATEGORY_META[cat];
                    const active = prefs.categories[cat];
                    return (
                      <div
                        key={cat}
                        className="surface-elevated rounded-lg px-2.5 py-1.5 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="text-[11px] font-semibold ink-primary leading-snug">
                            {meta.label}
                          </div>
                          <div className="text-[9.5px] ink-muted truncate">
                            {meta.description}
                          </div>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={active}
                          aria-label={`Bật tắt mục ${meta.label}`}
                          onClick={() => onToggleCategory(cat)}
                          className={`relative w-8 h-4.5 rounded-full transition-colors shrink-0 cursor-pointer ${
                            active ? "bg-accent" : "surface-well"
                          }`}
                        >
                          <span
                            className={`block w-3 h-3 rounded-full bg-white shadow-sm transition-transform duration-150 ${
                              active ? "translate-x-[17px]" : "translate-x-[3px]"
                            }`}
                          />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Release Clause Thresholds */}
              <div className="grid grid-cols-2 gap-2">
                <label className="block space-y-1">
                  <span className="text-[10px] font-semibold ink-muted flex items-center justify-between">
                    <span>Phí phá vỡ tối đa ({currencySymbol}M)</span>
                    <span className="font-mono-code text-accent">
                      {formatMoney(prefs.maxReleaseFee, currencySymbol)}
                    </span>
                  </span>
                  <input
                    type="number"
                    min={0.5}
                    max={500}
                    step={1}
                    value={feeMillionDraft}
                    onChange={(e) => setFeeMillionDraft(e.target.value)}
                    onBlur={commitMaxFeeDraft}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") commitMaxFeeDraft();
                    }}
                    className="w-full h-8 px-2.5 rounded-lg surface-well ink-primary text-[11.5px] font-mono-code tabular-nums outline-none"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-[10px] font-semibold ink-muted flex items-center justify-between">
                    <span>PA tối thiểu</span>
                    <span className="font-mono-code text-accent">
                      ≥ {prefs.minReleaseClausePa}
                    </span>
                  </span>
                  <input
                    type="number"
                    min={100}
                    max={200}
                    step={1}
                    value={minPaDraft}
                    onChange={(e) => setMinPaDraft(e.target.value)}
                    onBlur={commitMinPaDraft}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") commitMinPaDraft();
                    }}
                    className="w-full h-8 px-2.5 rounded-lg surface-well ink-primary text-[11.5px] font-mono-code tabular-nums outline-none"
                  />
                </label>
              </div>

              {/* Reset Dismissed */}
              <div className="flex items-center justify-between pt-0.5">
                <span className="text-[10.5px] ink-muted tabular-nums">
                  Đã ẩn: {prefs.dismissedIds.length} cảnh báo
                </span>
                <button
                  type="button"
                  onClick={onResetDismissed}
                  disabled={prefs.dismissedIds.length === 0}
                  className="h-7 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1.5 surface-elevated ink-secondary hover:ink-primary disabled:opacity-40 disabled:cursor-not-allowed transition cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Khôi phục cảnh báo đã ẩn</span>
                </button>
              </div>
            </div>
          )}

          {/* Category Filter Chips */}
          <div className="px-3 pb-2.5 flex items-center gap-1 flex-wrap">
            <button
              type="button"
              onClick={() => setActiveFilter("all")}
              className={`h-6.5 px-2 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 transition cursor-pointer ${
                activeFilter === "all"
                  ? "bg-accent-soft text-accent"
                  : "surface-elevated ink-secondary hover:ink-primary"
              }`}
            >
              <span>Tất cả</span>
              <span className="text-[10px] opacity-80 tabular-nums font-mono-code">
                {alerts.length}
              </span>
            </button>

            {LIVE_ALERT_CATEGORIES.map((cat) => {
              const meta = LIVE_ALERT_CATEGORY_META[cat];
              const count = countsByCategory[cat];
              const selected = activeFilter === cat;
              const disabledCat = !prefs.categories[cat];
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setActiveFilter(cat)}
                  className={`h-6.5 px-2 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 transition cursor-pointer ${
                    selected
                      ? "bg-accent-soft text-accent"
                      : "surface-elevated ink-secondary hover:ink-primary"
                  } ${disabledCat ? "opacity-50" : ""}`}
                >
                  <span>{meta.shortLabel}</span>
                  <span className="text-[10px] opacity-80 tabular-nums font-mono-code">
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Alert List */}
          <div className="px-3 pb-3 max-h-[420px] overflow-y-auto space-y-1.5">
            {!prefs.enabled ? (
              <div className="surface-card rounded-xl p-6 text-center space-y-2.5">
                <BellOff className="w-6 h-6 mx-auto ink-muted opacity-70" />
                <div className="text-[12px] font-semibold ink-primary">
                  Radar Cảnh báo đang tạm tắt
                </div>
                <div className="text-[11px] ink-muted">
                  Bật lại để theo dõi hợp đồng sắp hết hạn, cầu thủ trẻ bứt phá,
                  lò Youth Intake và ngọc thô phá vỡ HĐ.
                </div>
                <button
                  type="button"
                  onClick={() => onUpdatePrefs({ enabled: true })}
                  className="btn-primary h-7.5 px-3 rounded-lg text-[11.5px] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Radar className="w-3.5 h-3.5" />
                  <span>Bật lại Radar</span>
                </button>
              </div>
            ) : filteredAlerts.length === 0 ? (
              <div className="surface-card rounded-xl p-6 text-center space-y-1.5">
                <Radar className="w-6 h-6 mx-auto text-accent opacity-70" />
                <div className="text-[12px] font-semibold ink-primary">
                  Không có cảnh báo nào
                </div>
                <div className="text-[11px] ink-muted">
                  {activeFilter === "release_clause" && loadingClauses
                    ? "Đang quét điều khoản phá vỡ hợp đồng từ RAM..."
                    : "Đội hình và mục tiêu của bạn hiện đang ở trạng thái ổn định."}
                </div>
              </div>
            ) : (
              filteredAlerts.map((alert) => {
                const isUnread = !readSet.has(alert.id);
                const catMeta = LIVE_ALERT_CATEGORY_META[alert.category];
                const canJump = Boolean(
                  (alert.entityRefKey && onOpenEntity) ||
                    (alert.targetTab && onNavigate)
                );

                return (
                  <div
                    key={alert.id}
                    onClick={() => {
                      if (isUnread) onMarkRead(alert.id);
                    }}
                    className={`rounded-xl p-2.5 transition ${
                      isUnread
                        ? "surface-card"
                        : "surface-elevated opacity-80 hover:opacity-100"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                        <span
                          className={`w-2 h-2 rounded-full shrink-0 ${
                            SEVERITY_DOT_CLASS[alert.severity]
                          }`}
                          title={alert.severity}
                        />
                        <span
                          className={`px-1.5 py-0.5 rounded-md text-[10px] font-semibold leading-none ${
                            CATEGORY_PILL_CLASS[alert.category]
                          }`}
                        >
                          {catMeta.shortLabel}
                        </span>
                        {alert.badge && (
                          <span
                            className={`px-1.5 py-0.5 rounded-md text-[10px] font-semibold leading-none font-mono-code tabular-nums ${
                              SEVERITY_BADGE_CLASS[alert.severity]
                            }`}
                          >
                            {alert.badge}
                          </span>
                        )}
                        {isUnread && (
                          <span className="w-1.5 h-1.5 rounded-full bg-accent shrink-0" />
                        )}
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        {canJump && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleJump(alert);
                            }}
                            className="h-6 px-2 rounded-md text-[10.5px] font-semibold bg-accent-soft text-accent hover:brightness-110 inline-flex items-center gap-0.5 transition cursor-pointer"
                            title="Mở nhanh đối tượng / mục liên quan"
                          >
                            <span>Mở</span>
                            <ArrowUpRight className="w-3 h-3" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDismiss(alert.id);
                          }}
                          className="h-6 px-1.5 rounded-md text-[10.5px] font-medium surface-well ink-muted hover:ink-primary inline-flex items-center gap-0.5 transition cursor-pointer"
                          title="Ẩn cảnh báo này"
                        >
                          <X className="w-3 h-3" />
                          <span>Ẩn</span>
                        </button>
                      </div>
                    </div>

                    <div className="mt-1.5 text-[12px] font-semibold ink-primary leading-snug">
                      {alert.title}
                    </div>
                    <div className="mt-0.5 text-[11px] ink-secondary leading-relaxed">
                      {alert.detail}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default LiveAlertCenter;
