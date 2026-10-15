"use client";

import { useActionState, useEffect, useRef, useState } from "react";

import type { AccountDeleteState } from "@/lib/trading/accounts";

/**
 * Edit account only: archive or restore, and permanent deletion. The approved redesign
 * (King, 2026-10-14; preview `app/app/zz-account-form`), sitting under the form.
 *
 * Archive posts straight to its server action. Delete asks for the account's name in a
 * dialog, and the server re-checks the name and the refusal rules regardless.
 *
 * Codex: the server refuses deletion for trades and dependent accounts only
 * (`checkDeletable` in deleteAccountAction). This screen also refuses for Finance
 * records, as the design says; please make the server agree.
 */
export function AccountManage({
  accountId,
  accountName,
  archived,
  tradeCount,
  hasFinance,
  dependents,
  archiveAction,
  deleteAction,
}: {
  accountId: string;
  accountName: string;
  archived: boolean;
  tradeCount: number;
  hasFinance: boolean;
  dependents: string[];
  archiveAction: (formData: FormData) => Promise<void>;
  deleteAction: (state: AccountDeleteState, formData: FormData) => Promise<AccountDeleteState>;
}) {
  const [deleting, setDeleting] = useState(false);

  const refusal =
    tradeCount > 0 || hasFinance
      ? `This account still holds records (${tradeCount > 0 ? `${tradeCount} ${tradeCount === 1 ? "trade" : "trades"}` : "Finance records"}), so it cannot be deleted. Archive it instead.`
      : dependents.length > 0
        ? `${dependents.length === 1 ? "One account was" : `${dependents.length} accounts were`} created from this one (${dependents.join(", ")}), so it cannot be deleted. Archive it instead.`
        : null;

  return (
    <section className="border-line border-t pt-6">
      <h2 className="text-text text-[1.0625rem] font-semibold">
        {archived ? "Restore or remove this account" : "Archive or remove this account"}
      </h2>
      <div className="mt-4 grid gap-6 sm:grid-cols-2">
        <form action={archiveAction}>
          <input type="hidden" name="accountId" value={accountId} />
          <input type="hidden" name="status" value={archived ? "active" : "archived"} />
          <p className="text-text text-small font-medium">{archived ? "Restore account" : "Archive account"}</p>
          <p className="text-muted mt-1 text-[0.8125rem] leading-relaxed">
            {archived
              ? "Brings it back into pickers and scope selection, with everything it held."
              : "Hides it from pickers and scope selection. Nothing is deleted: its trades, statistics and phase are kept. Reversible at any time."}
          </p>
          <button
            type="submit"
            className="border-line-strong text-text hover:bg-text/5 mt-3 h-10 rounded-full border px-4 text-small font-medium transition-colors duration-150"
          >
            {archived ? "Restore account" : "Archive account"}
          </button>
        </form>
        <div>
          <p className="text-text text-small font-medium">Delete permanently</p>
          {refusal ? (
            <p className="text-muted mt-1 text-[0.8125rem] leading-relaxed [overflow-wrap:anywhere]">{refusal}</p>
          ) : (
            <>
              <p className="text-muted mt-1 text-[0.8125rem] leading-relaxed">
                Removes it for good. It holds no trades or Finance records yet.
              </p>
              <button
                type="button"
                onClick={() => setDeleting(true)}
                className="border-line text-error hover:bg-error/10 mt-3 h-10 rounded-full border px-4 text-small font-medium transition-colors duration-150"
              >
                Delete permanently
              </button>
            </>
          )}
        </div>
      </div>
      {deleting ? (
        <DeleteDialog
          accountId={accountId}
          name={accountName}
          action={deleteAction}
          onCancel={() => setDeleting(false)}
        />
      ) : null}
    </section>
  );
}

/* Delete asks for the account's name, as before. */
function DeleteDialog({
  accountId,
  name,
  action,
  onCancel,
}: {
  accountId: string;
  name: string;
  action: (state: AccountDeleteState, formData: FormData) => Promise<AccountDeleteState>;
  onCancel: () => void;
}) {
  const [state, formAction, pending] = useActionState(action, { message: null });
  const [typed, setTyped] = useState("");
  const cancel = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    cancel.current?.focus();
    const key = (e: KeyboardEvent) => e.key === "Escape" && onCancel();
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [onCancel]);
  const match = typed.trim() === name.trim();

  return (
    <div className="fixed inset-0 z-[70] grid place-items-center px-4">
      <div className="absolute inset-0 bg-black/55" onClick={onCancel} aria-hidden="true" />
      <form
        action={formAction}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="delete-account-title"
        className="bg-surface-raised border-line-strong relative w-full max-w-md rounded-2xl border p-6 shadow-2xl"
      >
        <input type="hidden" name="accountId" value={accountId} />
        <p id="delete-account-title" className="text-text text-[1.0625rem] font-semibold">
          Delete this account permanently?
        </p>
        <p className="text-muted mt-2 text-small leading-relaxed">
          This cannot be undone. Archiving keeps the account and its history instead. To confirm, type its name.
        </p>
        {state.message ? (
          <p role="alert" className="border-error/40 text-text mt-4 rounded-xl border px-3.5 py-2.5 text-small">
            {state.message}
          </p>
        ) : null}
        <label className="mt-4 block">
          <span className="text-muted text-[0.8125rem] [overflow-wrap:anywhere]">
            Type <span className="text-text font-medium">{name}</span>
          </span>
          <input
            name="confirmName"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            className="bg-bg border-line text-text hover:border-line-strong focus:border-line-strong focus-visible:outline-accent mt-1.5 h-11 w-full rounded-xl border px-3.5 text-[0.9375rem] transition-colors duration-150 focus-visible:outline-2"
          />
        </label>
        <div className="mt-6 flex justify-end gap-2">
          <button
            ref={cancel}
            type="button"
            onClick={onCancel}
            className="border-line-strong text-text hover:bg-text/5 h-10 rounded-full border px-4 text-small font-medium"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={!match || pending}
            className="bg-error h-10 rounded-full px-4 text-small font-semibold text-white disabled:opacity-40"
          >
            {pending ? "Deleting" : "Delete permanently"}
          </button>
        </div>
      </form>
    </div>
  );
}
