"use client";

import { useRef } from "react";

import { accountDisplayName, type TradingAccount } from "@/lib/trading/accounts";

/**
 * Which account's evidence is on screen.
 *
 * ─── Its own control, not the working scope ────────────────────────────────────────
 *
 * The scope picker elsewhere offers "All accounts" and whole capital kinds. Insights
 * cannot answer either: its evidence is read one account at a time, and money from two
 * accounts is not one figure. Offering a scope that silently meant something narrower
 * here would be worse than a separate control that means exactly what it says.
 *
 * ─── Why the account lives in the URL ──────────────────────────────────────────────
 *
 * A GET form, so choosing an account produces an address. It can be linked, bookmarked,
 * reloaded and reversed with Back — and the server resolves it against the trader's own
 * accounts on the way in, so the thing the URL carries is a request rather than a grant.
 *
 * Submits on change, and stays usable without JavaScript through the Apply button.
 */
export function InsightsAccountSelect({
  accounts,
  selectedId,
  view,
}: {
  /** Active accounts, in the order the repository returned them. */
  accounts: readonly TradingAccount[];
  selectedId: string;
  /** The peer chapter stays open when only the account scope changes. */
  view: string;
}) {
  const formRef = useRef<HTMLFormElement>(null);

  return (
    <form
      ref={formRef}
      method="get"
      action="/app/insights"
      className="flex items-center gap-3 sm:justify-end"
    >
      <input type="hidden" name="view" value={view} />

      <label htmlFor="account" className="label text-faint shrink-0">
        Account
      </label>

      <select
        id="account"
        name="account"
        key={selectedId}
        defaultValue={selectedId}
        onChange={() => formRef.current?.requestSubmit()}
        className="bg-surface border-line text-text hover:border-line-strong focus:border-line-strong h-10 min-w-0 rounded-xl border px-3 text-small transition-colors duration-150"
      >
        {accounts.map((account) => (
          <option key={account.id} value={account.id}>
            {accountDisplayName(account)}
          </option>
        ))}
      </select>

      <noscript>
        <button type="submit" className="text-accent h-10 px-2 text-small">
          Apply
        </button>
      </noscript>
    </form>
  );
}
