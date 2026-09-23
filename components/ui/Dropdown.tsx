"use client";

import { useEffect, useId, useRef, useState } from "react";

import { cn } from "@/lib/cn";

/**
 * A panel that hangs off a control and goes away when you look elsewhere.
 *
 * ─── Why this is not a <details> ───────────────────────────────────────────────────
 *
 * A disclosure opens without script, which is why the rest of the app reaches for one —
 * but it stays open until its own summary is clicked again. That is right for a panel
 * inside a page and wrong for one floating over it: a trader clicks elsewhere, expects it
 * gone, and instead it follows them down the screen. Closing on an outside press and on
 * Escape is the whole reason this holds state.
 *
 * The same reasoning, and the same two listeners, as AccountActionsMenu — which is where
 * this pattern was already written by hand. It lives here now so the next menu does not
 * become a third copy.
 *
 * ─── How a child says "this should close it" ───────────────────────────────────────
 *
 * With `data-dismiss`, not with a callback. The contents are rendered on the server —
 * they are links built from the page's own URLs — so a function cannot be handed down to
 * them. An attribute crosses that boundary as data, and it lets one panel hold both kinds
 * of control: a month that closes when chosen, and a year arrow beside it that steps the
 * panel without dismissing it.
 *
 * ─── Focus ────────────────────────────────────────────────────────────────────────
 *
 * Escape returns focus to the trigger, because that is where the trader was before they
 * opened it. The trigger carries aria-expanded so the state is announced rather than
 * merely drawn.
 */
export function Dropdown({
  trigger,
  label,
  children,
  defaultOpen = false,
  triggerClassName,
  panelClassName,
  className,
}: {
  /** What the control looks like. Rendered inside the button. */
  trigger: React.ReactNode;
  /** Accessible name for the control. */
  label: string;
  children: React.ReactNode;
  /**
   * Whether it starts open.
   *
   * The month picker uses this: stepping a year is a navigation, and the panel has to
   * survive it, so the page says in the URL that it was open.
   */
  defaultOpen?: boolean;
  triggerClassName?: string;
  panelClassName?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const holder = useRef<HTMLDivElement>(null);
  const control = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;

    /*
     * pointerdown rather than click: a press that begins outside should dismiss, even if
     * the pointer is released somewhere else. A press that begins *inside* is left alone,
     * so selecting an option is never cut short by the panel closing under it.
     */
    const away = (event: PointerEvent) => {
      if (!holder.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      control.current?.focus();
    };

    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  return (
    <div ref={holder} className={cn("relative", className)}>
      <button
        ref={control}
        type="button"
        onClick={() => setOpen((was) => !was)}
        aria-expanded={open}
        aria-haspopup="true"
        aria-controls={open ? panelId : undefined}
        aria-label={label}
        className={triggerClassName}
      >
        {trigger}
      </button>

      {open ? (
        <div
          id={panelId}
          /* Anything marked as dismissing closes on the way out, not only on the way in. */
          onClick={(event) => {
            if ((event.target as HTMLElement).closest("[data-dismiss]")) setOpen(false);
          }}
          className={panelClassName}
        >
          {children}
        </div>
      ) : null}
    </div>
  );
}
