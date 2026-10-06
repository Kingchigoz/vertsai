"use client";

import { X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import { cn } from "@/lib/cn";

/**
 * A modal sheet: rises from the bottom on a phone, sits centred from `sm` up.
 *
 * Built on <dialog> and showModal(), so focus is held inside, Escape closes it and the page
 * behind is inert without anything here re-implementing that.
 */
export function Sheet({
  open,
  onClose,
  title,
  description,
  children,
  className,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [closing, setClosing] = useState(false);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) {
      setClosing(true);
      dialog.close();
      const done = window.setTimeout(() => setClosing(false), 200);
      return () => window.clearTimeout(done);
    }
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        /* A click on the dialog itself, not its content, is a click on the backdrop. */
        if (event.target === event.currentTarget) onClose();
      }}
      className={cn(
        "coach-sheet bg-surface text-text border-line-strong m-0 mt-auto max-h-[85dvh] w-full max-w-none overflow-hidden rounded-t-3xl border p-0 shadow-[0_12px_32px_-12px_rgb(0_0_0/0.45)]",
        "sm:m-auto sm:max-h-[min(42rem,85dvh)] sm:w-[calc(100%-2rem)] sm:max-w-lg sm:rounded-3xl",
        className,
      )}
    >
      {/* Kept mounted while it closes, so the content leaves with the sheet rather than before it. */}
      {open || closing ? (
        <div className="flex max-h-[inherit] flex-col pb-[env(safe-area-inset-bottom)]">
          <header className="flex items-start justify-between gap-4 px-6 pt-6 pb-4">
            <div className="min-w-0">
              <h2 id={titleId} className="text-[1.125rem] font-semibold tracking-[-0.01em]">
                {title}
              </h2>
              {description ? <div className="text-muted mt-1 text-small">{description}</div> : null}
            </div>
            <button
              type="button"
              onClick={onClose}
              className="text-muted hover:text-text hover:bg-surface-raised focus-visible:ring-accent/60 -mt-1 -mr-2 inline-flex size-10 shrink-0 items-center justify-center rounded-full transition-colors focus-visible:ring-2 focus-visible:outline-none"
            >
              <X className="size-5" strokeWidth={1.75} aria-hidden="true" />
              <span className="sr-only">Close</span>
            </button>
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-4">{children}</div>
        </div>
      ) : null}
    </dialog>
  );
}
