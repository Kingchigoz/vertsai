"use client";

import { useActionState, useState } from "react";

import { Input } from "@/components/ui/Field";
import { Button } from "@/components/ui/Button";
import type { AccountDeleteState } from "@/lib/trading/accounts";

/**
 * Permanent deletion, behind a deliberate confirmation.
 *
 * The account's name has to be typed before the button becomes usable. A confirm
 * dialog is dismissed by reflex; retyping a name is a decision, and it also makes it
 * almost impossible to delete the wrong account — the name you type has to be the one
 * in front of you.
 *
 * The control is collapsed until asked for, so the destructive action is never the
 * thing a stray click lands on. The server re-checks the typed name regardless: this
 * is a convenience for the trader, not the security boundary.
 */
export function DeleteAccountForm({
  accountId,
  accountName,
  action,
}: {
  accountId: string;
  accountName: string;
  action: (
    state: AccountDeleteState,
    formData: FormData,
  ) => Promise<AccountDeleteState>;
}) {
  const [state, formAction, pending] = useActionState(action, { message: null });
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");

  const matches = typed.trim() === accountName.trim();

  if (!open) {
    return (
      <div>
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="text-muted hover:text-text border-line hover:border-line-strong rounded-full border px-5 py-2.5 text-small transition-colors duration-150"
        >
          Delete account permanently
        </button>
      </div>
    );
  }

  return (
    <form action={formAction} className="border-line max-w-lg rounded-xl border p-5">
      <input type="hidden" name="accountId" value={accountId} />

      <p className="text-[1.0625rem]">Delete this account permanently?</p>
      <p className="text-muted mt-2.5 text-small">
        This cannot be undone. Archiving keeps the account and its history instead, and
        is reversible.
      </p>

      {state.message ? (
        <p
          role="alert"
          className="border-line bg-surface text-text mt-4 rounded-lg border px-4 py-3 text-small"
        >
          {state.message}
        </p>
      ) : null}

      <label htmlFor="confirmName" className="text-muted mt-5 block text-small">
        Type <span className="text-text font-mono">{accountName}</span> to confirm
      </label>
      <Input
        id="confirmName"
        name="confirmName"
        value={typed}
        onChange={(event) => setTyped(event.target.value)}
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
        className="mt-2 w-full"
      />

      <div className="mt-5 flex flex-wrap items-center gap-4">
        <Button
          type="submit"
          variant="secondary"
          size="md"
          disabled={!matches || pending}
          className="border-accent/40 text-text disabled:opacity-40"
        >
          {pending ? "Deleting…" : "Delete permanently"}
        </Button>
        <button
          type="button"
          onClick={() => {
            setOpen(false);
            setTyped("");
          }}
          className="text-muted hover:text-text text-small transition-colors duration-150"
        >
          Cancel
        </button>
      </div>
    </form>
  );
}
