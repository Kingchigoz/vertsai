"use client";

import { useEffect, useId, useRef, useState } from "react";
import { MoreHorizontal } from "lucide-react";

import { cn } from "@/lib/cn";

/**
 * Everything else this account can do.
 *
 * ─── Why they are behind a button ──────────────────────────────────────────────────
 *
 * Adding a trade, starting a funded account from this one, counting trading days: real
 * actions, none of them the reason someone opened the page. Standing in the header as
 * three buttons they competed with the account's name and with the balance below it, and
 * the header stopped reading as an identity and started reading as a toolbar. Behind one
 * mark they are a click away and nothing is lost.
 *
 * ─── Why this is a client component ────────────────────────────────────────────────
 *
 * A <details> element opens without script, which is why the rest of the app uses one for
 * disclosure — but it also stays open until its own summary is clicked again. That is
 * tolerable for a panel inside a page and wrong for a menu floating over one: a trader
 * clicks elsewhere, expects it gone, and it follows them down the page. Closing on an
 * outside press and on Escape is the whole reason for the state.
 *
 * It owns no actions of its own. What it lists is passed in, because which of them apply
 * depends on the account, and the page is what knows the account.
 */
export function AccountActionsMenu({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const holder = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useId();

  useEffect(() => {
    if (!open) return;

    const away = (event: PointerEvent) => {
      if (!holder.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        /* Put focus back where it came from, or a keyboard user is dropped at the top of the page. */
        trigger.current?.focus();
      }
    };

    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  return (
    <div ref={holder} className="relative">
      <button
        ref={trigger}
        type="button"
        onClick={() => setOpen((was) => !was)}
        aria-expanded={open}
        aria-controls={open ? panel : undefined}
        aria-label="More for this account"
        className={cn(
          "border-line-strong bg-surface text-muted hover:text-text flex size-8 items-center justify-center rounded-lg border transition-colors duration-150 max-sm:size-11",
          open && "text-text",
        )}
      >
        <MoreHorizontal className="size-4" strokeWidth={2} aria-hidden="true" />
      </button>

      {/*
       * Closed on the way out as well as on the way in: anything inside is a link or a
       * submit, and leaving the menu standing over the page it just navigated is the same
       * bug as not closing on an outside press.
       */}
      {open ? (
        <div
          id={panel}
          onClick={() => setOpen(false)}
          className="border-line-strong bg-surface absolute top-full right-0 z-30 mt-2 w-60 rounded-xl border p-1.5 shadow-[0_16px_48px_-12px_rgba(0,0,0,0.75)]"
        >
          {children}
        </div>
      ) : null}
    </div>
  );
}

/**
 * One row in that menu.
 *
 * A class rather than a component, because one of the rows is a form's submit button and
 * the rest are links, and wrapping each kind would produce two components that must be
 * kept looking identical by hand.
 */
export const ACCOUNT_MENU_ROW =
  "hover:bg-surface-raised text-muted hover:text-text flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-small transition-colors duration-150";
