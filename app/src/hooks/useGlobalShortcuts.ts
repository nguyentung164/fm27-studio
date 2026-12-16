import { useEffect, useRef } from "react";
import type { NavTab } from "../types";

// ---------------------------------------------------------------------------
// Global Keyboard Shortcuts Engine (Pure Classifier + React Hook)
// Mirrors FM27 Studio IME guards, modal guards, and desktop webview F5/Ctrl+R block
// ---------------------------------------------------------------------------

export interface ShortcutKeyLike {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  shiftKey?: boolean;
  altKey?: boolean;
  isComposing?: boolean;
  keyCode?: number;
}

export interface EditableElementLike {
  tagName?: string;
  isContentEditable?: boolean;
  type?: string;
}

export interface GlobalShortcutContext {
  isTypingInInput: boolean;
  spotlightOpen: boolean;
  shortcutsModalOpen: boolean;
  changeConfirmOpen: boolean;
  hudMode: boolean;
  scoutOverlayOpen?: boolean;
  activeTab: NavTab | string;
  instantMode: boolean;
  draftCount: number;
  undoCount: number;
  isBusy?: boolean;
}

export type GlobalShortcutAction =
  | "block_reload"
  | "reload_data"
  | "toggle_sidebar"
  | "toggle_shortcuts_modal"
  | "close_shortcuts_modal"
  | "exit_scout_overlay"
  | "close_spotlight"
  | "exit_hud"
  | "toggle_scout_overlay"
  | "toggle_hud"
  | "toggle_spotlight"
  | "load_viewed"
  | "apply_drafts"
  | "undo_draft"
  | null;

const NON_TEXT_INPUT_TYPES: ReadonlySet<string> = new Set([
  "range",
  "checkbox",
  "radio",
  "button",
  "submit",
  "reset",
]);

const EDITABLE_ENTITY_TABS: ReadonlySet<string> = new Set([
  "editor",
  "club",
  "manager",
]);

/**
 * Determines whether the focused element is a text-entry control where global
 * single-key or edit shortcuts (e.g. `?`, `Ctrl+Z`, `Ctrl+Shift+V`) must not
 * hijack user typing. Allows shortcuts on range sliders, checkboxes, radios,
 * and buttons.
 */
export function isTypingInEditableElement(
  el: EditableElementLike | null | undefined
): boolean {
  if (!el) return false;
  const tag = (el.tagName || "").toUpperCase();
  if (tag === "TEXTAREA" || tag === "SELECT" || Boolean(el.isContentEditable)) {
    return true;
  }
  if (tag === "INPUT") {
    const inputType = (el.type || "text").toLowerCase();
    return !NON_TEXT_INPUT_TYPES.has(inputType);
  }
  return false;
}

/**
 * Pure key-action classifier for global FM27 Studio shortcuts.
 * Designed to execute in Node without any DOM dependency.
 */
export function resolveGlobalShortcutAction(
  e: ShortcutKeyLike,
  ctx: GlobalShortcutContext
): GlobalShortcutAction {
  // Never hijack IME composition events (Vietnamese Telex/VNI, CJK, etc.)
  if (e.isComposing || e.keyCode === 229) {
    return null;
  }

  const mod = Boolean(e.ctrlKey || e.metaKey);
  const shift = Boolean(e.shiftKey);
  const alt = Boolean(e.altKey);
  const key = e.key ?? "";
  const lower = key.toLowerCase();

  // Block F5 & Ctrl/Cmd+R accidental reload in desktop shell
  if (key === "F5" || (mod && !alt && lower === "r")) {
    // Ctrl/Cmd+Shift+R reloads Studio data from FM27 instead of the webview.
    return mod && shift ? "reload_data" : "block_reload";
  }

  // Ctrl/Cmd+B toggles the navigation sidebar (unless typing in a text field)
  if (mod && !shift && !alt && lower === "b" && !ctx.isTypingInInput) {
    return "toggle_sidebar";
  }

  // Escape priority: Shortcuts modal -> Scout Overlay -> Spotlight -> Matchday HUD
  if (key === "Escape") {
    if (ctx.shortcutsModalOpen) return "close_shortcuts_modal";
    if (ctx.scoutOverlayOpen) return "exit_scout_overlay";
    if (ctx.spotlightOpen) return "close_spotlight";
    if (ctx.hudMode) return "exit_hud";
    return null;
  }

  // Shortcuts help modal: Ctrl/Cmd+/ or bare `?` (when not typing in text inputs)
  const isModSlash = mod && !alt && (key === "/" || (shift && key === "?"));
  const isBareQuestion = !mod && !alt && key === "?";
  if (isModSlash || isBareQuestion) {
    if (ctx.isTypingInInput || ctx.changeConfirmOpen) {
      return null;
    }
    if (
      !ctx.shortcutsModalOpen &&
      (ctx.spotlightOpen || ctx.hudMode || ctx.scoutOverlayOpen)
    ) {
      return null;
    }
    return "toggle_shortcuts_modal";
  }

  // Floating Scout Overlay toggle (Ctrl/Cmd+Shift+O)
  if (mod && shift && !alt && lower === "o") {
    if (
      ctx.isTypingInInput ||
      ctx.spotlightOpen ||
      ctx.shortcutsModalOpen ||
      ctx.changeConfirmOpen
    ) {
      return null;
    }
    return "toggle_scout_overlay";
  }

  // Matchday HUD Mode toggle (Ctrl/Cmd+Shift+H)
  if (mod && shift && !alt && lower === "h") {
    if (
      ctx.isTypingInInput ||
      ctx.spotlightOpen ||
      ctx.shortcutsModalOpen ||
      ctx.changeConfirmOpen
    ) {
      return null;
    }
    return "toggle_hud";
  }

  // Spotlight search toggle (Ctrl/Cmd+K)
  if (mod && !alt && lower === "k") {
    if (
      ctx.hudMode ||
      ctx.scoutOverlayOpen ||
      ctx.shortcutsModalOpen ||
      ctx.changeConfirmOpen
    ) {
      return null;
    }
    return "toggle_spotlight";
  }

  // Load currently viewed FM27 entity (Ctrl/Cmd+Shift+V) — guarded when typing or modal open
  if (mod && shift && !alt && lower === "v") {
    if (
      ctx.isTypingInInput ||
      ctx.spotlightOpen ||
      ctx.shortcutsModalOpen ||
      ctx.changeConfirmOpen ||
      ctx.hudMode ||
      ctx.scoutOverlayOpen
    ) {
      return null;
    }
    return "load_viewed";
  }

  // Apply batched drafts (Ctrl/Cmd+S)
  if (mod && !shift && !alt && lower === "s") {
    if (
      ctx.spotlightOpen ||
      ctx.shortcutsModalOpen ||
      ctx.changeConfirmOpen ||
      ctx.hudMode ||
      ctx.scoutOverlayOpen ||
      ctx.isBusy
    ) {
      return null;
    }
    if (
      EDITABLE_ENTITY_TABS.has(ctx.activeTab) &&
      !ctx.instantMode &&
      ctx.draftCount > 0
    ) {
      return "apply_drafts";
    }
    return null;
  }

  // Undo last draft change (Ctrl/Cmd+Z) — guarded when typing or modal open
  if (mod && !shift && !alt && lower === "z") {
    if (
      ctx.spotlightOpen ||
      ctx.shortcutsModalOpen ||
      ctx.changeConfirmOpen ||
      ctx.hudMode ||
      ctx.scoutOverlayOpen ||
      ctx.isTypingInInput ||
      ctx.isBusy
    ) {
      return null;
    }
    if (
      EDITABLE_ENTITY_TABS.has(ctx.activeTab) &&
      !ctx.instantMode &&
      ctx.undoCount > 0
    ) {
      return "undo_draft";
    }
    return null;
  }

  return null;
}

export interface UseGlobalShortcutsOptions {
  enabled?: boolean;
  spotlightOpen: boolean;
  shortcutsModalOpen: boolean;
  changeConfirmOpen: boolean;
  hudMode: boolean;
  scoutOverlayOpen?: boolean;
  activeTab: NavTab | string;
  instantMode: boolean;
  draftCount: number;
  undoCount: number;
  isBusy?: boolean;
  onToggleSpotlight: () => void;
  onCloseSpotlight?: () => void;
  onToggleShortcutsModal: () => void;
  onCloseShortcutsModal?: () => void;
  onToggleHudMode: (force?: boolean) => void;
  onReloadData?: () => void;
  onToggleSidebar?: () => void;
  onToggleScoutOverlay?: () => void;
  onExitScoutOverlay?: () => void;
  onLoadViewed: () => void;
  onApplyDrafts: () => void;
  onUndoDraft: () => void;
}

/**
 * Registers the single window-level `keydown` handler powering FM27 Studio's
 * global keyboard shortcuts without listener thrashing or stale closures.
 */
export function useGlobalShortcuts(opts: UseGlobalShortcutsOptions): void {
  const optsRef = useRef<UseGlobalShortcutsOptions>(opts);
  optsRef.current = opts;

  useEffect(() => {
    if (typeof window === "undefined") return;

    const onKeyDown = (e: KeyboardEvent) => {
      const current = optsRef.current;
      if (current.enabled === false) return;

      // Never hijack IME composition events
      if (e.isComposing || e.keyCode === 229) return;

      const activeEl =
        typeof document !== "undefined"
          ? (document.activeElement as HTMLElement | null)
          : null;

      const action = resolveGlobalShortcutAction(e, {
        isTypingInInput: isTypingInEditableElement(activeEl),
        spotlightOpen: current.spotlightOpen,
        shortcutsModalOpen: current.shortcutsModalOpen,
        changeConfirmOpen: current.changeConfirmOpen,
        hudMode: current.hudMode,
        scoutOverlayOpen: Boolean(current.scoutOverlayOpen),
        activeTab: current.activeTab,
        instantMode: current.instantMode,
        draftCount: current.draftCount,
        undoCount: current.undoCount,
        isBusy: current.isBusy,
      });

      switch (action) {
        case "block_reload":
          e.preventDefault();
          return;
        case "reload_data":
          e.preventDefault();
          current.onReloadData?.();
          return;
        case "toggle_sidebar":
          if (!current.onToggleSidebar) return;
          e.preventDefault();
          current.onToggleSidebar();
          return;
        case "toggle_shortcuts_modal":
          e.preventDefault();
          current.onToggleShortcutsModal();
          return;
        case "close_shortcuts_modal":
          e.preventDefault();
          if (current.onCloseShortcutsModal) {
            current.onCloseShortcutsModal();
          } else {
            current.onToggleShortcutsModal();
          }
          return;
        case "exit_scout_overlay":
          e.preventDefault();
          if (current.onExitScoutOverlay) {
            current.onExitScoutOverlay();
          } else {
            current.onToggleScoutOverlay?.();
          }
          return;
        case "close_spotlight":
          e.preventDefault();
          if (current.onCloseSpotlight) {
            current.onCloseSpotlight();
          } else {
            current.onToggleSpotlight();
          }
          return;
        case "exit_hud":
          e.preventDefault();
          current.onToggleHudMode(false);
          return;
        case "toggle_scout_overlay":
          e.preventDefault();
          current.onToggleScoutOverlay?.();
          return;
        case "toggle_hud":
          e.preventDefault();
          current.onToggleHudMode();
          return;
        case "toggle_spotlight":
          e.preventDefault();
          current.onToggleSpotlight();
          return;
        case "load_viewed":
          e.preventDefault();
          current.onLoadViewed();
          return;
        case "apply_drafts":
          e.preventDefault();
          current.onApplyDrafts();
          return;
        case "undo_draft":
          e.preventDefault();
          current.onUndoDraft();
          return;
        case null: {
          // Always prevent native browser "Save Webpage" dialog on Ctrl/Cmd+S
          const mod = e.ctrlKey || e.metaKey;
          if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "s") {
            e.preventDefault();
          }
          return;
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}
