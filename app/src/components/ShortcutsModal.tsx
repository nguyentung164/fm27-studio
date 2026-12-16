import React, { useEffect, useMemo } from "react";
import { Compass, Keyboard, Monitor, PenLine, X } from "lucide-react";

export interface ShortcutsModalProps {
  open: boolean;
  onClose: () => void;
  dark: boolean;
}

interface ShortcutCombo {
  keys: string[];
}

interface ShortcutItem {
  id: string;
  description: string;
  combos: ShortcutCombo[];
}

interface ShortcutGroup {
  id: string;
  title: string;
  icon: React.ElementType;
  items: ShortcutItem[];
}

function detectIsMac(): boolean {
  if (typeof navigator === "undefined") return false;
  const platform =
    (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData
      ?.platform ||
    navigator.platform ||
    navigator.userAgent ||
    "";
  return /mac|iphone|ipad|ipod/i.test(platform);
}

export const ShortcutsModal: React.FC<ShortcutsModalProps> = ({
  open,
  onClose,
  dark,
}) => {
  const isMac = useMemo(() => detectIsMac(), []);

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

  const groups: ShortcutGroup[] = useMemo(() => {
    const mod = isMac ? "⌘" : "Ctrl";
    const shift = isMac ? "⇧" : "Shift";

    return [
      {
        id: "navigation",
        title: "Điều hướng & Tìm kiếm",
        icon: Compass,
        items: [
          {
            id: "spotlight",
            description: "Mở Spotlight tìm nhanh",
            combos: [{ keys: [mod, "K"] }],
          },
          {
            id: "read-viewed",
            description: "Đọc màn hình FM27",
            combos: [{ keys: [mod, shift, "V"] }],
          },
          {
            id: "toggle-sidebar",
            description: "Thu gọn / mở thanh bên",
            combos: [{ keys: [mod, "B"] }],
          },
          {
            id: "shortcuts",
            description: "Mở bảng phím tắt này",
            combos: [{ keys: [mod, "/"] }, { keys: ["?"] }],
          },
          {
            id: "escape",
            description: "Đóng hộp thoại / Thoát HUD",
            combos: [{ keys: ["Esc"] }],
          },
        ],
      },
      {
        id: "editing",
        title: "Chỉnh sửa & Lưu",
        icon: PenLine,
        items: [
          {
            id: "apply-drafts",
            description: "Áp dụng toàn bộ nháp vào FM27",
            combos: [{ keys: [mod, "S"] }],
          },
          {
            id: "undo-draft",
            description: "Hoàn tác thay đổi nháp gần nhất",
            combos: [{ keys: [mod, "Z"] }],
          },
        ],
      },
      {
        id: "matchday",
        title: "Trận đấu & Giao diện",
        icon: Monitor,
        items: [
          {
            id: "reload-data",
            description: "Tải lại toàn bộ dữ liệu từ FM27",
            combos: [{ keys: [mod, shift, "R"] }],
          },
          {
            id: "matchday-hud",
            description: "Bật/tắt chế độ Matchday HUD nhỏ gọn",
            combos: [{ keys: [mod, shift, "H"] }],
          },
          {
            id: "scout-overlay",
            description: "Bật/tắt Scout Overlay nổi trên FM27",
            combos: [{ keys: [mod, shift, "O"] }],
          },
        ],
      },
    ];
  }, [isMac]);

  if (!open) return null;

  const keycapClass = dark
    ? "bg-white/[0.08] text-[var(--ink-primary)] shadow-[inset_0_-1px_0_rgba(0,0,0,0.45)]"
    : "bg-slate-900/[0.07] text-[var(--ink-primary)] shadow-[inset_0_-1px_0_rgba(15,23,42,0.14)]";

  return (
    <div
      className="fixed inset-0 z-[72] bg-black/55 backdrop-blur-sm flex items-center justify-center p-4 animate-enter"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Phím tắt FM27 Studio"
        className="surface-modal rounded-[20px] w-full max-w-[540px] max-h-[86vh] flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-5 pt-4 pb-3 flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-wider text-accent">
              <Keyboard className="w-3.5 h-3.5 shrink-0" />
              <span>Phím tắt bàn phím</span>
              <span className="px-1.5 py-0.5 rounded-md surface-well ink-secondary text-[9.5px] font-semibold normal-case tracking-normal">
                {isMac ? "macOS (⌘)" : "Windows / Linux (Ctrl)"}
              </span>
            </div>

            <h3 className="text-[16.5px] font-bold tracking-[-0.02em] ink-primary mt-1 leading-snug">
              Phím tắt FM27 Studio
            </h3>

            <p className="text-[11.5px] ink-muted mt-0.5 leading-relaxed">
              Thao tác nhanh giữa Spotlight, Trình chỉnh sửa, và chế độ Matchday HUD mà không rời tay khỏi bàn phím.
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng bảng phím tắt"
            className="btn-ghost w-8 h-8 rounded-xl flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Shortcut Groups */}
        <div className="px-5 pb-4 overflow-y-auto space-y-3.5 flex-1 min-h-0">
          {groups.map((group) => {
            const Icon = group.icon;
            return (
              <section
                key={group.id}
                className="surface-elevated rounded-2xl p-3.5 space-y-2"
              >
                <div className="flex items-center gap-2">
                  <span className="w-6 h-6 rounded-lg bg-accent-soft text-accent flex items-center justify-center shrink-0">
                    <Icon className="w-3.5 h-3.5" />
                  </span>
                  <h4 className="text-[12px] font-bold uppercase tracking-wider ink-secondary">
                    {group.title}
                  </h4>
                </div>

                <div className="surface-well rounded-xl overflow-hidden py-1">
                  {group.items.map((item) => (
                    <div
                      key={item.id}
                      className="row-zebra row-interactive px-3 py-2 flex items-center justify-between gap-3"
                    >
                      <span className="text-[12.5px] font-medium ink-primary leading-snug">
                        {item.description}
                      </span>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {item.combos.map((combo, comboIdx) => (
                          <React.Fragment key={comboIdx}>
                            {comboIdx > 0 && (
                              <span className="text-[10.5px] ink-muted px-0.5">hoặc</span>
                            )}
                            <span className="inline-flex items-center gap-1">
                              {combo.keys.map((keyLabel, keyIdx) => (
                                <React.Fragment key={`${comboIdx}-${keyIdx}`}>
                                  {keyIdx > 0 && !isMac && (
                                    <span className="text-[10px] ink-muted">+</span>
                                  )}
                                  <kbd
                                    className={`inline-flex items-center justify-center min-w-[24px] h-6 px-1.5 rounded-lg font-mono-code text-[11px] font-bold leading-none ${keycapClass}`}
                                  >
                                    {keyLabel}
                                  </kbd>
                                </React.Fragment>
                              ))}
                            </span>
                          </React.Fragment>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            );
          })}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 surface-well shrink-0 rounded-b-[20px] flex items-center justify-between gap-2 text-[11px] ink-muted">
          <span>
            Nhấn{" "}
            <kbd
              className={`inline-flex items-center px-1.5 py-0.5 rounded font-mono-code text-[10px] font-bold mx-0.5 ${keycapClass}`}
            >
              Esc
            </kbd>{" "}
            để đóng bảng phím tắt
          </span>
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
  );
};

export default ShortcutsModal;
