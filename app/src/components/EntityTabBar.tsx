import React, { useEffect, useRef } from "react";
import { LayoutList, ListChecks, X } from "lucide-react";
import type { EntityTabItem } from "../utils/entityTabs";
import { inferIsWomenEntity } from "../utils/gender";

export interface EntityTabBarProps {
  tabs: readonly EntityTabItem[];
  activeRefKey: string | null;
  onSelectTab: (refKey: string) => void;
  onCloseTab: (refKey: string) => void;
  onCloseOthers?: (keepRefKey: string) => void;
  onCloseAll?: () => void;
  /** Optional leading "Kết quả" / back-to-list tab pill */
  showResultsTab?: boolean;
  resultsLabel?: string;
  resultsActive?: boolean;
  onSelectResults?: () => void;
  /** Set of refKeys that currently have unsaved/pending edits */
  dirtyRefKeys?: ReadonlySet<string>;
  /** Cross-search selected players basket count & opener */
  selectedCount?: number;
  selectedLabel?: string;
  onOpenSelectedBasket?: () => void;
  /** Theme flag (auto-detects document html.dark when omitted) */
  dark?: boolean;
  className?: string;
}

function resolveDark(dark?: boolean): boolean {
  if (typeof dark === "boolean") return dark;
  if (typeof document !== "undefined") {
    return document.documentElement.classList.contains("dark");
  }
  return true;
}

function buildTabTooltip(
  tab: EntityTabItem,
  isDirty: boolean,
  hasCloseOthers: boolean
): string {
  const parts: string[] = [tab.name];
  if (tab.position) parts.push(tab.position);
  if (tab.ca !== undefined || tab.pa !== undefined) {
    parts.push(`CA ${tab.ca ?? "?"}/PA ${tab.pa ?? "?"}`);
  }
  if (isDirty) parts.push("Có thay đổi chờ ghi");
  const hint = hasCloseOthers
    ? "Nhấn chuột giữa để đóng · Shift+× để đóng các tab khác"
    : "Nhấn chuột giữa để đóng tab";
  return `${parts.join(" · ")} — ${hint}`;
}

export const EntityTabBar: React.FC<EntityTabBarProps> = ({
  tabs,
  activeRefKey,
  onSelectTab,
  onCloseTab,
  onCloseOthers,
  onCloseAll,
  showResultsTab,
  resultsLabel = "Kết quả",
  resultsActive,
  onSelectResults,
  dirtyRefKeys,
  selectedCount = 0,
  selectedLabel = "Đã chọn",
  onOpenSelectedBasket,
  dark,
  className = "",
}) => {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const activeTabElRef = useRef<HTMLDivElement | null>(null);

  const hasResultsPill = Boolean(onSelectResults) && showResultsTab !== false;
  const isResultsActive =
    typeof resultsActive === "boolean" ? resultsActive : activeRefKey === null;
  const hasBasketButton = Boolean(onOpenSelectedBasket);

  useEffect(() => {
    if (!activeRefKey || !activeTabElRef.current) return;
    if (typeof activeTabElRef.current.scrollIntoView === "function") {
      activeTabElRef.current.scrollIntoView({
        behavior: "smooth",
        inline: "nearest",
        block: "nearest",
      });
    }
  }, [activeRefKey, tabs.length]);

  if (tabs.length === 0 && !hasResultsPill && !hasBasketButton) {
    return null;
  }

  const isDark = resolveDark(dark);

  const handleWheel: React.WheelEventHandler<HTMLDivElement> = (e) => {
    const el = scrollRef.current;
    if (!el || el.scrollWidth <= el.clientWidth) return;
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      el.scrollLeft += e.deltaY;
    }
  };

  return (
    <div
      className={`surface-well rounded-xl px-1.5 py-1 flex items-center gap-1.5 min-w-0 ${className}`.trim()}
    >
      {/* Optional leading "Kết quả" / back-to-list tab pill */}
      {hasResultsPill && onSelectResults && (
        <button
          type="button"
          onClick={onSelectResults}
          aria-pressed={isResultsActive}
          title={`Quay về danh sách ${resultsLabel}`}
          className={`h-8 px-2.5 rounded-lg text-[11.5px] font-semibold inline-flex items-center gap-1.5 shrink-0 transition cursor-pointer outline-none whitespace-nowrap ${
            isResultsActive
              ? "bg-accent-soft text-accent"
              : "btn-ghost ink-secondary hover:ink-primary"
          }`}
        >
          <LayoutList className="w-3.5 h-3.5 shrink-0" />
          <span>{resultsLabel}</span>
        </button>
      )}

      {/* Horizontal scrollable open entity tabs */}
      <div
        ref={scrollRef}
        role="tablist"
        aria-label="Các hồ sơ đang mở"
        onWheel={handleWheel}
        className="flex-1 min-w-0 flex items-center gap-1 overflow-x-auto no-scrollbar"
      >
        {tabs.map((tab) => {
          const isActive = !isResultsActive && activeRefKey === tab.refKey;
          const isDirty = Boolean(dirtyRefKeys?.has(tab.refKey));
          const isPersonTab = tab.kind === "person";
          const isClubTab = tab.kind === "club";
          const isWomen =
            isPersonTab || isClubTab
              ? inferIsWomenEntity({
                  isFemale: tab.isFemale,
                  name: tab.name,
                  kind: tab.kind,
                })
              : false;
          const showGender = isPersonTab || (isClubTab && isWomen);

          return (
            <div
              key={tab.refKey}
              ref={isActive ? activeTabElRef : null}
              role="tab"
              aria-selected={isActive}
              tabIndex={0}
              title={buildTabTooltip(tab, isDirty, Boolean(onCloseOthers))}
              onClick={() => onSelectTab(tab.refKey)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onSelectTab(tab.refKey);
                }
              }}
              onMouseDown={(e) => {
                if (e.button === 1) {
                  e.preventDefault();
                  e.stopPropagation();
                  onCloseTab(tab.refKey);
                }
              }}
              onAuxClick={(e) => {
                if (e.button === 1) {
                  e.preventDefault();
                }
              }}
              className={`group/tab h-8 max-w-[208px] pl-2.5 pr-1.5 rounded-lg inline-flex items-center gap-1.5 shrink-0 select-none cursor-pointer outline-none transition ${
                isActive
                  ? "bg-accent-soft text-accent font-semibold"
                  : "btn-ghost ink-secondary hover:ink-primary font-medium"
              }`}
            >
              {showGender && (
                <span
                  aria-label={isWomen ? "Nữ" : "Nam"}
                  className={`text-[11px] font-bold leading-none shrink-0 ${
                    isWomen
                      ? isDark
                        ? "text-pink-400"
                        : "text-pink-600"
                      : isDark
                      ? "text-sky-400"
                      : "text-sky-600"
                  }`}
                >
                  {isWomen ? "♀" : "♂"}
                </span>
              )}

              <span className="text-[11.5px] leading-none truncate">
                {tab.name}
              </span>

              {isDirty && (
                <span
                  aria-label="Có thay đổi chờ ghi"
                  title="Có thay đổi chờ ghi"
                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                    isDark ? "bg-amber-400" : "bg-amber-500"
                  }`}
                />
              )}

              <button
                type="button"
                aria-label={`Đóng tab ${tab.name}`}
                title={
                  onCloseOthers && tabs.length > 1
                    ? `Đóng tab ${tab.name} (Shift+Click để đóng các tab khác)`
                    : `Đóng tab ${tab.name}`
                }
                onClick={(e) => {
                  e.stopPropagation();
                  if (e.shiftKey && onCloseOthers && tabs.length > 1) {
                    onCloseOthers(tab.refKey);
                    return;
                  }
                  onCloseTab(tab.refKey);
                }}
                onMouseDown={(e) => {
                  if (e.button === 0) e.stopPropagation();
                }}
                className={`ml-0.5 w-4 h-4 rounded-md inline-flex items-center justify-center shrink-0 transition cursor-pointer outline-none ${
                  isActive
                    ? isDark
                      ? "opacity-75 hover:opacity-100 hover:bg-white/12"
                      : "opacity-75 hover:opacity-100 hover:bg-black/10"
                    : isDark
                    ? "opacity-45 group-hover/tab:opacity-90 hover:bg-white/12"
                    : "opacity-45 group-hover/tab:opacity-90 hover:bg-black/10"
                }`}
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          );
        })}
      </div>

      {/* Right actions: Selected Basket + Close All */}
      {(hasBasketButton || (tabs.length > 1 && onCloseAll)) && (
        <div className="flex items-center gap-1 shrink-0 pl-1">
          {hasBasketButton && onOpenSelectedBasket && (
            <button
              type="button"
              onClick={onOpenSelectedBasket}
              title={
                selectedCount > 0
                  ? `Mở danh sách ${selectedCount} cầu thủ đã chọn để sửa hàng loạt`
                  : "Danh sách cầu thủ đã chọn qua nhiều lượt tìm kiếm"
              }
              className={`h-8 px-2.5 rounded-full text-[11px] font-semibold inline-flex items-center gap-1.5 shrink-0 transition cursor-pointer outline-none whitespace-nowrap tabular-nums ${
                selectedCount > 0
                  ? "btn-primary"
                  : "btn-tonal ink-secondary hover:ink-primary"
              }`}
            >
              <ListChecks className="w-3.5 h-3.5 shrink-0" />
              <span>
                {selectedLabel} ({selectedCount})
              </span>
            </button>
          )}

          {tabs.length > 1 && onCloseAll && (
            <button
              type="button"
              onClick={onCloseAll}
              title={`Đóng toàn bộ ${tabs.length} tab đang mở`}
              className="btn-ghost h-8 px-2 rounded-lg text-[11px] font-medium ink-muted hover:ink-primary inline-flex items-center gap-1 shrink-0 transition cursor-pointer outline-none whitespace-nowrap"
            >
              <X className="w-3 h-3 shrink-0" />
              <span>Đóng hết</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
};
