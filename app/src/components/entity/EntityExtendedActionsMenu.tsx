import React from "react";
import {
  Loader2,
  MoreHorizontal,
  Search,
  ShieldAlert,
  Snowflake,
  Tag,
  X,
} from "lucide-react";
import {
  EXTENDED_ACTION_GROUPS,
  type ExtendedActionDef,
  type ExtendedActionGroupKey,
} from "./entityActionDefs";

export interface EntityExtendedActionsMenuProps {
  embedded?: boolean;
  moreMenuRef: React.RefObject<HTMLDivElement | null>;
  connected: boolean;
  dark: boolean;
  showMoreActions: boolean;
  onToggleOpen: () => void;
  activeExtendedActions: ExtendedActionDef[];
  moreActionsQuery: string;
  setMoreActionsQuery: (q: string) => void;
  moreActionsGroupFilter: ExtendedActionGroupKey | "all";
  setMoreActionsGroupFilter: (g: ExtendedActionGroupKey | "all") => void;
  confirmDangerAction: string | null;
  setConfirmDangerAction: (action: string | null) => void;
  runningAction: string | null;
  onSelectAction: (item: ExtendedActionDef) => Promise<void>;
}

export const EntityExtendedActionsMenu: React.FC<EntityExtendedActionsMenuProps> = ({
  embedded = false,
  moreMenuRef,
  connected,
  dark,
  showMoreActions,
  onToggleOpen,
  activeExtendedActions,
  moreActionsQuery,
  setMoreActionsQuery,
  moreActionsGroupFilter,
  setMoreActionsGroupFilter,
  confirmDangerAction,
  setConfirmDangerAction,
  runningAction,
  onSelectAction,
}) => {
  const q = moreActionsQuery.trim().toLowerCase();
  const availableGroups = EXTENDED_ACTION_GROUPS.filter((g) =>
    activeExtendedActions.some((a) => a.group === g.key)
  );
  const filteredActions = activeExtendedActions.filter((item) => {
    if (moreActionsGroupFilter !== "all" && item.group !== moreActionsGroupFilter) {
      return false;
    }
    if (!q) return true;
    return (
      item.label.toLowerCase().includes(q) ||
      item.hint.toLowerCase().includes(q) ||
      item.group.toLowerCase().includes(q) ||
      item.action.toLowerCase().includes(q)
    );
  });
  const groupedBuckets = availableGroups
    .map((meta) => ({
      meta,
      items: filteredActions.filter((a) => a.group === meta.key),
    }))
    .filter((b) => b.items.length > 0);

  return (
    <div ref={moreMenuRef} className="relative">
      <button
        type="button"
        disabled={!connected}
        title={!connected ? "Chưa kết nối FM27" : "Lệnh mở rộng Native FM27"}
        aria-label="Lệnh mở rộng Native FM27"
        aria-haspopup={embedded ? undefined : "menu"}
        aria-expanded={showMoreActions}
        onClick={onToggleOpen}
        className={`rounded-lg flex items-center transition cursor-pointer shrink-0 disabled:opacity-45 disabled:cursor-not-allowed ${
          embedded ? "w-full gap-2 px-2.5 py-1.5 text-left text-xs font-medium" : "w-7 h-7 justify-center"
        } ${
          showMoreActions
            ? "bg-accent-soft text-accent font-semibold"
            : embedded ? "row-interactive ink-primary" : "btn-tonal"
        }`}
      >
        <MoreHorizontal className={embedded ? "size-4 text-accent" : "w-3.5 h-3.5"} />
        {embedded && "Lệnh FM27 mở rộng"}
      </button>

      {showMoreActions && connected && (
        <div className={embedded
          ? "surface-well mt-1 rounded-lg p-1.5"
          : "surface-modal absolute right-0 top-8.5 z-40 w-[372px] max-w-[calc(100vw-2rem)] max-h-[510px] flex flex-col rounded-2xl p-2 animate-enter"}
        >
          {/* Header + Search + Group Filter Chips */}
          <div className="px-1.5 pt-0.5 pb-2 space-y-2 shrink-0">
            <div className="flex items-center justify-between text-[10.5px] font-semibold uppercase tracking-wider ink-muted">
              <span>Hành động Native FM27</span>
              <span className="tabular-nums opacity-75">
                {filteredActions.length}
                {filteredActions.length !== activeExtendedActions.length
                  ? `/${activeExtendedActions.length}`
                  : ""}
              </span>
            </div>

            <div className="relative flex items-center">
              <Search className="w-3.5 h-3.5 ink-muted absolute left-2.5 pointer-events-none" />
              <input
                type="text"
                value={moreActionsQuery}
                onChange={(e) => setMoreActionsQuery(e.target.value)}
                placeholder="Lọc nhanh (vd: khen, agent, scout, ĐTQG)..."
                className="w-full h-7.5 surface-well rounded-lg pl-8 pr-7 text-[11.5px] ink-primary placeholder:opacity-55 outline-none"
              />
              {moreActionsQuery && (
                <button
                  type="button"
                  onClick={() => setMoreActionsQuery("")}
                  aria-label="Xóa từ khóa lọc"
                  className="absolute right-1.5 w-5 h-5 rounded-md btn-ghost flex items-center justify-center cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            {availableGroups.length > 1 && (
              <div className="flex flex-wrap items-center gap-1 pt-0.5">
                <button
                  type="button"
                  onClick={() => setMoreActionsGroupFilter("all")}
                  className={`h-5.5 px-2 rounded-md text-[10px] font-semibold whitespace-nowrap shrink-0 transition cursor-pointer ${
                    moreActionsGroupFilter === "all"
                      ? "bg-accent-soft text-accent"
                      : "surface-well ink-secondary hover:ink-primary"
                  }`}
                >
                  Tất cả
                </button>
                {availableGroups.map((g) => {
                  const GIcon = g.icon;
                  const active = moreActionsGroupFilter === g.key;
                  const countInGroup = activeExtendedActions.filter(
                    (a) => a.group === g.key
                  ).length;
                  return (
                    <button
                      key={g.key}
                      type="button"
                      onClick={() =>
                        setMoreActionsGroupFilter(active ? "all" : g.key)
                      }
                      className={`h-5.5 px-1.5 rounded-md text-[10px] font-semibold whitespace-nowrap shrink-0 inline-flex items-center gap-1 transition cursor-pointer ${
                        active
                          ? g.isDanger
                            ? "bg-rose-500 text-white"
                            : dark
                            ? g.badgeDark
                            : g.badgeLight
                          : g.isDanger
                          ? dark
                            ? "bg-rose-500/12 text-rose-300 hover:bg-rose-500/20"
                            : "bg-rose-500/10 text-rose-700 hover:bg-rose-500/16"
                          : "surface-well ink-secondary hover:ink-primary"
                      }`}
                    >
                      <GIcon className="w-2.5 h-2.5 shrink-0" />
                      <span>{g.shortLabel}</span>
                      <span className="text-[9px] opacity-75 tabular-nums">
                        {countInGroup}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Grouped Action List */}
          <div className="space-y-2.5 overflow-y-auto flex-1 pr-0.5">
            {groupedBuckets.length === 0 ? (
              <div className="py-8 text-center text-[11.5px] ink-muted">
                Không tìm thấy hành động nào khớp từ khóa.
              </div>
            ) : (
              groupedBuckets.map(({ meta, items }) => {
                const GroupIcon = meta.icon;
                const isDangerGroup = Boolean(meta.isDanger);
                return (
                  <div
                    key={meta.key}
                    className={`rounded-xl p-1 space-y-0.5 ${
                      isDangerGroup
                        ? dark
                          ? "bg-rose-500/[0.06]"
                          : "bg-rose-500/[0.05]"
                        : ""
                    }`}
                  >
                    {/* Group Section Header with Icon */}
                    <div
                      className={`px-2 py-1 rounded-lg flex items-center justify-between gap-2 ${
                        isDangerGroup
                          ? dark
                            ? "bg-rose-500/14 text-rose-300"
                            : "bg-rose-500/12 text-rose-700"
                          : "surface-well"
                      }`}
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 ${
                            isDangerGroup
                              ? dark
                                ? "bg-rose-500/20 text-rose-300"
                                : "bg-rose-500/18 text-rose-700"
                              : dark
                              ? meta.badgeDark
                              : meta.badgeLight
                          }`}
                        >
                          <GroupIcon className="w-3 h-3" />
                        </span>
                        <span
                          className={`text-[10.5px] font-bold uppercase tracking-wider truncate ${
                            isDangerGroup
                              ? dark
                                ? "text-rose-300"
                                : "text-rose-700"
                              : "ink-secondary"
                          }`}
                        >
                          {meta.key}
                        </span>
                      </div>
                      <span
                        className={`text-[10px] font-bold tabular-nums px-1.5 py-0.5 rounded-full ${
                          isDangerGroup
                            ? dark
                              ? "bg-rose-500/22 text-rose-200"
                              : "bg-rose-500/18 text-rose-800"
                            : "ink-muted"
                        }`}
                      >
                        {items.length}
                      </span>
                    </div>

                    {/* Items inside Group */}
                    {items.map((item) => {
                      const isDangerConfirm =
                        Boolean(item.danger) &&
                        confirmDangerAction === item.action;
                      const isBusy = runningAction === item.action;

                      return (
                        <button
                          key={item.action}
                          type="button"
                          disabled={!connected || runningAction !== null}
                          onClick={async () => {
                            if (!connected) return;
                            if (
                              item.danger &&
                              !item.isNicknameModal &&
                              confirmDangerAction !== item.action
                            ) {
                              setConfirmDangerAction(item.action);
                              return;
                            }
                            await onSelectAction(item);
                          }}
                          className={`w-full text-left px-2.5 py-2 rounded-[10px] transition cursor-pointer disabled:opacity-50 ${
                            isDangerConfirm
                              ? "bg-rose-500 text-white"
                              : item.danger
                              ? dark
                                ? "bg-rose-500/[0.08] text-rose-300 hover:bg-rose-500/18"
                                : "bg-rose-500/[0.07] text-rose-700 hover:bg-rose-500/15"
                              : "row-interactive ink-primary"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 text-[12px] font-semibold">
                            <span className="inline-flex items-center gap-1.5 min-w-0">
                              {item.danger ? (
                                <ShieldAlert
                                  className={`w-3.5 h-3.5 shrink-0 ${
                                    isDangerConfirm
                                      ? "text-white"
                                      : dark
                                      ? "text-rose-400"
                                      : "text-rose-600"
                                  }`}
                                />
                              ) : item.isNicknameModal ? (
                                <Tag className="w-3.5 h-3.5 text-accent shrink-0" />
                              ) : item.action === "PersonFreezeAttributes" ? (
                                <Snowflake
                                  className={`w-3.5 h-3.5 shrink-0 ${
                                    dark ? "text-sky-400" : "text-sky-600"
                                  }`}
                                />
                              ) : (
                                <GroupIcon
                                  className={`w-3.5 h-3.5 shrink-0 opacity-80 ${
                                    dark ? meta.toneDark : meta.toneLight
                                  }`}
                                />
                              )}
                              <span className="truncate">
                                {isDangerConfirm
                                  ? "Bấm lần nữa để xác nhận!"
                                  : item.label}
                              </span>
                            </span>
                            <div className="flex items-center gap-1 shrink-0">
                              {item.danger && !isDangerConfirm && (
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[9px] font-extrabold uppercase tracking-wide leading-none ${
                                    dark
                                      ? "bg-rose-500/22 text-rose-300"
                                      : "bg-rose-500/16 text-rose-700"
                                  }`}
                                >
                                  Nguy hiểm
                                </span>
                              )}
                              {isBusy && (
                                <Loader2 className="w-3 h-3 animate-spin shrink-0" />
                              )}
                            </div>
                          </div>
                          <div
                            className={`text-[10.5px] mt-0.5 pl-5 leading-snug ${
                              isDangerConfirm
                                ? "text-white/90"
                                : item.danger
                                ? dark
                                  ? "text-rose-300/75"
                                  : "text-rose-700/80"
                                : "ink-muted"
                            }`}
                          >
                            {item.hint}
                          </div>
                        </button>
                      );
                    })}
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
