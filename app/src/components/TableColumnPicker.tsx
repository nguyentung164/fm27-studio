import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Columns3, Eye, Minimize2, RotateCcw } from "lucide-react";

export interface TableColumnDef<K extends string = string> {
  id: K;
  label: string;
  shortLabel?: string;
  group: "core" | "extra";
  defaultVisible: boolean;
  minimal?: boolean;
  locked?: boolean;
}

export function usePersistedColumns<K extends string>(
  storageKey: string,
  defs: readonly TableColumnDef<K>[]
) {
  const validIds = useMemo(() => new Set<string>(defs.map((d) => d.id)), [defs]);
  const lockedIds = useMemo(
    () => defs.filter((d) => d.locked).map((d) => d.id),
    [defs]
  );
  const defaultIds = useMemo(
    () => defs.filter((d) => d.defaultVisible || d.locked).map((d) => d.id),
    [defs]
  );
  const minimalIds = useMemo(
    () => defs.filter((d) => d.minimal || d.locked).map((d) => d.id),
    [defs]
  );
  const allIds = useMemo(() => defs.map((d) => d.id), [defs]);

  const readInitial = useCallback((): K[] => {
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (raw) {
        const parsed: unknown = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          const filtered = parsed.filter(
            (x): x is K => typeof x === "string" && validIds.has(x)
          );
          const merged = new Set<K>(filtered);
          for (const lid of lockedIds) merged.add(lid);
          if (merged.size > 0) return Array.from(merged);
        }
      }
    } catch {
      // ignore storage errors
    }
    return defaultIds;
  }, [storageKey, validIds, lockedIds, defaultIds]);

  const [visibleIds, setVisibleIds] = useState<K[]>(readInitial);

  // Reload if storageKey changes (e.g. switching between Person / Club / Competition tables)
  const prevKeyRef = useRef(storageKey);
  useEffect(() => {
    if (prevKeyRef.current !== storageKey) {
      prevKeyRef.current = storageKey;
      setVisibleIds(readInitial());
    }
  }, [storageKey, readInitial]);

  const persist = useCallback(
    (next: K[]) => {
      const merged = new Set<K>(next.filter((id) => validIds.has(id)));
      for (const lid of lockedIds) merged.add(lid);
      const arr = Array.from(merged);
      setVisibleIds(arr);
      try {
        window.localStorage.setItem(storageKey, JSON.stringify(arr));
      } catch {
        // ignore quota errors
      }
    },
    [storageKey, validIds, lockedIds]
  );

  const visibleSet = useMemo(() => new Set<K>(visibleIds), [visibleIds]);

  const toggleColumn = useCallback(
    (id: K) => {
      const def = defs.find((d) => d.id === id);
      if (!def || def.locked) return;
      if (visibleSet.has(id)) {
        const next = visibleIds.filter((x) => x !== id);
        if (next.length === 0) return;
        persist(next);
      } else {
        persist([...visibleIds, id]);
      }
    },
    [defs, visibleSet, visibleIds, persist]
  );

  const setDefaults = useCallback(() => persist(defaultIds), [persist, defaultIds]);
  const showAll = useCallback(() => persist(allIds), [persist, allIds]);
  const setMinimal = useCallback(
    () => persist(minimalIds.length > 0 ? minimalIds : defaultIds),
    [persist, minimalIds, defaultIds]
  );

  const toggleableDefs = useMemo(() => defs.filter((d) => !d.locked), [defs]);
  const visibleToggleableCount = useMemo(
    () => toggleableDefs.filter((d) => visibleSet.has(d.id)).length,
    [toggleableDefs, visibleSet]
  );

  return {
    visibleSet,
    toggleColumn,
    setDefaults,
    showAll,
    setMinimal,
    visibleCount: visibleToggleableCount,
    totalCount: toggleableDefs.length,
  };
}

/**
 * Parse a numeric currency or range string like "£44M - £73M", "£1.2M – £1.9M",
 * "£850K", "£120,000" into a sortable numeric midpoint. Returns -1 if unparseable.
 */
export function parseMoneyRangeSortValue(raw?: string | number | null): number {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : -1;
  if (!raw) return -1;
  const text = String(raw).trim();
  if (!text) return -1;

  const matches = text.match(/(\d+(?:[.,]\d+)?)\s*([kmbKMB])?/g);
  if (!matches || matches.length === 0) return -1;

  const nums: number[] = [];
  for (const token of matches) {
    const m = token.match(/^(\d+(?:[.,]\d+)?)\s*([kmbKMB])?$/);
    if (!m) continue;
    const suffix = (m[2] || "").toUpperCase();
    // Handle thousands commas ("120,000") vs decimal dots ("1.2M")
    const numStr =
      !suffix && m[1].includes(",") && !m[1].includes(".")
        ? m[1].replace(/,/g, "")
        : m[1].replace(/,/g, ".");
    const base = parseFloat(numStr);
    if (!Number.isFinite(base)) continue;
    const mult =
      suffix === "B" ? 1_000_000_000 : suffix === "M" ? 1_000_000 : suffix === "K" ? 1_000 : 1;
    nums.push(base * mult);
  }
  if (nums.length === 0) return -1;
  if (nums.length === 1) return nums[0];
  return (nums[0] + nums[nums.length - 1]) / 2;
}

/** Parse weekly wage (number or formatted string like "£142K/w") into a numeric value. */
export function parseWageSortValue(raw?: string | number | null): number {
  if (typeof raw === "number") return Number.isFinite(raw) && raw > 0 ? raw : -1;
  return parseMoneyRangeSortValue(raw);
}

/** Parse contract expiry date ("2030-06-30" or "30/06/2030" or "30/6/2030") into timestamp ms. */
export function parseContractExpirySortValue(raw?: string | null): number {
  if (!raw) return 0;
  const s = raw.trim();
  if (!s) return 0;

  // ISO YYYY-MM-DD
  const iso = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (iso) {
    const t = Date.UTC(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
    return Number.isFinite(t) ? t : 0;
  }

  // DD/MM/YYYY
  const dmy = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/);
  if (dmy) {
    const t = Date.UTC(Number(dmy[3]), Number(dmy[2]) - 1, Number(dmy[1]));
    return Number.isFinite(t) ? t : 0;
  }

  const parsed = Date.parse(s);
  return Number.isFinite(parsed) ? parsed : 0;
}

interface PopoverCoords {
  top?: number;
  bottom?: number;
  right: number;
  maxHeight: number;
}

export interface TableColumnPickerProps<K extends string = string> {
  columns: readonly TableColumnDef<K>[];
  visibleSet: Set<K>;
  onToggle: (id: K) => void;
  onResetDefaults: () => void;
  onShowAll: () => void;
  onSetMinimal?: () => void;
  visibleCount: number;
  totalCount: number;
  dark: boolean;
  compact?: boolean;
}

export function TableColumnPicker<K extends string = string>({
  columns,
  visibleSet,
  onToggle,
  onResetDefaults,
  onShowAll,
  onSetMinimal,
  visibleCount,
  totalCount,
  dark,
  compact = false,
}: TableColumnPickerProps<K>) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<PopoverCoords | null>(null);
  const [portalAccent, setPortalAccent] = useState<string | undefined>(undefined);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  const coreCols = useMemo(
    () => columns.filter((c) => !c.locked && c.group === "core"),
    [columns]
  );
  const extraCols = useMemo(
    () => columns.filter((c) => !c.locked && c.group === "extra"),
    [columns]
  );

  const openPopover = useCallback(() => {
    const btn = triggerRef.current;
    if (!btn) return;
    const accentHost = btn.closest("[data-accent]");
    setPortalAccent(accentHost?.getAttribute("data-accent") || undefined);
    const rect = btn.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const menuW = 340;
    const right = Math.max(12, Math.min(vw - menuW - 12, vw - rect.right));
    const spaceBelow = vh - rect.bottom - 14;
    const spaceAbove = rect.top - 56;
    if (spaceBelow >= 260 || spaceBelow >= spaceAbove) {
      setCoords({
        top: Math.min(vh - 140, rect.bottom + 6),
        right,
        maxHeight: Math.max(180, Math.min(420, Math.floor(spaceBelow))),
      });
    } else {
      setCoords({
        bottom: Math.max(12, vh - rect.top + 6),
        right,
        maxHeight: Math.max(180, Math.min(420, Math.floor(spaceAbove))),
      });
    }
    setOpen(true);
  }, []);

  const toggleOpen = () => {
    if (open) {
      setOpen(false);
    } else {
      openPopover();
    }
  };

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target)) return;
      if (popoverRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    const onResize = () => setOpen(false);
    const onScroll = (e: Event) => {
      if (
        popoverRef.current &&
        e.target instanceof Node &&
        popoverRef.current.contains(e.target)
      ) {
        return;
      }
      setOpen(false);
    };

    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", onResize);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [open]);

  if (totalCount === 0) return null;

  const renderCheckRow = (col: TableColumnDef<K>) => {
    const active = visibleSet.has(col.id);
    return (
      <button
        key={col.id}
        type="button"
        onClick={() => onToggle(col.id)}
        className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-left text-[11.5px] font-medium transition cursor-pointer ${
          active
            ? "surface-card ink-primary"
            : "ink-secondary hover:bg-[var(--bg-row-hover)] hover:ink-primary"
        }`}
      >
        <span className="truncate">{col.label}</span>
        <span
          className={`w-4 h-4 rounded-[5px] flex items-center justify-center shrink-0 transition ${
            active ? "bg-accent" : "surface-well"
          }`}
        >
          {active && <Check className="w-3 h-3 stroke-[2.6]" />}
        </span>
      </button>
    );
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={toggleOpen}
        title="Ẩn / hiện và thêm cột dữ liệu vào bảng"
        className={`btn-tonal inline-flex items-center gap-1.5 rounded-lg font-semibold transition cursor-pointer whitespace-nowrap shrink-0 ${
          compact ? "h-7.5 px-2.5 text-[11.5px]" : "h-8 px-2.5 text-[11.5px]"
        } ${open ? "bg-accent-soft text-accent" : ""}`}
      >
        <Columns3 className="w-3.5 h-3.5 text-accent shrink-0" />
        <span>Cột</span>
        <span className="font-mono-code text-[10.5px] tabular-nums opacity-80">
          {visibleCount}/{totalCount}
        </span>
        <ChevronDown
          className={`w-3 h-3 ink-muted transition-transform ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>

      {open &&
        coords &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={popoverRef}
            data-accent={portalAccent}
            className={`${dark ? "dark" : ""} fixed z-[120] w-[340px] surface-elevated rounded-xl p-2.5 shadow-[var(--shadow-float)] flex flex-col gap-2 animate-enter`}
            style={{
              top: coords.top,
              bottom: coords.bottom,
              right: coords.right,
              maxHeight: coords.maxHeight,
            }}
          >
            {/* Header + Quick Presets */}
            <div className="flex items-center justify-between gap-2 px-1">
              <div className="text-[11px] font-bold uppercase tracking-wider ink-secondary whitespace-nowrap">
                Cột ({visibleCount}/{totalCount})
              </div>
              <div className="flex items-center gap-1 shrink-0">
                {onSetMinimal && (
                  <button
                    type="button"
                    onClick={onSetMinimal}
                    title="Chỉ giữ các cột tối giản"
                    className="btn-ghost h-6 px-2 rounded-md text-[10.5px] font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                  >
                    <Minimize2 className="w-2.5 h-2.5 shrink-0" />
                    Gọn
                  </button>
                )}
                <button
                  type="button"
                  onClick={onShowAll}
                  title="Hiện toàn bộ cột dữ liệu"
                  className="btn-ghost h-6 px-2 rounded-md text-[10.5px] font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <Eye className="w-2.5 h-2.5 shrink-0" />
                  Tất cả
                </button>
                <button
                  type="button"
                  onClick={onResetDefaults}
                  title="Khôi phục cột mặc định"
                  className="btn-ghost h-6 px-2 rounded-md text-[10.5px] font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="w-2.5 h-2.5 shrink-0" />
                  Mặc định
                </button>
              </div>
            </div>

            {/* Scrollable Column Toggles */}
            <div className="overflow-y-auto pr-0.5 space-y-2.5 flex-1 min-h-0">
              {coreCols.length > 0 && (
                <div className="space-y-1">
                  <div className="px-1 text-[10px] font-bold uppercase tracking-wider ink-muted">
                    Cột cơ bản
                  </div>
                  <div className="grid grid-cols-2 gap-1">
                    {coreCols.map(renderCheckRow)}
                  </div>
                </div>
              )}

              {extraCols.length > 0 && (
                <div className="space-y-1">
                  <div className="px-1 text-[10px] font-bold uppercase tracking-wider text-accent">
                    Dữ liệu mở rộng
                  </div>
                  <div className="grid grid-cols-2 gap-1">
                    {extraCols.map(renderCheckRow)}
                  </div>
                </div>
              )}
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
