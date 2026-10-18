"use client";

/*
 * The header on every Finance tab (approved redesign, King 2026-10-14; preview
 * `app/app/zz-fin-overview`): the account, whose name is the switcher; one line on what it is;
 * its standing all time (how far past break-even a funded account is, or how far to go; what an
 * evaluation has cost; a personal account's net cash flow, never green or red); then plain tabs,
 * with a note only where something waits, and the period as a row of choices.
 *
 * The view is serializable and prepared on the server (finance-standing). The loading frame draws
 * this same header from the view it last saw for the account, so moving between tabs never
 * changes it.
 *
 * Motion: the break-even line fills once (480ms); the account list opens from its trigger (150ms).
 * Tab and period changes are instant. Reduced motion: nothing moves.
 */

import Link from "next/link";
import { useSectionEntered } from "@/components/app/useSectionEntered";
import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";

import { cn } from "@/lib/cn";
import type { CapitalKind } from "@/lib/trading/accounts";
import { formatMoney, formatPnl } from "@/lib/trading/money";
import type { FinancePeriodKey } from "@/lib/trading/finance-period";

import { financeHref, tabAfterSwitch, type FinanceTab } from "@/app/app/finance/finance-tabs";

import { useShellAccounts } from "./shell-accounts";

export interface FinanceHeaderView {
  accountId: string;
  name: string;
  line: string;
  standing:
    | {
        kind: "funded";
        currency: string;
        investedMinor: number;
        recoveredMinor: number;
        remainingMinor: number;
        surplusMinor: number;
        progress: number | null;
        since: string | null;
        source: { name: string; costMinor: number } | null;
        excluded: string | null;
      }
    | { kind: "evaluation"; currency: string; spentMinor: number; attempts: number; passedOn: number | null; became: string | null }
    | { kind: "cash"; currency: string; netMinor: number; depositedMinor: number; withdrawnMinor: number; expensesMinor: number }
    | null;
  tab: FinanceTab;
  tabs: { id: FinanceTab; label: string; href: string; note: { text: string; warn?: boolean } | null }[];
  period: { key: FinancePeriodKey; label: string; described: string };
  periods: { key: FinancePeriodKey; label: string; href: string }[];
  excluded: { count: number; currency: string } | null;
}

const SHORT: Record<FinancePeriodKey, string> = {
  "this-month": "Month",
  "last-3-months": "3 months",
  "this-year": "Year",
  "last-12-months": "12 months",
  "last-year": "Last year",
  all: "All time",
};
const KIND_LABEL: Record<CapitalKind, string> = { funded: "Funded", evaluation: "Evaluation", cash: "Personal" };
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dayOf = (on: string) => `${Number(on.slice(8))} ${MONTHS[Number(on.slice(5, 7)) - 1]}`;

export const FINANCE_MOTION = `
.fn-fill { transform-origin: left; animation: fn-fill 480ms cubic-bezier(0.23,1,0.32,1) both; animation-delay: 120ms; }
@keyframes fn-fill { from { transform: scaleX(0); } }
.fn-grow { transform-origin: var(--o, bottom); animation: fn-grow 320ms cubic-bezier(0.23,1,0.32,1) both; animation-delay: var(--d, 0ms); }
@keyframes fn-grow { from { transform: scaleY(0); } }
.fn-pop { transform-origin: top left; animation: fn-pop 150ms cubic-bezier(0.23,1,0.32,1) both; }
@keyframes fn-pop { from { opacity: 0; transform: scale(0.97); } }
.fn-tip { opacity: 0; transform: translateY(4px); transition: opacity 150ms ease, transform 150ms cubic-bezier(0.23,1,0.32,1); pointer-events: none; }
.fn-month:focus-visible .fn-tip { opacity: 1; transform: none; }
@media (hover: hover) and (pointer: fine) { .fn-month:hover .fn-tip { opacity: 1; transform: none; } .fn-row:hover { background-color: color-mix(in oklab, var(--color-text) 3%, transparent); } }
@media (prefers-reduced-motion: reduce) { .fn-fill, .fn-grow, .fn-pop { animation: none; } .fn-tip { transition: none; } }
`;

/* What the loading frame last saw for each account, so it draws the same header (this tab only). */
const remembered = new Map<string, FinanceHeaderView>();
export function rememberedHeader(accountId: string): FinanceHeaderView | null {
  return remembered.get(accountId) ?? null;
}

export function FinanceHeader({ view, loading = false }: { view: FinanceHeaderView; loading?: boolean }) {
  const entered = useSectionEntered(loading ? "finance-loading" : "finance");
  useEffect(() => {
    if (!loading && view.standing) remembered.set(view.accountId, view);
  }, [view, loading]);

  return (
    <div data-entered={entered ? "" : undefined}>
      <style>{FINANCE_MOTION}</style>
      <header className="grid gap-x-12 gap-y-6 xl:grid-cols-[minmax(0,1fr)_minmax(22rem,34rem)] xl:items-end">
        <div className="min-w-0">
          <p className="text-faint text-[0.8125rem]">Finance</p>
          <AccountSwitcher view={view} />
          <p className="text-muted mt-2 text-[0.9375rem] [overflow-wrap:anywhere]">{view.line}</p>
        </div>
        {view.standing ? <Standing standing={view.standing} animate={!loading} /> : <StandingPlaceholder />}
      </header>

      {/* Tabs (left) and period (right) share one rule. */}
      <div className="border-line mt-7 flex flex-col-reverse gap-3 border-b lg:flex-row lg:items-end lg:justify-between lg:gap-8">
        <nav aria-label="Finance" className="-mb-px flex min-w-0 gap-6 overflow-x-auto [scrollbar-width:none]">
          {view.tabs.map((t) => (
            <Link
              key={t.id}
              href={t.href}
              aria-current={t.id === view.tab ? "page" : undefined}
              className={cn(
                "flex shrink-0 items-baseline gap-1.5 border-b-2 pb-3 text-[0.9375rem] transition-colors duration-150",
                t.id === view.tab ? "border-accent text-text font-medium" : "text-muted hover:text-text border-transparent",
              )}
            >
              {t.label}
              {t.note ? <span className={cn("text-[0.75rem] tabular-nums", t.note.warn ? "text-caution" : "text-faint")}>{t.note.text}</span> : null}
            </Link>
          ))}
        </nav>
        <div role="group" aria-label="Period" className="flex min-w-0 gap-1 overflow-x-auto pb-2 [scrollbar-width:none] lg:pb-2.5">
          {view.periods.map((p) => (
            <Link
              key={p.key}
              href={p.href}
              aria-current={p.key === view.period.key ? "true" : undefined}
              aria-label={p.label}
              className={cn(
                "flex h-8 shrink-0 items-center rounded-full px-3 text-[0.8125rem] font-medium transition-colors duration-150",
                p.key === view.period.key ? "bg-text text-bg" : "text-muted hover:text-text hover:bg-text/[0.06]",
              )}
            >
              {SHORT[p.key]}
            </Link>
          ))}
        </div>
      </div>
      <p className="text-faint mt-3 text-[0.75rem] tabular-nums">
        {view.period.label}
        {view.period.key === "all" ? "" : `, ${view.period.described}`}
      </p>

      {view.excluded ? (
        <p role="status" className="border-caution/40 bg-caution/10 text-muted mt-4 rounded-xl border px-4 py-2.5 text-[0.8125rem]">
          {/* Rare: a record not in the account's currency, or one that cannot be read. Kept out of everything, and said. */}
          {view.excluded.count === 1 ? "1 record could not be used" : `${view.excluded.count} records could not be used`}: not in {view.excluded.currency}, or unreadable.{" "}
          {view.excluded.count === 1 ? "It is" : "They are"} left out of every figure and list on these pages.
        </p>
      ) : null}
    </div>
  );
}

/* The account's name is the switcher: one click shows every account, grouped by kind. */
function AccountSwitcher({ view }: { view: FinanceHeaderView }) {
  const [open, setOpen] = useState(false);
  /* The accounts the layout read; switching keeps the tab when the next account has it. */
  const accounts = useShellAccounts().map((a) => ({ ...a, href: financeHref(tabAfterSwitch(view.tab, a.kind), { account: a.id, period: view.period.key }) }));
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (ev: MouseEvent | KeyboardEvent) => {
      if (ev instanceof KeyboardEvent ? ev.key === "Escape" : !box.current?.contains(ev.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);
  return (
    <div ref={box} className="relative mt-1 max-w-full">
      <h1 className="text-text min-w-0 text-[clamp(1.875rem,3vw,2.625rem)] leading-[1.1] font-semibold tracking-[-0.03em]">
        <button type="button" aria-haspopup="true" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="group flex max-w-full min-w-0 items-center gap-2 rounded-lg text-left">
          <span className="min-w-0 truncate" title={view.name}>
            {view.name}
          </span>
          <ChevronDown className={cn("text-muted group-hover:text-text size-6 shrink-0 transition-transform duration-150", open && "rotate-180")} aria-hidden="true" />
          <span className="sr-only">, choose another account</span>
        </button>
      </h1>
      {open ? (
        <div className="fn-pop bg-surface-raised border-line-strong absolute top-full left-0 z-30 mt-2 max-h-[60vh] w-[min(22rem,calc(100vw-2rem))] overflow-y-auto rounded-xl border p-1.5 shadow-xl">
          {(["funded", "evaluation", "cash"] as CapitalKind[]).map((k) => {
            const group = accounts.filter((a) => a.kind === k);
            return group.length ? (
              <div key={k} className="py-1">
                <p className="text-faint px-2.5 pb-1 text-[0.6875rem]">{KIND_LABEL[k]}</p>
                {group.map((a) => (
                  <Link
                    key={a.id}
                    href={a.href}
                    onClick={() => setOpen(false)}
                    aria-current={a.id === view.accountId ? "true" : undefined}
                    className="hover:bg-text/[0.06] flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[0.875rem]"
                  >
                    <span className="text-text min-w-0 flex-1 truncate">{a.name}</span>
                    {a.id === view.accountId ? <Check className="text-accent size-4 shrink-0" aria-hidden="true" /> : null}
                  </Link>
                ))}
              </div>
            ) : null;
          })}
        </div>
      ) : null}
    </div>
  );
}

const money = (minor: number, currency: string) => formatMoney({ minor, currency });
const signed = (minor: number, currency: string) => formatPnl({ minor, currency });

/* The account's standing, all time: the one answer each kind of account is about. */
function Standing({ standing: s, animate }: { standing: NonNullable<FinanceHeaderView["standing"]>; animate: boolean }) {
  if (s.kind === "funded") {
    if (s.progress === null) {
      return (
        <div className="min-w-0">
          <p className="text-faint text-[0.8125rem]">Break-even, all time</p>
          <p className="text-muted mt-2 text-[0.9375rem]">Nothing invested yet. Record this account&apos;s costs to measure break-even.</p>
        </div>
      );
    }
    const past = s.remainingMinor === 0;
    const scale = Math.max(s.investedMinor, s.recoveredMinor) || 1;
    const tick = past ? Math.min(85, Math.max(10, (s.investedMinor / scale) * 100)) : (s.investedMinor / scale) * 100;
    return (
      <div className="min-w-0">
        <p className="text-faint text-[0.8125rem]">Break-even, all time</p>
        <p className="mt-1 flex flex-wrap items-baseline gap-x-2 tabular-nums">
          <span className={cn("text-[1.75rem] leading-none font-semibold tracking-[-0.03em]", past ? "text-accent-ink" : "text-text")}>
            {past ? signed(s.surplusMinor, s.currency) : money(s.remainingMinor, s.currency)}
          </span>
          <span className="text-muted text-[0.9375rem]">
            {past ? (s.since ? `past it, since ${dayOf(s.since)}` : "past it") : `to go, ${Math.floor((s.progress ?? 0) * 100)}% recovered`}
          </span>
        </p>
        {/*
          * The break-even line. Below break-even it is to scale: recovered fills the track, and the
          * tick is where the account will have paid for itself. Past it, the part that paid back
          * what was invested is a softer shade with a small minimum length, so it stays visible when
          * the surplus dwarfs it (King, 2026-10-14: $210 invested against $67,875 recovered put the
          * tick on the edge); everything beyond the tick is the surplus.
          */}
        <div className="relative mt-4 h-2.5" aria-hidden="true">
          <div className="bg-text/[0.07] absolute inset-0 rounded-full" />
          {past ? (
            <div className={cn("absolute inset-0 flex gap-0.5 overflow-hidden rounded-full", animate && "fn-fill")}>
              <span className="bg-accent/40 h-full shrink-0" style={{ width: `${tick}%` }} />
              <span className="bg-accent h-full flex-1" />
            </div>
          ) : (
            <div className={cn("bg-accent absolute inset-y-0 left-0 rounded-full", animate && "fn-fill")} style={{ width: `${(s.recoveredMinor / scale) * 100}%` }} />
          )}
          <div className="bg-text absolute -inset-y-1.5 w-0.5 rounded-full" style={{ left: `calc(${tick}% - 1px)` }} />
        </div>
        <p className="text-faint mt-2 text-[0.75rem] tabular-nums">
          Recovered <span className="text-text">{money(s.recoveredMinor, s.currency)}</span> of <span className="text-text">{money(s.investedMinor, s.currency)}</span> invested
          {s.source ? `, including ${s.source.name} at ${money(s.source.costMinor, s.currency)}` : ""}.
          {s.excluded ? ` ${s.excluded}` : ""}
        </p>
      </div>
    );
  }
  if (s.kind === "evaluation") {
    return (
      <div className="min-w-0">
        <p className="text-faint text-[0.8125rem]">This challenge, all time</p>
        <p className="mt-1 flex flex-wrap items-baseline gap-x-2 tabular-nums">
          <span className="text-text text-[1.75rem] leading-none font-semibold tracking-[-0.03em]">{money(s.spentMinor, s.currency)}</span>
          <span className="text-muted text-[0.9375rem]">
            spent over {s.attempts} attempt{s.attempts === 1 ? "" : "s"}
          </span>
        </p>
        <p className="text-muted mt-3 text-[0.875rem]">
          {s.passedOn ? `Passed on attempt ${s.passedOn}${s.became ? `, and became ${s.became}` : ""}.` : s.attempts ? "Not passed yet." : "No attempts recorded yet."}
        </p>
      </div>
    );
  }
  return (
    <div className="min-w-0">
      <p className="text-faint text-[0.8125rem]">Net cash flow, all time</p>
      <p className="mt-1 flex flex-wrap items-baseline gap-x-2 tabular-nums">
        {/* Money moving, not a result: never green or red. */}
        <span className="text-text text-[1.75rem] leading-none font-semibold tracking-[-0.03em]">{signed(s.netMinor, s.currency)}</span>
        <span className="text-muted text-[0.9375rem]">not trading P&amp;L</span>
      </p>
      <p className="text-muted mt-3 text-[0.875rem] tabular-nums">
        Put in {money(s.depositedMinor, s.currency)}, taken out {money(s.withdrawnMinor, s.currency)}, spent {money(s.expensesMinor, s.currency)}.
      </p>
    </div>
  );
}

/* Before the standing is known: the same space, quiet. */
function StandingPlaceholder() {
  return (
    <div aria-hidden="true" className="min-w-0 motion-safe:animate-pulse">
      <p className="text-faint text-[0.8125rem]">&nbsp;</p>
      <span className="bg-surface mt-1 block h-7 w-48 rounded-md" />
      <span className="bg-surface mt-4 block h-2.5 rounded-full" />
      <span className="bg-surface mt-2 block h-3 w-64 max-w-full rounded-md" />
    </div>
  );
}

/**
 * The header before anything is known (first entry to Finance): the same shape as FinanceHeader,
 * so the page that arrives replaces it without moving anything.
 */
export function FinanceHeaderSkeleton({ tabs = 4 }: { tabs?: number }) {
  return (
    <div aria-hidden="true" className="motion-safe:animate-pulse">
      <div className="grid gap-x-12 gap-y-6 xl:grid-cols-[minmax(0,1fr)_minmax(22rem,34rem)] xl:items-end">
        <div className="min-w-0">
          <p className="text-faint text-[0.8125rem]">Finance</p>
          <span className="bg-surface mt-2 block h-9 w-64 max-w-full rounded-lg" />
          <span className="bg-surface mt-3 block h-4 w-56 max-w-full rounded-md" />
        </div>
        <StandingPlaceholder />
      </div>
      <div className="border-line mt-7 flex flex-col-reverse gap-3 border-b lg:flex-row lg:items-end lg:justify-between lg:gap-8">
        <div className="flex gap-6 pb-3">
          {Array.from({ length: tabs }, (_, i) => (
            <span key={i} className="bg-surface block h-4 w-20 rounded-md" />
          ))}
        </div>
        <div className="flex gap-1 pb-2 lg:pb-2.5">
          {Array.from({ length: 6 }, (_, i) => (
            <span key={i} className="bg-surface block h-8 w-16 rounded-full" />
          ))}
        </div>
      </div>
      <span className="bg-surface mt-3 block h-3 w-48 rounded-md" />
    </div>
  );
}
