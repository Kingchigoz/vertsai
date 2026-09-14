"use client";

import { useRef } from "react";
import Link from "next/link";

import { CAPITAL_KINDS, CAPITAL_KIND_LABELS, type TradingAccount } from "@/lib/trading/accounts";
import { MARKET_SPECS } from "@/lib/trading/markets";
import {
  ACCOUNT_STATES,
  ACCOUNT_STATE_LABELS,
  FILTERABLE_MARKETS,
  hasAnyAccountFilter,
  type AccountFilters as Values,
} from "@/lib/trading/account-filters";

/**
 * Narrowing the account directory.
 *
 * The same control the Trades page uses, minus the dates: a plain GET form, so the
 * result is a URL that can be linked to and bookmarked, and so it works with JavaScript
 * off through the Apply button.
 *
 * Account names the trader's own accounts and nothing else. Which kind of money an
 * account holds is the Money filter's question, and putting "Evaluation" in both would
 * give a trader two ways to ask one thing and no way to tell which one they used.
 */
export function AccountFilters({
  accounts,
  value,
}: {
  accounts: readonly TradingAccount[];
  value: Values;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const submit = () => formRef.current?.requestSubmit();

  const selectClass =
    "bg-surface border-line text-text hover:border-line-strong focus:border-line-strong h-10 min-w-0 rounded-lg border px-3 text-small transition-colors duration-150";

  return (
    <form
      ref={formRef}
      method="get"
      action="/app/accounts"
      className="border-line flex flex-wrap items-end gap-x-3 gap-y-4 rounded-xl border px-4 py-3.5"
    >
      <label className="flex flex-col gap-1.5">
        <span className="label text-faint">Account</span>
        <select name="account" defaultValue={value.account} onChange={submit} className={selectClass}>
          <option value="">All accounts</option>
          {accounts.map((account) => (
            <option key={account.id} value={account.id}>
              {account.propFirm ? `${account.propFirm} — ` : ""}
              {account.name}
            </option>
          ))}
        </select>
      </label>

      <label className="flex flex-col gap-1.5">
        <span className="label text-faint">Money</span>
        <select name="capital" defaultValue={value.capital} onChange={submit} className={selectClass}>
          <option value="">Any kind</option>
          {CAPITAL_KINDS.map((kind) => (
            <option key={kind} value={kind}>
              {CAPITAL_KIND_LABELS[kind]}
            </option>
          ))}
        </select>
      </label>

      <label className="flex flex-col gap-1.5">
        <span className="label text-faint">Market</span>
        <select name="market" defaultValue={value.market} onChange={submit} className={selectClass}>
          <option value="">All markets</option>
          {FILTERABLE_MARKETS.map((market) => (
            <option key={market} value={market}>
              {MARKET_SPECS[market].label}
            </option>
          ))}
        </select>
      </label>

      <label className="flex flex-col gap-1.5">
        <span className="label text-faint">Status</span>
        <select name="status" defaultValue={value.status} onChange={submit} className={selectClass}>
          <option value="">All statuses</option>
          {ACCOUNT_STATES.map((state) => (
            <option key={state} value={state}>
              {ACCOUNT_STATE_LABELS[state]}
            </option>
          ))}
        </select>
      </label>

      <noscript>
        <button type="submit" className="text-accent h-10 px-2 text-small">
          Apply
        </button>
      </noscript>

      {hasAnyAccountFilter(value) ? (
        <Link
          href="/app/accounts"
          className="text-muted hover:text-text h-10 px-2 leading-10 text-small transition-colors duration-150"
        >
          Clear
        </Link>
      ) : null}
    </form>
  );
}
