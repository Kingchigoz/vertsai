"use client";

/*
 * Finance before anything is recorded (4j, King approved 2026-10-13; preview `app/app/zz-fin-first`),
 * in the first-run family, for every trader, not only prop firm traders (King: "this is not only
 * for prop firm traders"): a short line and the real actions beside a small replica of Finance that
 * fills itself in once, then stays. Two cases:
 *   no account:   Finance needs an account first (records are kept per account, in its currency)
 *   no records:   an account exists, nothing recorded yet; the actions follow the account's kind
 *                 (firstAction in app/app/finance/finance-tabs.ts), and the example is that kind's
 * Every figure is an example and is labelled as one. Reduced motion shows the finished replica.
 * Replaces the desk-photo hero (its plates and FINANCE_GROUND are no longer drawn here).
 */

import { Lock, Plus } from "lucide-react";

import { glass } from "@/components/app/trades/glass";
import { AppPage } from "@/components/layout/AppPage";
import { SkeletonLine } from "@/components/ui/FormSkeleton";
import { ButtonLink, buttonClassName } from "@/components/ui/Button";
import { ART, FirstRunCursor, FirstRunSteps, PRESS_AFTER } from "@/components/app/FirstRunSteps";
import { FirstRunMotion, useFirstRunCount } from "@/components/app/FirstRunMotion";
import { cn } from "@/lib/cn";
import type { CapitalKind } from "@/lib/trading/accounts";

/* Example money for each kind of account: a personal account when there is none yet. */
type Flow = "in" | "out" | "cost";
type Entry = { what: string; kind: string; when: string; amount: number; flow: Flow };
const EXAMPLES: Record<"personal" | "evaluation" | "funded", { title: string; caption: string; bars: Partial<Record<Flow, string>>; entries: Entry[] }> = {
  personal: {
    title: "Example personal account",
    caption: "Example figures for a personal account. With a prop firm account you also see evaluations, resets and payouts.",
    bars: { in: "Put in", out: "Taken out", cost: "Costs" },
    entries: [
      { what: "Deposit", kind: "Into your account", when: "Jan 3", amount: 5000, flow: "in" },
      { what: "Market data", kind: "Subscription", when: "Jan 5", amount: 29, flow: "cost" },
      { what: "Commissions, January", kind: "Broker fees", when: "Jan 31", amount: 64.5, flow: "cost" },
      { what: "Trading platform", kind: "Subscription", when: "Feb 1", amount: 130, flow: "cost" },
      { what: "Withdrawal to your bank", kind: "Out of your account", when: "Mar 14", amount: 1000, flow: "out" },
    ],
  },
  evaluation: {
    title: "Example evaluation",
    caption: "Example figures for an evaluation. Once you're funded, payouts appear here too.",
    bars: { cost: "Costs" },
    entries: [
      { what: "Evaluation, 50K", kind: "Evaluation fee", when: "Mar 2", amount: 150, flow: "cost" },
      { what: "Market data", kind: "Subscription", when: "Mar 5", amount: 29, flow: "cost" },
      { what: "Reset, 50K", kind: "Reset fee", when: "Apr 11", amount: 80, flow: "cost" },
      { what: "Trading platform", kind: "Subscription", when: "May 1", amount: 130, flow: "cost" },
    ],
  },
  funded: {
    title: "Example funded account",
    caption: "Example figures for a funded account.",
    bars: { out: "Paid out to you", cost: "Costs" },
    entries: [
      { what: "Activation fee", kind: "Funded 50K", when: "May 2", amount: 149, flow: "cost" },
      { what: "Payout", kind: "Funded 50K", when: "May 20", amount: 1200, flow: "out" },
      { what: "Trading platform", kind: "Subscription", when: "Jun 1", amount: 130, flow: "cost" },
      { what: "Payout", kind: "Funded 50K", when: "Jul 8", amount: 850, flow: "out" },
    ],
  },
};
const total = (entries: Entry[], flow: Flow) => entries.filter((e) => e.flow === flow).reduce((s, e) => s + e.amount, 0);
/* The cursor presses Add, then the entries arrive. */
const CURSOR_AT = 300;
const START = CURSOR_AT + PRESS_AFTER + 250;
const STEP = 260;

const money = (n: number, sign = true) =>
  `${sign ? (n < 0 ? "−" : "+") : ""}$${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const MOTION = `
.ff-in { animation: ff-rise 520ms cubic-bezier(0.23,1,0.32,1) both; animation-delay: var(--d, 0ms); }
.ff-row { animation: ff-row 420ms cubic-bezier(0.23,1,0.32,1) both; animation-delay: var(--d); }
.ff-bar { transform-origin: 0 50%; animation: ff-bar 900ms cubic-bezier(0.23,1,0.32,1) both; animation-delay: var(--d); }
@keyframes ff-press { 0%, 100% { transform: scale(1); } 40% { transform: scale(0.9); } }
.ff-press { animation: ff-press 260ms ease-out both; animation-delay: var(--d); }
@keyframes ff-rise { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
@keyframes ff-row { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
@keyframes ff-bar { from { transform: scaleX(0); } to { transform: none; } }
@media (prefers-reduced-motion: reduce) {
  .ff-in, .ff-row, .ff-bar, .ff-press { animation: none; }
}
`;

type AccountKind = "personal" | "evaluation" | "funded";
const KIND: Record<CapitalKind, AccountKind> = { cash: "personal", evaluation: "evaluation", funded: "funded" };
const START_LINE: Record<AccountKind, string> = {
  personal: "Start with the money you put into it",
  evaluation: "Start with what this evaluation cost you",
  funded: "Start with your first payout, or what the account cost you",
};

type Action = { label: string; href: string | null };

export function FinanceFirstRun({
  account,
  first,
  accountSelect,
}: {
  /**
   * The account this is for, or null with none yet. `name` may be null while Finance's loading
   * screen stands in before the account is known.
   */
  account: { name: string | null; kind: CapitalKind | null } | null;
  /** The account's own first actions (firstAction). Null while not known: drawn as placeholders. */
  first: { primary: Action; secondary: Action | null } | null;
  /** Finance is one account at a time: the trader can still switch to one with records. */
  accountSelect?: React.ReactNode;
}) {
  const kind: AccountKind = account?.kind ? KIND[account.kind] : "personal";
  return (
    <FirstRunMotion screen="finance">
      <AppPage className="py-6">
        <section className="relative pt-6 pb-16 [@media(max-height:700px)]:pt-2 [@media(max-height:700px)]:pb-6">
          <style>{MOTION}</style>
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
            <p className="label text-muted">Finance</p>
            {account ? accountSelect : null}
          </div>
          <div className="mt-6 grid items-center gap-x-16 gap-y-12 xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] 2xl:gap-x-24 xl:min-[2200px]:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
            <div className="max-w-xl">
              <h1 className="text-[clamp(2.5rem,5vw,4.25rem)] leading-[0.98] font-semibold tracking-[-0.045em] [@media(max-height:700px)]:text-[clamp(2.25rem,4vw,3.25rem)]">
                What goes in.
                <span className="text-muted block text-balance">What comes out.</span>
              </h1>
              {!account ? (
                <>
                  <p className="text-muted mt-7 text-[1.0625rem] leading-relaxed [@media(max-height:700px)]:mt-4">
                    Finance keeps the money side of your trading, whatever you trade: deposits and withdrawals, broker fees, data and platform costs, and evaluations and payouts if you trade with a prop firm. It&apos;s kept per account, in that account&apos;s currency, so it starts with one.
                  </p>
                  <div className="mt-9 flex flex-wrap items-center gap-x-6 gap-y-3 [@media(max-height:700px)]:mt-5">
                    <ActionButton action={first?.primary ?? { label: "Add an account", href: null }} primary />
                  </div>
                </>
              ) : (
                <>
                  <p className="text-muted mt-7 text-[1.0625rem] leading-relaxed [overflow-wrap:anywhere] [@media(max-height:700px)]:mt-4">
                    Nothing is recorded for <span className="text-text">{account.name ?? "this account"}</span> yet.{account.kind ? ` ${START_LINE[kind]}; Vertsai adds up the rest as you go.` : " Vertsai adds it up as you go."}
                  </p>
                  <div className="mt-9 flex flex-wrap items-center gap-x-6 gap-y-3 [@media(max-height:700px)]:mt-5">
                    {first ? (
                      <>
                        <ActionButton action={first.primary} primary />
                        {first.secondary ? <ActionButton action={first.secondary} /> : null}
                      </>
                    ) : (
                      <>
                        <SkeletonLine className="h-12 w-40 rounded-full" />
                        <SkeletonLine className="h-12 w-36 rounded-full" />
                      </>
                    )}
                  </div>
                </>
              )}
              <p className="text-faint mt-6 inline-flex items-center gap-2 text-small [@media(max-height:700px)]:mt-4">
                <Lock className="size-3.5" strokeWidth={2} aria-hidden="true" />
                Vertsai only records what you enter. It never holds or moves money.
              </p>
            </div>
            <Ledger example={EXAMPLES[account?.kind ? kind : "personal"]} />
          </div>
          <FirstRunSteps
            steps={[
              { title: "Record what goes in", text: "Deposits, evaluation fees, resets and subscriptions, each on the account it belongs to.", art: <StepIn /> },
              { title: "And what comes out", text: "Withdrawals and payouts, on the day they reach you.", art: <StepOut /> },
              { title: "See what trading really cost", text: "Kept apart from your trading results, so neither hides the other. Vertsai only records; it never holds or moves money.", art: <StepNet /> },
            ]}
          />
        </section>
      </AppPage>
    </FirstRunMotion>
  );
}

/* The real action; with no destination yet (while loading), the same button that goes nowhere. */
function ActionButton({ action, primary }: { action: Action; primary?: boolean }) {
  const body = (
    <>
      {primary ? <Plus className="size-4" strokeWidth={2.5} aria-hidden="true" /> : null}
      {action.label}
    </>
  );
  return action.href ? (
    <ButtonLink href={action.href} variant={primary ? "primary" : "secondary"} size="lg">
      {body}
    </ButtonLink>
  ) : (
    <span aria-disabled="true" className={buttonClassName({ variant: primary ? "primary" : "secondary", size: "lg" })}>
      {body}
    </span>
  );
}


/* Finance, small: the year's money arrives entry by entry, the bars fill, the costs count up. */
function Ledger({ example }: { example: (typeof EXAMPLES)[keyof typeof EXAMPLES] }) {
  const { entries } = example;
  const done = START + entries.length * STEP;
  const costs = useFirstRunCount(total(entries, "cost"), done, 900);
  const bars = (["in", "out", "cost"] as const).filter((f) => example.bars[f]).map((f) => ({ label: example.bars[f]!, value: total(entries, f), tone: f === "cost" ? "bg-error" : f === "out" ? "bg-accent" : "bg-text/70" }));
  const max = Math.max(...bars.map((b) => b.value));
  return (
    <figure className="ff-in m-0 w-full min-w-0 xl:max-w-[46rem] xl:justify-self-end 2xl:max-w-[52rem] 2xl:min-[2200px]:max-w-[62rem]" style={{ "--d": "120ms" } as React.CSSProperties}>
      <div aria-hidden="true" className={cn(glass.tile, "relative overflow-hidden [container-type:inline-size]")}>
        <FirstRunCursor x="calc(100cqw - 13.6rem)" y="1.9rem" at={CURSOR_AT} />
        <div className="border-line flex items-end justify-between gap-4 border-b px-5 py-4 [@media(max-height:700px)]:py-3">
          <div>
            <p className="text-small font-semibold">This year</p>
            <p className="text-faint text-[0.75rem]">{example.title}</p>
          </div>
          <span className="ff-press bg-accent text-bg ml-auto inline-flex h-7 w-[4.25rem] shrink-0 items-center justify-center gap-1 self-center rounded-full text-[0.75rem] font-semibold" style={{ "--d": `${CURSOR_AT + PRESS_AFTER}ms` } as React.CSSProperties}>
            <Plus className="size-3" strokeWidth={3} />
            Add
          </span>
          <div className="w-[8.5rem] shrink-0 text-right">
            <p className="text-faint text-[0.6875rem]">What trading cost you</p>
            <p className="text-text text-[1.5rem] leading-tight font-semibold tabular-nums">{money(costs, false)}</p>
          </div>
        </div>

        <div className="grid gap-2.5 px-5 pt-4 [@media(max-height:700px)]:gap-1.5 [@media(max-height:700px)]:pt-3">
          {bars.map((bar, i) => (
            <div key={bar.label} className="grid grid-cols-[7.5rem_minmax(0,1fr)_auto] items-center gap-3 max-sm:grid-cols-[minmax(0,1fr)_auto]">
              <span className="text-muted text-[0.8125rem]">{bar.label}</span>
              <span className="bg-bg/45 relative h-2 overflow-hidden rounded-full shadow-[0_0_0_1px_var(--color-line)] max-sm:order-3 max-sm:col-span-2">
                <span className={cn("ff-bar absolute inset-y-0 left-0 rounded-full", bar.tone)} style={{ width: `${Math.max(2, (bar.value / max) * 100)}%`, "--d": `${done - 300 + i * 120}ms` } as React.CSSProperties} />
              </span>
              <span className="text-text text-[0.8125rem] font-medium tabular-nums">{money(bar.value, false)}</span>
            </div>
          ))}
        </div>

        <ul className="divide-line mt-4 divide-y px-2 pb-2 [@media(max-height:700px)]:mt-2 [@media(max-height:700px)]:pb-1">
          {entries.map((e, i) => (
            <li key={`${e.what}-${i}`} className="ff-row flex items-center gap-3 px-3 py-2.5 [@media(max-height:700px)]:py-1.5" style={{ "--d": `${START + i * STEP}ms` } as React.CSSProperties}>
              <span className={cn("h-7 w-[3px] shrink-0 rounded-full", e.flow === "cost" ? "bg-error" : e.flow === "out" ? "bg-accent" : "bg-text/70")} />
              <span className="min-w-0 flex-1">
                <span className="text-text block truncate text-[0.875rem]">{e.what}</span>
                <span className="text-faint block text-[0.6875rem]">
                  {e.kind}, {e.when}
                </span>
              </span>
              <span className={cn("text-[0.875rem] font-semibold tabular-nums", e.flow === "out" ? "text-accent-ink" : "text-text")}>{e.flow === "cost" ? money(-e.amount) : money(e.amount, e.flow === "out")}</span>
            </li>
          ))}
        </ul>
      </div>
      <figcaption className="text-faint mt-3 text-small [@media(max-height:700px)]:mt-2">{example.caption}</figcaption>
    </figure>
  );
}

/* The strip's pictures, from the example funded account and evaluation above, so the figures agree. */
function ArtRows({ rows }: { rows: { what: string; when: string; amount: string; tone: "in" | "out" | "cost" }[] }) {
  return (
    <ul className="divide-line divide-y">
      {rows.map((r) => (
        <li key={`${r.what}-${r.when}`} className="flex items-center gap-3 py-2">
          <span className={cn("h-6 w-[3px] shrink-0 rounded-full", r.tone === "cost" ? "bg-error" : r.tone === "out" ? "bg-accent" : "bg-text/70")} />
          <span className="min-w-0 flex-1">
            <span className="text-text block truncate text-[0.8125rem]">{r.what}</span>
            <span className="text-faint block text-[0.6875rem]">{r.when}</span>
          </span>
          <span className={cn("text-[0.8125rem] font-semibold tabular-nums", r.tone === "out" ? "text-accent-ink" : "text-text")}>{r.amount}</span>
        </li>
      ))}
    </ul>
  );
}

function StepIn() {
  const deposit = EXAMPLES.personal.entries[0]!;
  const e = EXAMPLES.evaluation.entries;
  return (
    <div className={ART}>
      <ArtRows
        rows={[
          { what: deposit.what, when: deposit.when, amount: money(deposit.amount, false), tone: "in" as const },
          ...[e[0]!, e[2]!].map((x) => ({ what: x.what, when: x.when, amount: money(-x.amount), tone: "cost" as const })),
        ]}
      />
    </div>
  );
}

function StepOut() {
  const payouts = EXAMPLES.funded.entries.filter((x) => x.flow === "out");
  return (
    <div className={ART}>
      <ArtRows rows={payouts.map((x) => ({ what: x.what, when: x.when, amount: money(x.amount), tone: "out" as const }))} />
      <div className="border-line mt-1 flex items-baseline justify-between border-t pt-2.5 text-[0.8125rem] tabular-nums">
        <span className="text-muted">Paid out to you</span>
        <span className="font-semibold">{money(total(EXAMPLES.funded.entries, "out"), false)}</span>
      </div>
    </div>
  );
}

function StepNet() {
  const e = EXAMPLES.funded.entries;
  const out = total(e, "out");
  const cost = total(e, "cost");
  return (
    <div className={ART}>
      <p className="text-faint text-[0.6875rem]">Example funded account, this year</p>
      {[
        { label: "Paid out to you", value: money(out, false) },
        { label: "Costs", value: money(-cost) },
      ].map((r) => (
        <div key={r.label} className="mt-2 flex items-baseline justify-between text-[0.8125rem] tabular-nums">
          <span className="text-muted">{r.label}</span>
          <span className="text-text">{r.value}</span>
        </div>
      ))}
      <div className="border-line mt-3 flex items-baseline justify-between border-t pt-3 tabular-nums">
        <span className="text-small font-medium">Ahead by</span>
        <span className="text-accent-ink text-[1.5rem] leading-none font-semibold tracking-[-0.02em]">{money(out - cost)}</span>
      </div>
    </div>
  );
}
