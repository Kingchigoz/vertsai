"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Trash2 } from "lucide-react";

/**
 * Delete, with a step in between.
 *
 * ─── Why the confirmation is inline and not a dialog ───────────────────────────────
 *
 * The thing being deleted stays on screen, in place, while the question is asked. A modal
 * would cover the list and ask "delete this note?" about something the trader can no
 * longer see — which is exactly when a person confirms the wrong row.
 *
 * The destructive button is the second one and is never the default focus, so a stray
 * Enter after opening the confirmation does not delete anything. Cancel simply closes it;
 * nothing has been sent to the server until Delete is pressed, because the form is only
 * rendered in the confirming state.
 */
export function ConfirmDelete({
  action,
  idName,
  id,
  label,
  question,
  consequence,
}: {
  action: (form: FormData) => void | Promise<void>;
  /** The form field the server action reads the id from. */
  idName: string;
  id: string;
  /** Accessible name for the initial button, e.g. "Delete Desk review". */
  label: string;
  question: string;
  consequence: string;
}) {
  const [confirming, setConfirming] = useState(false);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    if (confirming) cancelRef.current?.focus();
  }, [confirming]);

  if (!confirming) {
    return (
      <button
        type="button"
        onClick={() => setConfirming(true)}
        aria-label={label}
        className="text-faint hover:text-error ease-out-soft inline-flex size-8 items-center justify-center rounded-lg transition-colors duration-150"
      >
        <Trash2 className="size-4" aria-hidden="true" />
      </button>
    );
  }

  return (
    <div
      role="alertdialog"
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      onKeyDown={(event) => {
        if (event.key === "Escape") setConfirming(false);
      }}
      className="border-line bg-surface-raised flex flex-col gap-2 rounded-xl border p-3 text-left"
    >
      <p id={titleId} className="text-text text-[0.875rem] font-medium">{question}</p>
      <p id={descriptionId} className="text-muted text-[0.8125rem]">{consequence}</p>

      <div className="mt-1 flex items-center gap-2">
        <button
          ref={cancelRef}
          type="button"
          onClick={() => setConfirming(false)}
          className="border-line-strong text-text hover:bg-surface ease-out-soft inline-flex h-8 items-center rounded-lg border px-3 text-[0.8125rem] transition-colors duration-150"
        >
          Cancel
        </button>

        <form action={action}>
          <input type="hidden" name={idName} value={id} />
          <button
            type="submit"
            className="bg-error ease-out-soft inline-flex h-8 items-center rounded-lg px-3 text-[0.8125rem] font-medium text-white transition-opacity duration-150 hover:opacity-90"
          >
            Delete
          </button>
        </form>
      </div>
    </div>
  );
}
