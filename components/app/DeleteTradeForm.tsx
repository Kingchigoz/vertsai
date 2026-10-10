"use client";

import { useActionState, useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/Button";

/**
 * Permanent deletion of one trade, behind a deliberate confirmation.
 *
 * Collapsed until asked for, so a stray click never lands on it, and the confirmation
 * states what is going and what is staying. Deleting an account makes a trader retype
 * its name because it can take years of history with it; a single trade is one record
 * they are looking at, and asking them to transcribe an id would be ceremony rather
 * than care. An explicit second action is the honest weight for this.
 *
 * There is one deletion path in the product and this is a button on it — the server
 * action re-reads the trade beneath the session's own uid and removes exactly that one
 * document. Nothing cascades, and no account or other trade is touched.
 */
export function DeleteTradeForm({
  tradeId,
  summary,
  action,
}: {
  tradeId: string;
  /** What is about to disappear, in the trader's own terms. */
  summary: string;
  action: (
    state: { message: string | null },
    formData: FormData,
  ) => Promise<{ message: string | null }>;
}) {
  const [state, formAction, pending] = useActionState(action, { message: null });
  const [open, setOpen] = useState(false);
  // The button and the confirmation replace each other, so focus moves with them instead of
  // falling to <body>: into the confirmation on "Keep it", and back to this button after.
  const returnFocus = useRef(false);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open && returnFocus.current) { returnFocus.current = false; trigger.current?.focus(); }
  }, [open]);

  if (!open) {
    return (
      <button
        ref={trigger}
        type="button"
        onClick={() => setOpen(true)}
        className="text-muted hover:text-text border-line hover:border-line-strong rounded-full border px-5 py-2.5 text-small transition-colors duration-150"
      >
        Delete this trade
      </button>
    );
  }

  return (
    <form action={formAction} className="border-line max-w-lg rounded-xl border p-5">
      <input type="hidden" name="tradeId" value={tradeId} />
      <input type="hidden" name="confirm" value="delete" />

      <p className="text-[1.0625rem]">Delete {summary}?</p>
      <p className="text-muted mt-2.5 text-small">
        This removes the trade and its fills permanently and cannot be undone. The
        account it belonged to is not changed, and no other trade is affected.
      </p>

      {state.message ? (
        <p
          role="alert"
          className="border-line bg-surface text-text mt-4 rounded-lg border px-4 py-3 text-small"
        >
          {state.message}
        </p>
      ) : null}

      <div className="mt-5 flex flex-wrap items-center gap-4">
        <Button
          type="submit"
          variant="secondary"
          size="md"
          disabled={pending}
          className="border-error/40! text-error! hover:bg-error/10"
        >
          {pending ? "Deleting…" : "Delete permanently"}
        </Button>
        <button
          type="button"
          autoFocus
          onClick={() => { returnFocus.current = true; setOpen(false); }}
          className="text-muted hover:text-text min-h-10 px-1 text-small transition-colors duration-150"
        >
          Keep it
        </button>
      </div>
    </form>
  );
}
