import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

interface EntityHeroDrawerProps {
  label: string;
  /** Title shown in the drawer header (defaults to `label`). */
  title?: ReactNode;
  /** Short line under the title (e.g. the player's name). */
  subtitle?: ReactNode;
  icon: ReactNode;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  highlighted?: boolean;
  children: ReactNode;
}

/**
 * Icon trigger + right-side slide-in drawer (full height under the 40px titlebar).
 * Closes on Esc, backdrop click or the close button; focus returns to the trigger.
 */
export function EntityHeroDrawer({
  label, title, subtitle, icon, open, onOpenChange, highlighted, children,
}: EntityHeroDrawerProps) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);
  const [entered, setEntered] = useState(false);

  useEffect(() => {
    if (!open) {
      setEntered(false);
      return;
    }
    const frame = requestAnimationFrame(() => setEntered(true));
    panel.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus({ preventScroll: true });
    return () => cancelAnimationFrame(frame);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.isComposing) return;
      event.stopPropagation();
      onOpenChange(false);
      trigger.current?.focus();
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, onOpenChange]);

  const close = () => {
    onOpenChange(false);
    trigger.current?.focus();
  };

  return (
    <>
      <button
        ref={trigger}
        type="button"
        title={label}
        aria-label={label}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-haspopup="dialog"
        onClick={() => onOpenChange(!open)}
        className={`inline-flex size-7 shrink-0 items-center justify-center rounded-lg transition cursor-pointer ${
          open || highlighted ? "bg-accent-soft text-accent" : "btn-tonal ink-secondary hover:ink-primary"
        }`}
      >
        {icon}
      </button>
      {open && createPortal(
        <div className="fixed inset-x-0 bottom-0 top-10 z-50">
          <div
            aria-hidden="true"
            onClick={close}
            className={`absolute inset-0 bg-black/40 backdrop-blur-[2px] transition-opacity duration-200 ${
              entered ? "opacity-100" : "opacity-0"
            }`}
          />
          <aside
            id={id}
            ref={panel}
            role="dialog"
            aria-modal="true"
            aria-label={label}
            className={`surface-modal absolute inset-y-0 right-0 flex w-[380px] max-w-[calc(100vw-2rem)] flex-col rounded-l-2xl shadow-2xl transition-transform duration-200 ease-out ${
              entered ? "translate-x-0" : "translate-x-full"
            }`}
          >
            <header className="flex shrink-0 items-start gap-2.5 px-4 pt-3.5 pb-3">
              <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent">
                {icon}
              </span>
              <div className="min-w-0 flex-1">
                <h2 className="truncate text-sm font-bold ink-primary">{title ?? label}</h2>
                {subtitle && <p className="truncate text-[11.5px] ink-muted">{subtitle}</p>}
              </div>
              <button
                type="button"
                onClick={close}
                aria-label="Đóng"
                title="Đóng (Esc)"
                className="btn-ghost flex size-7 shrink-0 items-center justify-center rounded-lg cursor-pointer"
              >
                <X className="size-4" />
              </button>
            </header>
            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 pb-4">{children}</div>
          </aside>
        </div>,
        document.body,
      )}
    </>
  );
}

interface EntityHeroDrawerSectionProps {
  title: string;
  description?: string;
  danger?: boolean;
  children: ReactNode;
}

export function EntityHeroDrawerSection({ title, description, danger, children }: EntityHeroDrawerSectionProps) {
  return (
    <section className={`rounded-xl p-1.5 ${danger ? "bg-rose-500/[0.06]" : "surface-well"}`}>
      <div className="px-2 pt-1 pb-1.5">
        <h3 className={`text-[10.5px] font-bold uppercase tracking-wider ${danger ? "text-rose-500" : "ink-secondary"}`}>
          {title}
        </h3>
        {description && <p className="mt-0.5 text-[11px] leading-snug ink-muted">{description}</p>}
      </div>
      <div className="space-y-0.5">{children}</div>
    </section>
  );
}

interface EntityHeroDrawerItemProps {
  icon: ReactNode;
  children: ReactNode;
  hint?: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
  title?: string;
}

export function EntityHeroDrawerItem({
  icon, children, hint, onClick, disabled, danger, title,
}: EntityHeroDrawerItemProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title}
      className={`row-interactive flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
        danger ? "text-rose-500" : "ink-primary"
      }`}
    >
      <span className={`mt-px flex shrink-0 items-center ${danger ? "" : "text-accent"}`}>{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-[12.5px] font-semibold leading-snug">{children}</span>
        {hint && <span className="mt-0.5 block text-[11px] leading-snug ink-muted">{hint}</span>}
      </span>
    </button>
  );
}
