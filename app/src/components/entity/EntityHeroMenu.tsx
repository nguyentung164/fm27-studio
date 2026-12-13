import { useEffect, useId, useRef, type ReactNode } from "react";

interface EntityHeroMenuProps {
  label: string;
  icon: ReactNode;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  align?: "start" | "end";
  highlighted?: boolean;
  children: ReactNode;
}

export function EntityHeroMenu({
  label, icon, open, onOpenChange, align = "start", highlighted, children,
}: EntityHeroMenuProps) {
  const id = useId();
  const wrapper = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) panel.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function dismissOutside(event: PointerEvent) {
      if (event.target instanceof Node && !wrapper.current?.contains(event.target)) {
        onOpenChange(false);
      }
    }
    document.addEventListener("pointerdown", dismissOutside);
    return () => document.removeEventListener("pointerdown", dismissOutside);
  }, [open, onOpenChange]);

  return (
    <div
      ref={wrapper}
      className="relative shrink-0"
      onBlur={(event) => {
        if (open && event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) onOpenChange(false);
      }}
      onKeyDown={(event) => {
        if (!open || event.key !== "Escape") return;
        event.stopPropagation();
        trigger.current?.focus();
        onOpenChange(false);
      }}
    >
      <button
        ref={trigger}
        type="button"
        title={label}
        aria-label={label}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => onOpenChange(!open)}
        className={`inline-flex size-7 items-center justify-center rounded-lg transition cursor-pointer ${
          open || highlighted ? "bg-accent-soft text-accent" : "btn-tonal ink-secondary hover:ink-primary"
        }`}
      >
        {icon}
      </button>
      {open && (
        <div
          id={id}
          ref={panel}
          role="group"
          aria-label={label}
          className={`surface-modal absolute top-full mt-1.5 z-50 w-68 max-w-[calc(100vw-2rem)] max-h-[min(27rem,55vh)] overflow-y-auto rounded-xl p-1.5 animate-enter ${
            align === "end" ? "right-0" : "left-0"
          }`}
        >
          {children}
        </div>
      )}
    </div>
  );
}

interface EntityHeroMenuItemProps {
  icon: ReactNode;
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  active?: boolean;
  danger?: boolean;
  title?: string;
}

export function EntityHeroMenuItem({
  icon, children, onClick, disabled, active, danger, title,
}: EntityHeroMenuItemProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={active}
      title={title}
      className={`row-interactive flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
        danger ? "text-rose-500" : active ? "text-accent" : "ink-primary"
      }`}
    >
      <span className={`flex shrink-0 items-center ${danger ? "" : "text-accent"}`}>{icon}</span>
      {children}
    </button>
  );
}
