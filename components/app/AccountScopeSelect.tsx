"use client";

import { useRef } from "react";

import { CAPITAL_KINDS, CAPITAL_KIND_LABELS, type TradingAccount } from "@/lib/trading/accounts";
import { serialiseScope, type AccountScope } from "@/lib/trading/scope";

/**
 * Which accounts the trader is currently working in.
 *
 * Phase 1 ships the control and its persistence; Trades, Calendar and Home mount this
 * same component in later phases so there is one definition of scope in the product
 * rather than three.
 *
 * "All accounts" is offered, but it never implies one figure — resolving it hands a
 * view several accounts, and the totals type keeps their money in separate segments.
 * Selecting a capital kind is offered for the same reason: it is the widest scope that
 * can honestly produce a single number.
 *
 * Submits on change with no Save button, and degrades to a normal form post without
 * JavaScript.
 */
export function AccountScopeSelect({
  scope,
  accounts,
  action,
}: {
  scope: AccountScope;
  accounts: TradingAccount[];
  action: (formData: FormData) => void;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const active = accounts.filter((account) => account.status === "active");

  return (
    <form ref={formRef} action={action} className="flex items-center gap-3">
      <label htmlFor="scope" className="label text-faint shrink-0">
        Working scope
      </label>

      <select
        id="scope"
        name="scope"
        defaultValue={serialiseScope(scope)}
        onChange={() => formRef.current?.requestSubmit()}
        className="bg-surface border-line text-text hover:border-line-strong focus:border-line-strong h-10 min-w-0 rounded-xl border px-3 text-small transition-colors duration-150"
      >
        <option value="all">All accounts</option>

        <optgroup label="By kind">
          {CAPITAL_KINDS.map((kind) => (
            <option key={kind} value={`capital:${kind}`}>
              {CAPITAL_KIND_LABELS[kind]} accounts
            </option>
          ))}
        </optgroup>

        {active.length > 0 ? (
          <optgroup label="One account">
            {active.map((account) => (
              <option key={account.id} value={`account:${account.id}`}>
                {account.propFirm ? `${account.propFirm} — ` : ""}
                {account.name}
              </option>
            ))}
          </optgroup>
        ) : null}
      </select>

      <noscript>
        <button type="submit" className="text-accent text-small">
          Apply
        </button>
      </noscript>
    </form>
  );
}
