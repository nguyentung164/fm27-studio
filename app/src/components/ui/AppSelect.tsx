import React, {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Loader2, Search } from "lucide-react";
import { matchesQuery, normalizeSearch } from "../../utils/text";

/**
 * App-styled replacement for the native `<select>` element.
 *
 * The native popup is drawn by the OS/Chromium (white border, grey highlight)
 * and ignores the app's dark theme. AppSelect renders its own listbox in a
 * portal (position: fixed) so it is never clipped by `overflow-hidden`
 * parents and matches the rest of the UI.
 */

export interface AppSelectOption {
  value: string;
  label: React.ReactNode;
  disabled?: boolean;
  /** Options sharing the same `group` are rendered under a muted header (like `<optgroup>`). */
  group?: string;
  /** Plain text used for search & type-ahead when `label` is not a string. */
  searchText?: string;
  /** Optional node shown in the trigger instead of `label` when this option is selected. */
  triggerLabel?: React.ReactNode;
  /** Optional leading icon rendered in the option row. */
  icon?: React.ReactNode;
  /** Optional muted secondary text rendered at the right of the option row. */
  hint?: React.ReactNode;
  title?: string;
}

export interface AppSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: ReadonlyArray<AppSelectOption>;
  placeholder?: React.ReactNode;
  disabled?: boolean;
  /**
   * Trigger styling. When provided it REPLACES the default trigger look
   * (surface-well, height, padding, font size), so the old `<select>`
   * className can be passed as-is to keep layouts stable.
   */
  className?: string;
  title?: string;
  "aria-label"?: string;
  id?: string;
  size?: "sm" | "md";
  /** Leading icon inside the trigger. */
  icon?: React.ReactNode;
  /** Filter input at the top of the popup. Defaults to `options.length > 15`. */
  searchable?: boolean;
  searchPlaceholder?: string;
  /** Fixed popup width in px (still at least the trigger width). */
  menuWidth?: number;
  /** Horizontal alignment of the popup relative to the trigger. */
  align?: "start" | "end";
  /** Called whenever the popup opens (e.g. to lazy-load options). */
  onOpen?: () => void;
  /** Message shown when there are no (matching) options. */
  emptyText?: React.ReactNode;
  /** Hide the chevron in the trigger. */
  hideChevron?: boolean;
  /** Show a subtle loading spinner in the trigger and popup when options are fetching lazily. */
  loading?: boolean;
  /**
   * Keydown on the trigger while the popup is CLOSED (e.g. Enter-to-submit).
   * Call `e.preventDefault()` to suppress the default open behaviour.
   */
  onKeyDown?: (e: React.KeyboardEvent<HTMLButtonElement>) => void;
}

const MAX_MENU_HEIGHT = 320;
const VIEWPORT_MARGIN = 8;
const GAP = 4;

function optionText(opt: AppSelectOption): string {
  if (opt.searchText != null) return opt.searchText;
  if (typeof opt.label === "string" || typeof opt.label === "number") return String(opt.label);
  return opt.value;
}

interface MenuPosition {
  left: number;
  top?: number;
  bottom?: number;
  minWidth: number;
  width?: number;
  maxHeight: number;
}

export const AppSelect: React.FC<AppSelectProps> = ({
  value,
  onChange,
  options,
  placeholder,
  disabled = false,
  className,
  title,
  "aria-label": ariaLabel,
  id,
  size = "md",
  icon,
  searchable,
  searchPlaceholder = "Tìm...",
  menuWidth,
  align = "start",
  onOpen,
  emptyText = "Không có lựa chọn phù hợp",
  hideChevron = false,
  loading = false,
  onKeyDown,
}) => {
  const reactId = useId();
  const listboxId = `${reactId}-listbox`;
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const typeaheadRef = useRef<{ buffer: string; timer: number | null }>({ buffer: "", timer: null });
  const skipActiveResetRef = useRef(false);
  const flipUpRef = useRef<boolean | null>(null);

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(-1);
  const [position, setPosition] = useState<MenuPosition | null>(null);

  const isSearchable = searchable ?? options.length > 15;

  const visibleOptions = useMemo(() => {
    if (!isSearchable || !query.trim()) return options;
    return options.filter((opt) => matchesQuery(optionText(opt), query));
  }, [options, isSearchable, query]);

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value),
    [options, value]
  );

  const isEnabled = useCallback(
    (idx: number) => idx >= 0 && idx < visibleOptions.length && !visibleOptions[idx].disabled,
    [visibleOptions]
  );

  const firstEnabled = useCallback(
    (from: number, step: 1 | -1) => {
      for (let i = from; i >= 0 && i < visibleOptions.length; i += step) {
        if (!visibleOptions[i].disabled) return i;
      }
      return -1;
    },
    [visibleOptions]
  );

  const close = useCallback((focusTrigger = true) => {
    setOpen(false);
    setQuery("");
    if (focusTrigger) {
      triggerRef.current?.focus({ preventScroll: true });
    }
  }, []);

  const openMenu = useCallback(() => {
    if (disabled) return;
    setOpen(true);
    onOpen?.();
  }, [disabled, onOpen]);

  // Reset the active option whenever the popup opens or the filter changes.
  useEffect(() => {
    if (!open) return;
    if (skipActiveResetRef.current) {
      skipActiveResetRef.current = false;
      return;
    }
    const selectedIdx = visibleOptions.findIndex((opt) => opt.value === value);
    setActiveIndex(
      selectedIdx >= 0 && !visibleOptions[selectedIdx].disabled ? selectedIdx : firstEnabled(0, 1)
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, query]);

  const computePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const vh = window.innerHeight;
    const vw = window.innerWidth;
    const spaceBelow = vh - rect.bottom - GAP - VIEWPORT_MARGIN;
    const spaceAbove = rect.top - GAP - VIEWPORT_MARGIN;
    const wanted = Math.min(MAX_MENU_HEIGHT, menuRef.current?.scrollHeight ?? MAX_MENU_HEIGHT);
    // Decide the direction once per opening so filtering doesn't make the popup jump.
    if (flipUpRef.current === null) {
      flipUpRef.current = spaceBelow < wanted && spaceAbove > spaceBelow;
    }
    const flipUp = flipUpRef.current;
    const maxHeight = Math.max(120, Math.min(MAX_MENU_HEIGHT, flipUp ? spaceAbove : spaceBelow));
    const minWidth = rect.width;
    const width = menuWidth ? Math.max(menuWidth, rect.width) : undefined;
    const measuredWidth = width ?? menuRef.current?.offsetWidth ?? rect.width;
    let left = align === "end" ? rect.right - measuredWidth : rect.left;
    left = Math.min(left, vw - measuredWidth - VIEWPORT_MARGIN);
    left = Math.max(VIEWPORT_MARGIN, left);
    setPosition({
      left,
      top: flipUp ? undefined : rect.bottom + GAP,
      bottom: flipUp ? vh - rect.top + GAP : undefined,
      minWidth,
      width,
      maxHeight,
    });
  }, [align, menuWidth]);

  // Initial placement before paint, then a second pass once the menu is measured.
  useLayoutEffect(() => {
    if (!open) {
      flipUpRef.current = null;
      setPosition(null);
      return;
    }
    computePosition();
    const raf = requestAnimationFrame(computePosition);
    return () => cancelAnimationFrame(raf);
  }, [open, computePosition, visibleOptions.length]);

  // Focus the search field (if any) and scroll the active option into view on open.
  useEffect(() => {
    if (!open) return;
    const raf = requestAnimationFrame(() => {
      if (isSearchable) searchRef.current?.focus({ preventScroll: true });
      const list = listRef.current;
      const selected = list?.querySelector<HTMLElement>('[aria-selected="true"]');
      selected?.scrollIntoView({ block: "nearest" });
    });
    return () => cancelAnimationFrame(raf);
  }, [open, isSearchable]);

  // Keep the keyboard-active option visible.
  useEffect(() => {
    if (!open || activeIndex < 0) return;
    const el = listRef.current?.querySelector<HTMLElement>(`[data-index="${activeIndex}"]`);
    el?.scrollIntoView({ block: "nearest" });
  }, [open, activeIndex]);

  // Outside click, Esc (captured so parent modals don't close), ancestor scroll & resize.
  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      close(false);
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        close();
      }
    };
    const handleScroll = (e: Event) => {
      const target = e.target as Node | null;
      if (target && menuRef.current?.contains(target)) return;
      close(false);
    };
    const handleResize = () => close(false);
    document.addEventListener("mousedown", handlePointerDown, true);
    window.addEventListener("keydown", handleKeyDown, true);
    window.addEventListener("scroll", handleScroll, true);
    window.addEventListener("resize", handleResize);
    window.addEventListener("blur", handleResize);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown, true);
      window.removeEventListener("keydown", handleKeyDown, true);
      window.removeEventListener("scroll", handleScroll, true);
      window.removeEventListener("resize", handleResize);
      window.removeEventListener("blur", handleResize);
    };
  }, [open, close]);

  useEffect(
    () => () => {
      const t = typeaheadRef.current.timer;
      if (t != null) window.clearTimeout(t);
    },
    []
  );

  const commit = (idx: number) => {
    if (!isEnabled(idx)) return;
    const next = visibleOptions[idx].value;
    close();
    if (next !== value) onChange(next);
  };

  const moveActive = (key: string) => {
    if (visibleOptions.length === 0) return;
    let next = activeIndex;
    if (key === "Home") next = firstEnabled(0, 1);
    else if (key === "End") next = firstEnabled(visibleOptions.length - 1, -1);
    else if (key === "ArrowDown") {
      const n = firstEnabled(activeIndex + 1, 1);
      next = n >= 0 ? n : activeIndex;
    } else if (key === "ArrowUp") {
      const n = activeIndex <= 0 ? -1 : firstEnabled(activeIndex - 1, -1);
      next = n >= 0 ? n : activeIndex;
    } else if (key === "PageDown") {
      const n = firstEnabled(Math.min(visibleOptions.length - 1, activeIndex + 8), 1);
      next = n >= 0 ? n : firstEnabled(visibleOptions.length - 1, -1);
    } else if (key === "PageUp") {
      const n = firstEnabled(Math.max(0, activeIndex - 8), -1);
      next = n >= 0 ? n : firstEnabled(0, 1);
    }
    if (next >= 0) setActiveIndex(next);
  };

  const typeahead = (char: string) => {
    const state = typeaheadRef.current;
    if (state.timer != null) window.clearTimeout(state.timer);
    state.buffer += normalizeSearch(char);
    state.timer = window.setTimeout(() => {
      state.buffer = "";
      state.timer = null;
    }, 700);
    const buffer = state.buffer;
    const total = visibleOptions.length;
    if (total === 0) return;
    const current = open ? activeIndex : visibleOptions.findIndex((opt) => opt.value === value);
    // Repeated single letter cycles through matches; otherwise search from current.
    const start = buffer.length === 1 ? current + 1 : Math.max(0, current);
    for (let k = 0; k < total; k += 1) {
      const idx = (start + k) % total;
      const opt = visibleOptions[idx];
      if (opt.disabled) continue;
      if (normalizeSearch(optionText(opt)).startsWith(buffer)) {
        if (!open) skipActiveResetRef.current = true;
        setActiveIndex(idx);
        return;
      }
    }
  };

  const handleListKeys = (e: React.KeyboardEvent<HTMLElement>, fromSearch: boolean) => {
    if (e.nativeEvent.isComposing) return false;
    switch (e.key) {
      case "ArrowDown":
      case "ArrowUp":
      case "PageDown":
      case "PageUp":
        e.preventDefault();
        moveActive(e.key);
        return true;
      case "Home":
      case "End":
        if (fromSearch) return false;
        e.preventDefault();
        moveActive(e.key);
        return true;
      case "Enter":
        e.preventDefault();
        e.stopPropagation();
        commit(activeIndex);
        return true;
      case " ":
        if (fromSearch) return false;
        e.preventDefault();
        commit(activeIndex);
        return true;
      case "Tab":
        close(false);
        return false;
      default:
        return false;
    }
  };

  const handleTriggerKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (!open) {
      onKeyDown?.(e);
      if (e.defaultPrevented) return;
      if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        if (e.key === "Enter") e.stopPropagation();
        openMenu();
        return;
      }
      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && e.key !== " ") {
        if (isSearchable) {
          e.preventDefault();
          setQuery(e.key);
        } else {
          typeahead(e.key);
        }
        openMenu();
      }
      return;
    }
    if (handleListKeys(e, false)) return;
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      typeahead(e.key);
    }
  };

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    handleListKeys(e, true);
  };

  // Group headers render whenever an option's group differs from the previous one.
  const rows: React.ReactNode[] = [];
  let lastGroup: string | undefined;
  visibleOptions.forEach((opt, idx) => {
    if (opt.group && opt.group !== lastGroup) {
      rows.push(
        <div
          key={`__group__${idx}`}
          role="presentation"
          className="px-2.5 pt-2 pb-1 text-[10.5px] font-bold uppercase tracking-wider ink-muted select-none"
        >
          {opt.group}
        </div>
      );
    }
    lastGroup = opt.group;
    const selected = opt.value === value;
    const active = idx === activeIndex;
    rows.push(
      <div
        key={`${opt.value}__${idx}`}
        id={`${reactId}-opt-${idx}`}
        role="option"
        data-index={idx}
        aria-selected={selected}
        aria-disabled={opt.disabled || undefined}
        title={opt.title}
        onMouseMove={() => {
          if (!opt.disabled && activeIndex !== idx) setActiveIndex(idx);
        }}
        onClick={() => commit(idx)}
        className={`w-full min-h-8 py-1.5 flex items-center justify-between gap-3 px-2.5 rounded-lg text-[11.5px] text-left transition ${
          opt.disabled
            ? "ink-muted opacity-50 cursor-not-allowed"
            : selected
            ? `bg-accent-soft text-accent font-semibold cursor-pointer ${active ? "ring-1 ring-[var(--accent)]" : ""}`
            : `ink-primary font-medium cursor-pointer ${active ? "bg-[var(--bg-row-hover)]" : ""}`
        }`}
      >
        <span className="min-w-0 flex-1 flex items-center gap-1.5">
          {opt.icon && <span className="shrink-0 inline-flex opacity-80">{opt.icon}</span>}
          <span className="min-w-0 flex-1 flex items-baseline justify-between gap-2">
            <span className="truncate">{opt.label}</span>
            {opt.hint != null && (
              <span className={`shrink-0 text-[10.5px] tabular-nums ${selected ? "opacity-80" : "ink-muted"}`}>
                {opt.hint}
              </span>
            )}
          </span>
        </span>
        {selected && <Check className="w-3.5 h-3.5 text-accent shrink-0" />}
      </div>
    );
  });

  const sizeClass =
    size === "sm"
      ? "h-7 px-2 rounded-lg text-[11px]"
      : "h-8 px-2.5 rounded-xl text-[12px]";
  const triggerClass =
    className ?? `surface-well ${sizeClass} font-semibold ink-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]`;

  const triggerContent =
    selectedOption != null
      ? selectedOption.triggerLabel ?? selectedOption.label
      : placeholder ?? "";

  const menu =
    open && typeof document !== "undefined"
      ? createPortal(
          <div
            ref={menuRef}
            onMouseDown={(e) => {
              // Keep focus on trigger/search and stop parent "click outside" handlers.
              e.stopPropagation();
              if (e.target !== searchRef.current) e.preventDefault();
            }}
            className="surface-modal fixed z-[1000] rounded-xl p-1 flex flex-col animate-enter"
            style={{
              left: position?.left ?? -9999,
              top: position?.top,
              bottom: position?.bottom,
              minWidth: position?.minWidth,
              width: position?.width,
              maxWidth: `calc(100vw - ${VIEWPORT_MARGIN * 2}px)`,
              maxHeight: position?.maxHeight ?? MAX_MENU_HEIGHT,
              visibility: position ? "visible" : "hidden",
            }}
          >
            {isSearchable && (
              <div className="p-1 pb-1.5 shrink-0">
                <div className="surface-well flex items-center gap-1.5 h-8 px-2.5 rounded-lg">
                  <Search className="w-3.5 h-3.5 ink-muted shrink-0" />
                  <input
                    ref={searchRef}
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    onKeyDown={handleSearchKeyDown}
                    placeholder={searchPlaceholder}
                    aria-label={searchPlaceholder}
                    aria-controls={listboxId}
                    aria-activedescendant={activeIndex >= 0 ? `${reactId}-opt-${activeIndex}` : undefined}
                    className="flex-1 min-w-0 bg-transparent text-[12px] ink-primary focus:outline-none"
                    autoComplete="off"
                    spellCheck={false}
                  />
                </div>
              </div>
            )}
            <div
              ref={listRef}
              id={listboxId}
              role="listbox"
              aria-label={ariaLabel ?? title}
              className="overflow-y-auto min-h-0 flex-1 space-y-0.5 max-w-[480px]"
            >
              {loading && rows.length === 0 ? (
                <div className="px-2.5 py-2.5 text-[11.5px] ink-muted inline-flex items-center gap-2">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-accent shrink-0" />
                  <span>Đang tải danh sách...</span>
                </div>
              ) : rows.length > 0 ? (
                rows
              ) : (
                <div className="px-2.5 py-2 text-[11.5px] ink-muted">{emptyText}</div>
              )}
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-activedescendant={open && !isSearchable && activeIndex >= 0 ? `${reactId}-opt-${activeIndex}` : undefined}
        aria-label={ariaLabel}
        title={title}
        disabled={disabled}
        onClick={() => (open ? close(false) : openMenu())}
        onKeyDown={handleTriggerKeyDown}
        className={`inline-flex items-center text-left min-w-0 ${
          disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer"
        } ${triggerClass}`}
      >
        <span className="min-w-0 flex-1 inline-flex items-center gap-1.5">
          {icon && <span className="shrink-0 inline-flex">{icon}</span>}
          <span className={`truncate ${selectedOption == null ? "ink-muted" : ""}`}>{triggerContent}</span>
        </span>
        {!hideChevron &&
          (loading ? (
            <Loader2 className="ml-1 w-3 h-3 shrink-0 animate-spin text-accent" />
          ) : (
            <ChevronDown
              className={`ml-1 w-3 h-3 shrink-0 opacity-75 transition-transform ${open ? "rotate-180" : ""}`}
            />
          ))}
      </button>
      {menu}
    </>
  );
};

export default AppSelect;
