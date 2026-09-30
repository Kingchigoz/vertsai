"use client";

import { useActionState, useState } from "react";

import { Input } from "@/components/ui/Field";
import { Button } from "@/components/ui/Button";

/**
 * Permanent deletion of a setup, behind a deliberate confirmation.
 *
 * Collapsed until asked for, so a stray click never lands on it, and never the primary
 * way to retire a setup — archiving is, and it sits above this with a rule between them.
 *
 * The name has to be typed, the same weight Accounts asks for. A confirm dialog is
 * dismissed by reflex; retyping a name is a decision, and it also makes it very hard to
 * delete the wrong setup, because the name you type has to be the one in front of you.
 * The server re-checks it regardless: this is a courtesy to the trader, not the guard.
 */
export function DeleteSetupForm({
  setupId,
  setupName,
  action,
}: {
  setupId: string;
  setupName: string;
  action: (
    state: { message: string | null },
    formData: FormData,
  ) => Promise<{ message: string | null }>;
}) {
  const [state, formAction, pending] = useActionState(action, { message: null });
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");

  const matches = typed.trim() === setupName.trim();

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="text-muted hover:text-text border-line hover:border-line-strong h-10 rounded-full border px-5 text-small whitespace-nowrap transition-colors duration-150 max-sm:h-11 max-sm:w-full"
      >
        Delete setup permanently
      </button>
    );
  }

  return (
    <form action={formAction} className="border-line max-w-lg rounded-xl border p-5">
      <input type="hidden" name="setupId" value={setupId} />

      <p className="text-[1.0625rem]">Delete this setup permanently?</p>
      <p className="text-muted mt-2.5 text-small">
        Its rules and every screenshot attached to it are removed for good. This cannot be
        undone. Archiving keeps all of it and is reversible.
      </p>

      {state.message ? (
        <p role="alert" className="border-line bg-surface text-text mt-4 rounded-lg border px-4 py-3 text-small">
          {state.message}
        </p>
      ) : null}

      <label htmlFor="confirmName" className="text-muted mt-5 block text-small">
        Type <span className="text-text font-mono">{setupName}</span> to confirm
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
          className="border-error/50 text-text disabled:opacity-40"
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
