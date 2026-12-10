import { describe, expect, it } from "vitest";
import {
  isTypingInEditableElement,
  resolveGlobalShortcutAction,
  type GlobalShortcutContext,
} from "../useGlobalShortcuts";

function makeCtx(
  overrides: Partial<GlobalShortcutContext> = {}
): GlobalShortcutContext {
  return {
    isTypingInInput: false,
    spotlightOpen: false,
    shortcutsModalOpen: false,
    changeConfirmOpen: false,
    hudMode: false,
    activeTab: "editor",
    instantMode: false,
    draftCount: 2,
    undoCount: 2,
    isBusy: false,
    ...overrides,
  };
}

describe("useGlobalShortcuts — isTypingInEditableElement", () => {
  it("detects text inputs, textarea, select, and contentEditable", () => {
    expect(isTypingInEditableElement({ tagName: "TEXTAREA" })).toBe(true);
    expect(isTypingInEditableElement({ tagName: "SELECT" })).toBe(true);
    expect(
      isTypingInEditableElement({ tagName: "DIV", isContentEditable: true })
    ).toBe(true);
    expect(
      isTypingInEditableElement({ tagName: "INPUT", type: "text" })
    ).toBe(true);
    expect(
      isTypingInEditableElement({ tagName: "INPUT", type: "number" })
    ).toBe(true);
    expect(
      isTypingInEditableElement({ tagName: "INPUT", type: "search" })
    ).toBe(true);
  });

  it("allows shortcuts when focused on sliders, checkboxes, radios, buttons, or null", () => {
    expect(isTypingInEditableElement(null)).toBe(false);
    expect(isTypingInEditableElement({ tagName: "BODY" })).toBe(false);
    expect(isTypingInEditableElement({ tagName: "BUTTON" })).toBe(false);
    expect(
      isTypingInEditableElement({ tagName: "INPUT", type: "range" })
    ).toBe(false);
    expect(
      isTypingInEditableElement({ tagName: "INPUT", type: "checkbox" })
    ).toBe(false);
    expect(
      isTypingInEditableElement({ tagName: "INPUT", type: "radio" })
    ).toBe(false);
    expect(
      isTypingInEditableElement({ tagName: "INPUT", type: "submit" })
    ).toBe(false);
  });
});

describe("useGlobalShortcuts — resolveGlobalShortcutAction", () => {
  it("ignores IME composition events (isComposing or keyCode 229)", () => {
    expect(
      resolveGlobalShortcutAction(
        { key: "k", ctrlKey: true, isComposing: true },
        makeCtx()
      )
    ).toBeNull();
    expect(
      resolveGlobalShortcutAction(
        { key: "F5", keyCode: 229 },
        makeCtx()
      )
    ).toBeNull();
  });

  it("blocks F5 and Ctrl/Cmd+R accidental webview reloads in all states", () => {
    expect(
      resolveGlobalShortcutAction({ key: "F5" }, makeCtx({ isTypingInInput: true }))
    ).toBe("block_reload");
    expect(
      resolveGlobalShortcutAction(
        { key: "r", ctrlKey: true },
        makeCtx({ spotlightOpen: true })
      )
    ).toBe("block_reload");
    expect(
      resolveGlobalShortcutAction(
        { key: "R", metaKey: true, shiftKey: true },
        makeCtx()
      )
    ).toBe("block_reload");
  });

  it("handles Ctrl/Cmd+K Spotlight toggle with HUD and modal guards", () => {
    expect(
      resolveGlobalShortcutAction({ key: "k", ctrlKey: true }, makeCtx())
    ).toBe("toggle_spotlight");
    expect(
      resolveGlobalShortcutAction(
        { key: "K", metaKey: true },
        makeCtx({ isTypingInInput: true })
      )
    ).toBe("toggle_spotlight");
    expect(
      resolveGlobalShortcutAction(
        { key: "k", ctrlKey: true },
        makeCtx({ hudMode: true })
      )
    ).toBeNull();
    expect(
      resolveGlobalShortcutAction(
        { key: "k", ctrlKey: true },
        makeCtx({ shortcutsModalOpen: true })
      )
    ).toBeNull();
  });

  it("handles Ctrl/Cmd+S apply drafts only on editable tabs with drafts, non-instant, and not busy", () => {
    expect(
      resolveGlobalShortcutAction({ key: "s", ctrlKey: true }, makeCtx())
    ).toBe("apply_drafts");
    expect(
      resolveGlobalShortcutAction(
        { key: "s", metaKey: true },
        makeCtx({ activeTab: "club" })
      )
    ).toBe("apply_drafts");
    expect(
      resolveGlobalShortcutAction(
        { key: "s", ctrlKey: true },
        makeCtx({ activeTab: "manager" })
      )
    ).toBe("apply_drafts");

    // Guarded cases
    expect(
      resolveGlobalShortcutAction(
        { key: "s", ctrlKey: true },
        makeCtx({ draftCount: 0 })
      )
    ).toBeNull();
    expect(
      resolveGlobalShortcutAction(
        { key: "s", ctrlKey: true },
        makeCtx({ isBusy: true })
      )
    ).toBeNull();
    expect(
      resolveGlobalShortcutAction(
        { key: "s", ctrlKey: true },
        makeCtx({ instantMode: true })
      )
    ).toBeNull();
    expect(
      resolveGlobalShortcutAction(
        { key: "s", ctrlKey: true },
        makeCtx({ activeTab: "squad" })
      )
    ).toBeNull();
    expect(
      resolveGlobalShortcutAction(
        { key: "s", ctrlKey: true },
        makeCtx({ changeConfirmOpen: true })
      )
    ).toBeNull();
  });

  it("handles Ctrl/Cmd+Z undo draft and respects typing, shift, modal, and undoCount guards", () => {
    expect(
      resolveGlobalShortcutAction({ key: "z", ctrlKey: true }, makeCtx())
    ).toBe("undo_draft");
    expect(
      resolveGlobalShortcutAction(
        { key: "z", ctrlKey: true },
        makeCtx({ isTypingInInput: true })
      )
    ).toBeNull();
    expect(
      resolveGlobalShortcutAction(
        { key: "z", ctrlKey: true, shiftKey: true },
        makeCtx()
      )
    ).toBeNull();
    expect(
      resolveGlobalShortcutAction(
        { key: "z", ctrlKey: true },
        makeCtx({ undoCount: 0 })
      )
    ).toBeNull();
    expect(
      resolveGlobalShortcutAction(
        { key: "z", ctrlKey: true },
        makeCtx({ spotlightOpen: true })
      )
    ).toBeNull();
  });

  it("handles Ctrl/Cmd+Shift+V load viewed with typing and modal guards", () => {
    expect(
      resolveGlobalShortcutAction(
        { key: "V", ctrlKey: true, shiftKey: true },
        makeCtx()
      )
    ).toBe("load_viewed");
    expect(
      resolveGlobalShortcutAction(
        { key: "v", metaKey: true, shiftKey: true },
        makeCtx({ isTypingInInput: true })
      )
    ).toBeNull();
    expect(
      resolveGlobalShortcutAction(
        { key: "v", ctrlKey: true, shiftKey: true },
        makeCtx({ spotlightOpen: true })
      )
    ).toBeNull();
    expect(
      resolveGlobalShortcutAction(
        { key: "v", ctrlKey: true, shiftKey: true },
        makeCtx({ shortcutsModalOpen: true })
      )
    ).toBeNull();
  });

  it("handles Ctrl/Cmd+Shift+O Floating Scout Overlay toggle with typing, IME, and modal guards", () => {
    expect(
      resolveGlobalShortcutAction(
        { key: "O", ctrlKey: true, shiftKey: true },
        makeCtx()
      )
    ).toBe("toggle_scout_overlay");
    expect(
      resolveGlobalShortcutAction(
        { key: "o", metaKey: true, shiftKey: true },
        makeCtx({ scoutOverlayOpen: true })
      )
    ).toBe("toggle_scout_overlay");
    expect(
      resolveGlobalShortcutAction(
        { key: "o", ctrlKey: true, shiftKey: true },
        makeCtx({ isTypingInInput: true })
      )
    ).toBeNull();
    expect(
      resolveGlobalShortcutAction(
        { key: "o", ctrlKey: true, shiftKey: true, isComposing: true },
        makeCtx()
      )
    ).toBeNull();
    expect(
      resolveGlobalShortcutAction(
        { key: "o", ctrlKey: true, shiftKey: true },
        makeCtx({ spotlightOpen: true })
      )
    ).toBeNull();
    expect(
      resolveGlobalShortcutAction(
        { key: "o", ctrlKey: true, shiftKey: true },
        makeCtx({ shortcutsModalOpen: true })
      )
    ).toBeNull();
    expect(
      resolveGlobalShortcutAction(
        { key: "o", ctrlKey: true, shiftKey: true },
        makeCtx({ changeConfirmOpen: true })
      )
    ).toBeNull();
  });

  it("handles Ctrl/Cmd+Shift+H Matchday HUD toggle", () => {
    expect(
      resolveGlobalShortcutAction(
        { key: "H", ctrlKey: true, shiftKey: true },
        makeCtx()
      )
    ).toBe("toggle_hud");
    expect(
      resolveGlobalShortcutAction(
        { key: "h", ctrlKey: true, shiftKey: true },
        makeCtx({ hudMode: true })
      )
    ).toBe("toggle_hud");
    expect(
      resolveGlobalShortcutAction(
        { key: "h", ctrlKey: true, shiftKey: true },
        makeCtx({ isTypingInInput: true })
      )
    ).toBeNull();
    expect(
      resolveGlobalShortcutAction(
        { key: "h", ctrlKey: true, shiftKey: true },
        makeCtx({ spotlightOpen: true })
      )
    ).toBeNull();
  });

  it("handles Ctrl/Cmd+/ and ? shortcuts modal toggle while blocking inside inputs", () => {
    expect(
      resolveGlobalShortcutAction({ key: "/", ctrlKey: true }, makeCtx())
    ).toBe("toggle_shortcuts_modal");
    expect(
      resolveGlobalShortcutAction({ key: "/", metaKey: true }, makeCtx())
    ).toBe("toggle_shortcuts_modal");
    expect(
      resolveGlobalShortcutAction({ key: "?", shiftKey: true }, makeCtx())
    ).toBe("toggle_shortcuts_modal");
    expect(
      resolveGlobalShortcutAction(
        { key: "?", shiftKey: true },
        makeCtx({ shortcutsModalOpen: true })
      )
    ).toBe("toggle_shortcuts_modal");

    // Must not hijack when typing in input/textarea/select/contentEditable
    expect(
      resolveGlobalShortcutAction(
        { key: "?", shiftKey: true },
        makeCtx({ isTypingInInput: true })
      )
    ).toBeNull();
    expect(
      resolveGlobalShortcutAction(
        { key: "/", ctrlKey: true },
        makeCtx({ isTypingInInput: true })
      )
    ).toBeNull();
    expect(
      resolveGlobalShortcutAction(
        { key: "?", shiftKey: true },
        makeCtx({ spotlightOpen: true })
      )
    ).toBeNull();
  });

  it("handles Escape priority: Shortcuts modal -> Scout Overlay -> Spotlight -> Matchday HUD", () => {
    expect(
      resolveGlobalShortcutAction(
        { key: "Escape" },
        makeCtx({
          shortcutsModalOpen: true,
          scoutOverlayOpen: true,
          spotlightOpen: true,
          hudMode: true,
        })
      )
    ).toBe("close_shortcuts_modal");

    expect(
      resolveGlobalShortcutAction(
        { key: "Escape" },
        makeCtx({
          shortcutsModalOpen: false,
          scoutOverlayOpen: true,
          spotlightOpen: true,
          hudMode: true,
        })
      )
    ).toBe("exit_scout_overlay");

    expect(
      resolveGlobalShortcutAction(
        { key: "Escape" },
        makeCtx({
          shortcutsModalOpen: false,
          scoutOverlayOpen: false,
          spotlightOpen: true,
          hudMode: true,
          isTypingInInput: true,
        })
      )
    ).toBe("close_spotlight");

    expect(
      resolveGlobalShortcutAction(
        { key: "Escape" },
        makeCtx({
          shortcutsModalOpen: false,
          scoutOverlayOpen: false,
          spotlightOpen: false,
          hudMode: true,
        })
      )
    ).toBe("exit_hud");

    expect(
      resolveGlobalShortcutAction({ key: "Escape" }, makeCtx())
    ).toBeNull();
  });
});
