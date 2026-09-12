"use client";

import { useRef } from "react";
import Link from "next/link";

import { CAPITAL_KINDS, CAPITAL_KIND_LABELS, type TradingAccount } from "@/lib/trading/accounts";
import { MARKETS, MARKET_SPECS } from "@/lib/trading/markets";

/**
 * Narrowing the history.
 *
 * A plain GET form, which is what a filter actually is: the result is a URL, so it can
 * be linked to, bookmarked and arrived at from the account overview's "View all trades"
 * without this component knowing that happened.
 *
 * The page cursor is deliberately not a field here. Changing a filter changes which
 * trades exist, so a position within the old result is meaningless — submitting starts
 * again at the newest match rather than landing in the middle of a different list.
 *
 * Submits on change, and works without JavaScript through the Apply button.
 */
export function TradeFilters({
  accounts,
  value,
}: {
  accounts: TradingAccount[];
  value: {
    account: string;
    capital: string;
    market: string;
    status: string;
    from: string;
    to: string;
  };
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const submit = () => formRef.current?.requestSubmit();

  const selectClass =
    "bg-surface border-line text-text hover:border-line-strong focus:border-line-strong h-10 min-w-0 rounded-lg border px-3 text-small transition-colors duration-150";

  const active =
    value.account || value.capital || value.market || value.status || value.from || value.to;

  return (
    <form
      ref={formRef}
      method="get"
      action="/app/trades"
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
          {MARKETS.map((market) => (
            <option key={market} value={market}>
              {MARKET_SPECS[market].label}
            </option>
          ))}
        </select>
      </label>

      <label className="flex flex-col gap-1.5">
        <span className="label text-faint">Status</span>
        <select name="status" defaultValue={value.status} onChange={submit} className={selectClass}>
          <option value="">Open and closed</option>
          <option value="open">Open</option>
          <option value="closed">Closed</option>
        </select>
      </label>

      <label className="flex flex-col gap-1.5">
        <span className="label text-faint">From</span>
        <input
          type="date"
          name="from"
          defaultValue={value.from}
          onChange={submit}
          className={selectClass}
        />
      </label>

      <label className="flex flex-col gap-1.5">
        <span className="label text-faint">To</span>
        <input
          type="date"
          name="to"
          defaultValue={value.to}
          onChange={submit}
          className={selectClass}
        />
      </label>

      <noscript>
        <button type="submit" className="text-accent h-10 px-2 text-small">
          Apply
        </button>
      </noscript>

      {active ? (
        <Link
          href="/app/trades"
          className="text-muted hover:text-text h-10 px-2 leading-10 text-small transition-colors duration-150"
        >
          Clear
        </Link>
      ) : null}
    </form>
  );
}
