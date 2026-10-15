"use client";

import Link from "next/link";
import { useId, useState } from "react";
import { ListFilter } from "lucide-react";

import { cn } from "@/lib/cn";
import { CAPITAL_KINDS, CAPITAL_KIND_LABELS } from "@/lib/trading/accounts";
import { MARKETS } from "@/lib/trading/markets";
import { marketLabel } from "@/components/app/trades/trades-ui";
import type { TradesListContext } from "@/lib/trades-navigation";
import { FIELD_CLASS, TabLabel, TAB_CLASS, TAB_NAV_CLASS, TAB_OFF, TAB_ON, VIEW_TABS, viewTabHref } from "@/components/app/trades/TradesStates";

/*
 * The Trades list's view tabs and filter toolbar.
 *
 * Presentation only. Every control turns the full set of current filters, plus the one
 * change, into raw URL parameters and hands them to the controller, which validates and
 * navigates. Nothing here decides what a filter means.
 */

/** A filter that is set reads as set: the accent border replaces the plain one. */
const ACTIVE_FIELD_CLASS = FIELD_CLASS.replace("border-line ", "border-accent/40 ");
const fieldClass = (set: boolean) => (set ? ACTIVE_FIELD_CLASS : FIELD_CLASS);

const RANGE_ERROR = "End day must be on or after start day.";

type RawParams = Record<string, string>;

/** The list's current filters as raw URL parameters. A value of "" in `changes` removes that key. */
export function rawFilterParams(context: TradesListContext, changes: RawParams = {}): RawParams {
  const raw: RawParams = {};
  if (context.view !== "log") raw.view = context.view;
  if (context.account) raw.account = context.account;
  if (context.capital) raw.capital = context.capital;
  if (context.market) raw.market = context.market;
  if (context.view === "log" && context.status) raw.status = context.status;
  if (context.from) raw.from = context.from;
  if (context.to) raw.to = context.to;
  if (context.sort !== "newest") raw.sort = context.sort;
  if (context.size !== 10) raw.size = String(context.size);
  for (const [key, value] of Object.entries(changes)) {
    if (value === "") delete raw[key];
    else raw[key] = value;
  }
  return raw;
}

/** How many of the narrowing filters are on. Sort and page size are not filters. */
export function activeFilterCount(context: TradesListContext): number {
  return [context.account, context.capital, context.market, context.view === "log" ? context.status : null, context.from, context.to]
    .filter(Boolean).length;
}

export function TradesViewTabs({
  context,
  onLinkClick,
}: {
  context: TradesListContext;
  onLinkClick?: (event: React.MouseEvent<HTMLAnchorElement>, href: string) => void;
}) {
  return (
    <nav aria-label="Trade views" className={TAB_NAV_CLASS}>
      {VIEW_TABS.map((tab) => {
        const active = tab.view === context.view;
        const href = viewTabHref(context, tab.view);
        return (
          <Link
            key={tab.view}
            href={href}
            prefetch={false}
            aria-label={tab.label}
            aria-current={active ? "page" : undefined}
            onClick={onLinkClick ? (event) => onLinkClick(event, href) : undefined}
            className={cn(TAB_CLASS, active ? TAB_ON : TAB_OFF)}
          >
            <TabLabel tab={tab} />
          </Link>
        );
      })}
    </nav>
  );
}

function Field({ label, htmlFor, className, children }: { label: string; htmlFor: string; className?: string; children: React.ReactNode }) {
  return (
    <div className={className}>
      <label htmlFor={htmlFor} className="text-faint sr-only text-[0.75rem] xl:not-sr-only xl:mb-1.5 xl:block">{label}</label>
      {children}
    </div>
  );
}

export function TradesFilters({
  context,
  accounts,
  onApplyFilters,
  hideClear = false,
}: {
  context: TradesListContext;
  accounts: { id: string; name: string }[];
  onApplyFilters: (raw: RawParams) => string | null;
  /** True while the empty state offers its own Clear filters button. */
  hideClear?: boolean;
}) {
  const uid = useId();
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState(context.from ?? "");
  const [to, setTo] = useState(context.to ?? "");
  const invalidAtLoad = context.from && context.to && context.from > context.to ? RANGE_ERROR : null;
  const [rangeError, setRangeError] = useState<string | null>(invalidAtLoad);
  const active = activeFilterCount(context);

  const apply = (changes: RawParams) => {
    const error = onApplyFilters(rawFilterParams(context, changes));
    setRangeError(error);
  };
  const dateChange = (key: "from" | "to", value: string) => {
    if (key === "from") setFrom(value); else setTo(value);
    if (value) apply({ [key]: value });
  };
  /* An emptied field is applied when the trader leaves it, not while they are mid-edit. */
  const dateBlur = (key: "from" | "to", value: string) => {
    if (!value && context[key]) apply({ [key]: "" });
  };
  const clear = () => {
    setFrom("");
    setTo("");
    setRangeError(null);
    onApplyFilters(rawFilterParams(context, { account: "", capital: "", market: "", status: "", from: "", to: "" }));
  };

  const errorId = `${uid}-range-error`;
  const idOf = (name: string) => `${uid}-${name}`;

  return (
    <div className="mt-5">
      {/* Tablet: one toolbar holding every filter. Desktop: a rail beside the ledger, each control under its label. */}
      <div className="flex flex-wrap items-center gap-2 md:rounded-2xl md:bg-surface/40 md:p-2 md:shadow-[0_0_0_1px_var(--color-line)] xl:flex-col xl:flex-nowrap xl:items-stretch xl:gap-4 xl:p-5">
        <p className="hidden items-center gap-2 text-small font-medium xl:flex">
          <ListFilter className="text-muted size-4" strokeWidth={1.75} aria-hidden="true" />
          Filter trades
        </p>
        {/* Phones fold the narrowing filters behind one button; sort stays in reach. */}
        <button
          type="button"
          aria-expanded={open}
          aria-controls={idOf("panel")}
          onClick={() => setOpen((value) => !value)}
          className="border-line-strong text-text hover:bg-surface-raised ease-out-soft inline-flex h-11 cursor-pointer items-center gap-2 rounded-lg border px-3.5 text-small transition-colors duration-150 md:hidden"
        >
          <ListFilter className="size-4" strokeWidth={1.75} aria-hidden="true" />
          Filters{active > 0 ? <span className="bg-accent/15 text-accent-ink rounded-md px-1.5 text-[0.75rem] tabular-nums">{active}</span> : null}
        </button>

        <div id={idOf("panel")} className={cn("w-full flex-wrap items-center gap-2 max-md:order-last md:contents", open ? "flex" : "hidden")}>
          <Field label="Account" htmlFor={idOf("account")} className="max-md:w-full xl:w-full">
            <select id={idOf("account")} value={context.account ?? ""} onChange={(e) => apply({ account: e.target.value })} className={cn(fieldClass(Boolean(context.account)), "w-full max-md:h-11 md:w-36 xl:w-full")}>
              <option value="">All accounts</option>
              {accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}
            </select>
          </Field>
          <Field label="Capital" htmlFor={idOf("capital")} className="max-md:w-full xl:w-full">
            <select id={idOf("capital")} value={context.capital ?? ""} onChange={(e) => apply({ capital: e.target.value })} className={cn(fieldClass(Boolean(context.capital)), "w-full max-md:h-11 md:w-32 xl:w-full")}>
              <option value="">All capital</option>
              {CAPITAL_KINDS.map((kind) => <option key={kind} value={kind}>{CAPITAL_KIND_LABELS[kind]}</option>)}
            </select>
          </Field>
          <Field label="Market" htmlFor={idOf("market")} className="max-md:w-full xl:w-full">
            <select id={idOf("market")} value={context.market ?? ""} onChange={(e) => apply({ market: e.target.value })} className={cn(fieldClass(Boolean(context.market)), "w-full max-md:h-11 md:w-32 xl:w-full")}>
              <option value="">All markets</option>
              {MARKETS.map((market) => <option key={market} value={market}>{marketLabel(market)}</option>)}
            </select>
          </Field>
          {context.view === "log" ? (
            <Field label="Status" htmlFor={idOf("status")} className="max-md:w-full xl:w-full">
              <select id={idOf("status")} value={context.status ?? ""} onChange={(e) => apply({ status: e.target.value })} className={cn(fieldClass(Boolean(context.status)), "w-full max-md:h-11 md:w-32 xl:w-full")}>
                <option value="">Any status</option>
                <option value="open">Open</option>
                <option value="closed">Closed</option>
              </select>
            </Field>
          ) : null}
          <div role="group" aria-label="Date range" className="flex shrink-0 items-center gap-2 max-md:w-full xl:flex-col xl:items-stretch xl:gap-4">
            <span aria-hidden="true" className="label text-faint max-md:hidden xl:hidden">Days</span>
            <Field label="From day" htmlFor={idOf("from")} className="max-md:flex-1">
              <input id={idOf("from")} type="date" value={from} max={to || undefined} onChange={(e) => dateChange("from", e.target.value)} onBlur={(e) => dateBlur("from", e.target.value)} className={cn(fieldClass(Boolean(context.from)), "w-full max-md:h-11 md:w-36 xl:w-full")} />
            </Field>
            <span aria-hidden="true" className="text-faint text-small xl:hidden">to</span>
            <Field label="To day" htmlFor={idOf("to")} className="max-md:flex-1">
              <input
                id={idOf("to")}
                type="date"
                value={to}
                min={from || undefined}
                aria-invalid={rangeError ? true : undefined}
                aria-describedby={rangeError ? errorId : undefined}
                onChange={(e) => dateChange("to", e.target.value)}
                onBlur={(e) => dateBlur("to", e.target.value)}
                className={cn(fieldClass(Boolean(context.to)), "w-full max-md:h-11 md:w-36 xl:w-full", rangeError && "border-error")}
              />
            </Field>
          </div>
          {active > 0 && !hideClear ? (
            <button type="button" onClick={clear} className="text-muted hover:text-text ease-out-soft h-10 cursor-pointer rounded-lg px-2 text-small underline-offset-4 transition-colors duration-150 hover:underline max-md:h-11 xl:self-start xl:px-0">
              Clear filters
            </button>
          ) : null}
        </div>

        <Field label="Sort" htmlFor={idOf("sort")} className="ml-auto xl:ml-0 xl:border-line xl:border-t xl:pt-4">
          <select id={idOf("sort")} value={context.sort} onChange={(e) => apply({ sort: e.target.value === "newest" ? "" : e.target.value })} className={cn(FIELD_CLASS, "max-md:h-11 md:w-36 xl:w-full")}>
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
          </select>
        </Field>
      </div>
      {rangeError ? <p id={errorId} role="alert" className="text-error mt-2 text-small">{rangeError}</p> : null}
    </div>
  );
}
