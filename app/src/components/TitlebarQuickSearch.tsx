import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Building2,
  CornerDownLeft,
  Globe,
  Loader2,
  Search,
  Trophy,
  User,
  Users,
  X,
} from "lucide-react";
import type { EntityKind, GlobalSearchResult, SquadPlayer } from "../types";
import { formatPotentialBadge } from "../utils/fieldMeta";
import type { GameImageKind } from "../utils/gameImages";
import { matchesQuery } from "../utils/text";
import { GameAvatar } from "./GameAvatar";

export interface TitlebarQuickSearchProps {
  connected: boolean;
  saveGuid?: number;
  squad: SquadPlayer[];
  currentRefKey?: string;
  currentUid?: number;
  dark: boolean;
  onGlobalSearch: (query: string) => Promise<GlobalSearchResult[]>;
  onOpenPlayer: (player: SquadPlayer) => boolean | void;
  onOpenEntity: (
    refKey: string,
    kind: EntityKind,
    name?: string,
    uid?: number
  ) => boolean | void;
}

type SearchScope = "all" | "person" | "club";

interface QuickItem {
  id: string;
  section: "squad" | "global";
  title: string;
  subtitle: string;
  badge?: string;
  badge2?: string;
  kindTag?: string;
  isCurrent: boolean;
  avatar: {
    uid?: number;
    refKey?: string;
    name: string;
    kind: GameImageKind;
  };
  run: () => boolean | void;
}

function mapKindToImage(kind?: EntityKind, category?: string): GameImageKind {
  switch (kind) {
    case "club":
      return "club";
    case "competition":
      return "competition";
    case "nation":
    case "national_team":
      return "nation";
    case "person":
      return "person";
    default: {
      const c = (category || "").toLowerCase();
      if (c === "club" || c === "team") return "club";
      if (c === "competition") return "competition";
      if (c === "nation" || c === "national_team") return "nation";
      return "person";
    }
  }
}

function getKindTag(kind: EntityKind, category?: string): string {
  switch (kind) {
    case "club":
      return "CLB";
    case "competition":
      return "Giải đấu";
    case "nation":
      return "Quốc gia";
    case "national_team":
      return "ĐTQG";
    default: {
      const cat = (category || "").toLowerCase();
      if (cat.includes("staff") || cat.includes("manager")) return "HLV";
      return "Cầu thủ / HLV";
    }
  }
}

function matchesScope(kind: EntityKind, scope: SearchScope): boolean {
  if (scope === "all") return true;
  if (scope === "person") return kind === "person";
  return kind === "club" || kind === "national_team";
}

export const TitlebarQuickSearch: React.FC<TitlebarQuickSearchProps> = ({
  connected,
  saveGuid,
  squad,
  currentRefKey,
  currentUid,
  dark,
  onGlobalSearch,
  onOpenPlayer,
  onOpenEntity,
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [scope, setScope] = useState<SearchScope>("all");
  const [cursor, setCursor] = useState(0);
  const [globalLoading, setGlobalLoading] = useState(false);
  const [globalResults, setGlobalResults] = useState<GlobalSearchResult[]>([]);
  const [globalError, setGlobalError] = useState<string | null>(null);
  const [searchedTerm, setSearchedTerm] = useState("");

  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const seqRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      seqRef.current += 1;
    };
  }, []);

  // Reset global cache on save change or disconnect
  useEffect(() => {
    seqRef.current += 1;
    setGlobalLoading(false);
    setGlobalResults([]);
    setGlobalError(null);
    setSearchedTerm("");
  }, [connected, saveGuid]);

  // Outside click dismissal
  useEffect(() => {
    if (!open) return;
    const onMouseDown = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onMouseDown);
    return () => document.removeEventListener("mousedown", onMouseDown);
  }, [open]);

  // Debounced live FM27 global search when user types >= 2 characters
  useEffect(() => {
    const trimmed = query.trim();
    if (!open || !connected || trimmed.length < 2) {
      seqRef.current += 1;
      setGlobalLoading(false);
      if (trimmed.length < 2) {
        setGlobalResults([]);
        setGlobalError(null);
        setSearchedTerm("");
      }
      return;
    }

    const seq = ++seqRef.current;
    setGlobalLoading(true);
    setGlobalError(null);

    const timer = window.setTimeout(async () => {
      try {
        const res = await onGlobalSearch(trimmed);
        if (!mountedRef.current || seqRef.current !== seq) return;
        setGlobalResults(Array.isArray(res) ? res : []);
        setSearchedTerm(trimmed);
      } catch (err) {
        if (!mountedRef.current || seqRef.current !== seq) return;
        setGlobalResults([]);
        setSearchedTerm(trimmed);
        setGlobalError(
          err instanceof Error ? err.message : "Không thể tìm trong FM27"
        );
      } finally {
        if (mountedRef.current && seqRef.current === seq) {
          setGlobalLoading(false);
        }
      }
    }, 260);

    return () => {
      window.clearTimeout(timer);
    };
  }, [open, query, connected, onGlobalSearch]);

  const closeAndReset = useCallback(() => {
    setOpen(false);
    setQuery("");
    setCursor(0);
    inputRef.current?.blur();
  }, []);

  const items = useMemo<QuickItem[]>(() => {
    const trimmed = query.trim();
    const out: QuickItem[] = [];
    const seenUids = new Set<number>();
    const seenRefKeys = new Set<string>();

    // 1. Instant local Squad matches (shown even on empty query for 1-click player switching!)
    if (scope === "all" || scope === "person") {
      const sortedSquad = [...squad].sort((a, b) => (b.ca || 0) - (a.ca || 0));
      const matchedSquad = trimmed
        ? sortedSquad.filter((p) =>
            matchesQuery(
              trimmed,
              `${p.name} ${p.position || ""} ${p.uid || ""}`
            )
          )
        : sortedSquad;

      const squadCap = trimmed ? 8 : 12;
      for (const p of matchedSquad.slice(0, squadCap)) {
        if (p.uid > 0) seenUids.add(p.uid);
        if (p.refKey) seenRefKeys.add(p.refKey);
        const paInfo = formatPotentialBadge(p.pa);
        const isCurrent = Boolean(
          (currentRefKey && p.refKey === currentRefKey) ||
            (currentUid && currentUid > 0 && p.uid === currentUid)
        );
        const ageNum = typeof p.age === "number" ? p.age : 0;
        out.push({
          id: `sq_${p.refKey || p.uid}`,
          section: "squad",
          title: p.name,
          subtitle: `${p.position || "Cầu thủ"}${
            ageNum > 0 ? ` · ${ageNum} tuổi` : ""
          }`,
          badge: p.ca > 0 ? `CA ${p.ca}` : undefined,
          badge2: paInfo.label ? `PA ${paInfo.label}` : undefined,
          isCurrent,
          avatar: {
            uid: p.uid > 0 ? p.uid : undefined,
            refKey: p.refKey,
            name: p.name,
            kind: "person",
          },
          run: () => onOpenPlayer(p),
        });
      }
    }

    // 2. Live Global FM27 Database results (deduplicated against Squad)
    if (trimmed.length >= 2 && globalResults.length > 0) {
      let addedGlobal = 0;
      for (const r of globalResults) {
        if (addedGlobal >= 20) break;
        if (!matchesScope(r.kind, scope)) continue;
        if (r.kind === "person" && r.uid > 0 && seenUids.has(r.uid)) continue;
        if (r.refKey && seenRefKeys.has(r.refKey)) continue;
        if (r.refKey) seenRefKeys.add(r.refKey);
        if (r.uid > 0) seenUids.add(r.uid);

        const isCurrent = Boolean(
          (currentRefKey && r.refKey === currentRefKey) ||
            (currentUid && currentUid > 0 && r.uid === currentUid)
        );
        out.push({
          id: `gl_${r.kind}_${r.refKey || r.uid}`,
          section: "global",
          title: r.name,
          subtitle: `${getKindTag(r.kind, r.category)}${
            r.uid > 0 ? ` · UID #${r.uid}` : ""
          }`,
          kindTag: getKindTag(r.kind, r.category),
          isCurrent,
          avatar: {
            uid: r.uid > 0 ? r.uid : undefined,
            refKey: r.refKey,
            name: r.name,
            kind: mapKindToImage(r.kind, r.category),
          },
          run: () => onOpenEntity(r.refKey, r.kind, r.name, r.uid),
        });
        addedGlobal++;
      }
    }

    return out;
  }, [
    query,
    scope,
    squad,
    globalResults,
    currentRefKey,
    currentUid,
    onOpenPlayer,
    onOpenEntity,
  ]);

  // Keep keyboard cursor in bounds
  useEffect(() => {
    setCursor((prev) => {
      if (items.length === 0) return 0;
      return Math.min(prev, items.length - 1);
    });
  }, [items.length]);

  useEffect(() => {
    if (!open || items.length === 0) return;
    const el = itemRefs.current[cursor];
    if (el && typeof el.scrollIntoView === "function") {
      el.scrollIntoView({ block: "nearest" });
    }
  }, [cursor, open, items.length]);

  const handleSelectItem = useCallback(
    (item: QuickItem) => {
      const opened = item.run();
      if (opened !== false) {
        closeAndReset();
      }
    },
    [closeAndReset]
  );

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (e.key === "Escape") {
      e.preventDefault();
      if (query) {
        setQuery("");
        setCursor(0);
      } else {
        setOpen(false);
        inputRef.current?.blur();
      }
      return;
    }
    if (!open) {
      if (e.key === "ArrowDown" || e.key === "Enter") {
        setOpen(true);
      }
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (items.length > 0) setCursor((c) => (c + 1) % items.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (items.length > 0)
        setCursor((c) => (c - 1 + items.length) % items.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      const target = items[cursor];
      if (target) handleSelectItem(target);
    }
  };

  const trimmed = query.trim();
  const squadItems = items.filter((i) => i.section === "squad");
  const globalItems = items.filter((i) => i.section === "global");

  return (
    <div
      ref={containerRef}
      data-tauri-drag-region="false"
      className="relative w-full max-w-[300px] lg:max-w-[360px] xl:max-w-[400px]"
    >
      {/* Slim Borderless Titlebar Search Input */}
      <div
        className={`h-7 rounded-lg flex items-center gap-1.5 px-2.5 transition-colors ${
          open
            ? "surface-elevated"
            : "surface-well hover:bg-[var(--bg-elevated)]"
        }`}
      >
        {globalLoading ? (
          <Loader2 className="w-3.5 h-3.5 text-accent animate-spin shrink-0" />
        ) : (
          <Search
            className={`w-3.5 h-3.5 shrink-0 transition-colors ${
              open ? "text-accent" : "ink-muted"
            }`}
          />
        )}
        <input
          ref={inputRef}
          type="text"
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setCursor(0);
            if (!open) setOpen(true);
          }}
          onKeyDown={handleKeyDown}
          placeholder="Tìm nhanh cầu thủ, HLV, CLB..."
          aria-label="Tìm nhanh cầu thủ, HLV, CLB để mở trong Trình sửa"
          className="flex-1 min-w-0 bg-transparent text-[11.5px] font-medium ink-primary placeholder:text-[var(--ink-muted)] outline-none"
        />
        {query ? (
          <button
            type="button"
            onClick={() => {
              setQuery("");
              setCursor(0);
              inputRef.current?.focus();
            }}
            aria-label="Xóa từ khóa tìm kiếm"
            className="w-4 h-4 rounded-full flex items-center justify-center ink-muted hover:text-[var(--ink-primary)] hover:bg-[var(--bg-row-hover)] transition cursor-pointer shrink-0"
          >
            <X className="w-3 h-3" />
          </button>
        ) : (
          <span className="text-[10px] font-semibold ink-muted shrink-0 hidden sm:inline tabular-nums">
            {squad.length > 0 ? `${squad.length} ĐH` : ""}
          </span>
        )}
      </div>

      {/* Floating Frosted-Glass Quick Switcher Dropdown */}
      {open && (
        <div
          role="listbox"
          aria-label="Kết quả tìm kiếm nhanh"
          className="surface-modal absolute left-1/2 -translate-x-1/2 top-8.5 z-50 w-[420px] max-w-[calc(100vw-2rem)] rounded-2xl p-2 animate-enter"
        >
          {/* Compact Scope Filter Strip */}
          <div className="px-1 pb-1.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1">
              {(
                [
                  { id: "all", label: "Tất cả", icon: Globe },
                  { id: "person", label: "Cầu thủ / HLV", icon: User },
                  { id: "club", label: "CLB", icon: Building2 },
                ] as const
              ).map((s) => {
                const Icon = s.icon;
                const active = scope === s.id;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => {
                      setScope(s.id);
                      setCursor(0);
                    }}
                    className={`h-6 px-2 rounded-lg text-[10.5px] font-semibold inline-flex items-center gap-1 transition cursor-pointer ${
                      active
                        ? "bg-accent-soft text-accent"
                        : "surface-well ink-secondary hover:text-[var(--ink-primary)]"
                    }`}
                  >
                    <Icon className="w-3 h-3" />
                    <span>{s.label}</span>
                  </button>
                );
              })}
            </div>

            <span className="text-[10px] ink-muted tabular-nums shrink-0">
              {globalLoading
                ? "Đang tìm FM27..."
                : trimmed.length >= 2 && searchedTerm === trimmed
                ? `${items.length} kết quả`
                : "Chọn để mở ngay"}
            </span>
          </div>

          {/* Results List */}
          <div className="max-h-[380px] overflow-y-auto space-y-0.5 pr-0.5">
            {squadItems.length > 0 && (
              <>
                <div className="px-2 pt-1 pb-0.5 flex items-center justify-between text-[9.5px] font-bold uppercase tracking-wider ink-muted">
                  <span className="inline-flex items-center gap-1">
                    <Users className="w-3 h-3" />
                    {trimmed ? "Đội hình của bạn" : "Chuyển nhanh cầu thủ đội nhà"}
                  </span>
                  <span className="tabular-nums">{squadItems.length}</span>
                </div>
                {squadItems.map((item) => {
                  const idx = items.indexOf(item);
                  const active = idx === cursor;
                  return (
                    <button
                      key={item.id}
                      ref={(el) => {
                        itemRefs.current[idx] = el;
                      }}
                      type="button"
                      role="option"
                      aria-selected={active}
                      onMouseEnter={() => setCursor(idx)}
                      onClick={() => handleSelectItem(item)}
                      className={`w-full text-left px-2 py-1.5 rounded-xl transition cursor-pointer flex items-center gap-2.5 ${
                        active ? "bg-accent-soft" : "row-interactive"
                      }`}
                    >
                      <GameAvatar
                        uid={item.avatar.uid}
                        refKey={item.avatar.refKey}
                        name={item.avatar.name}
                        kind={item.avatar.kind}
                        size="xs"
                        dark={dark}
                        enabled={connected}
                      />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            className={`text-[12px] font-semibold truncate ${
                              active ? "text-accent" : "ink-primary"
                            }`}
                          >
                            {item.title}
                          </span>
                          {item.isCurrent && (
                            <span className="px-1.5 py-0.5 rounded-full bg-accent-soft text-accent text-[9px] font-bold leading-none shrink-0">
                              Đang mở
                            </span>
                          )}
                        </div>
                        <div className="text-[10.5px] ink-muted truncate">
                          {item.subtitle}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {item.badge && (
                          <span className="surface-elevated px-1.5 py-0.5 rounded-md text-[10px] font-bold tabular-nums ink-primary">
                            {item.badge}
                          </span>
                        )}
                        {item.badge2 && (
                          <span
                            className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold tabular-nums ${
                              dark
                                ? "bg-emerald-500/15 text-emerald-300"
                                : "bg-emerald-500/14 text-emerald-700"
                            }`}
                          >
                            {item.badge2}
                          </span>
                        )}
                        {active && (
                          <CornerDownLeft className="w-3 h-3 text-accent ml-0.5" />
                        )}
                      </div>
                    </button>
                  );
                })}
              </>
            )}

            {globalItems.length > 0 && (
              <>
                <div className="px-2 pt-2 pb-0.5 flex items-center justify-between text-[9.5px] font-bold uppercase tracking-wider ink-muted">
                  <span className="inline-flex items-center gap-1">
                    <Globe className="w-3 h-3" />
                    Cơ sở dữ liệu FM27 toàn cầu
                  </span>
                  <span className="tabular-nums">{globalItems.length}</span>
                </div>
                {globalItems.map((item) => {
                  const idx = items.indexOf(item);
                  const active = idx === cursor;
                  return (
                    <button
                      key={item.id}
                      ref={(el) => {
                        itemRefs.current[idx] = el;
                      }}
                      type="button"
                      role="option"
                      aria-selected={active}
                      onMouseEnter={() => setCursor(idx)}
                      onClick={() => handleSelectItem(item)}
                      className={`w-full text-left px-2 py-1.5 rounded-xl transition cursor-pointer flex items-center gap-2.5 ${
                        active ? "bg-accent-soft" : "row-interactive"
                      }`}
                    >
                      <GameAvatar
                        uid={item.avatar.uid}
                        refKey={item.avatar.refKey}
                        name={item.avatar.name}
                        kind={item.avatar.kind}
                        size="xs"
                        dark={dark}
                        enabled={connected}
                      />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            className={`text-[12px] font-semibold truncate ${
                              active ? "text-accent" : "ink-primary"
                            }`}
                          >
                            {item.title}
                          </span>
                          {item.isCurrent && (
                            <span className="px-1.5 py-0.5 rounded-full bg-accent-soft text-accent text-[9px] font-bold leading-none shrink-0">
                              Đang mở
                            </span>
                          )}
                        </div>
                        <div className="text-[10.5px] ink-muted truncate">
                          {item.subtitle}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {item.kindTag && (
                          <span className="surface-elevated px-1.5 py-0.5 rounded-md text-[10px] font-semibold ink-secondary inline-flex items-center gap-1">
                            {item.avatar.kind === "competition" && (
                              <Trophy className="w-2.5 h-2.5" />
                            )}
                            {item.kindTag}
                          </span>
                        )}
                        {active && (
                          <CornerDownLeft className="w-3 h-3 text-accent ml-0.5" />
                        )}
                      </div>
                    </button>
                  );
                })}
              </>
            )}

            {/* Empty / Loading / Error States */}
            {items.length === 0 && !globalLoading && (
              <div className="py-7 px-4 text-center">
                {globalError ? (
                  <div className="text-[11.5px] text-rose-400 font-medium">
                    {globalError}
                  </div>
                ) : !connected ? (
                  <div className="text-[11.5px] ink-muted">
                    Kết nối FM27 đang chạy để tìm toàn bộ cơ sở dữ liệu cầu thủ, HLV và CLB.
                  </div>
                ) : trimmed.length < 2 ? (
                  <div className="text-[11.5px] ink-muted">
                    Nhập ít nhất 2 ký tự (vd: <span className="ink-primary font-semibold">Haaland</span>, <span className="ink-primary font-semibold">Yamal</span>, <span className="ink-primary font-semibold">Pedri</span>) để tìm toàn cầu.
                  </div>
                ) : (
                  <div className="text-[11.5px] ink-muted">
                    Không tìm thấy kết quả cho &ldquo;{trimmed}&rdquo;.
                  </div>
                )}
              </div>
            )}

            {globalLoading && items.length === 0 && (
              <div className="py-7 px-4 flex items-center justify-center gap-2 text-[11.5px] ink-muted">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-accent" />
                <span>Đang tìm &ldquo;{trimmed}&rdquo; trong FM27...</span>
              </div>
            )}
          </div>

          {/* Crisp Keyboard Footer Hint */}
          <div className="px-2 pt-1.5 mt-1 flex items-center justify-between text-[10px] ink-muted">
            <span>↑↓ di chuyển · Enter mở vào Trình sửa · Esc đóng</span>
            {trimmed.length === 1 && connected && (
              <span className="text-accent font-medium">
                Gõ thêm 1 ký tự để tìm toàn cầu
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
