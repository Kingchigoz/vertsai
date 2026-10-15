import Link from "next/link";

import { NET, RECORDS, money } from "@/components/site/finance/ledger";

/**
 * The Finance opening: the headline beside a small ledger that fills in record by
 * record. The deposit arrives too, marked as not profit, and the net result lands
 * without it, which is the page's point in one picture.
 *
 * CSS only and light on purpose: plays once on load, transform and opacity only,
 * nothing loops. Reduced motion shows it filled. Illustrative records.
 */
export function FinanceHero() {
  return (
    <section className="s-acx s-pbx">
      <div className="s-acx__spot s-pbx__spot" aria-hidden="true" />
      <div className="s-wrap relative z-[2] grid items-center gap-12 lg:grid-cols-12 lg:gap-16">
        <div className="lg:col-span-6">
          <h1 className="s-h1 s-hx__lead max-w-[16ch]">What your trading costs, and what it pays.</h1>
          <p className="s-lead s-hx__lead mt-6">
            Record platform, data and software costs, evaluation fees and payouts, deposits
            and withdrawals, account by account, each kept in its place.
          </p>
          <div className="s-hx__cta mt-8 flex flex-wrap items-center gap-x-6 gap-y-3">
            <Link href="/signup" className="s-btn s-btn--primary">
              Track your costs
            </Link>
            <Link href="#apart" className="s-link text-[0.9375rem]">
              Why a deposit is not profit
            </Link>
          </div>
        </div>

        <div className="lg:col-span-5 lg:col-start-8">
          <div className="s-pbx__card" aria-label="Example finance records">
            <div className="flex items-baseline justify-between gap-3">
              <span className="font-medium">This month</span>
              <span className="s-small">All accounts</span>
            </div>
            <ul className="mt-3">
              {RECORDS.map((r, i) => (
                <li key={r.label} className="s-ldg__row" data-counts={r.counts} style={{ "--i": i } as React.CSSProperties}>
                  <span className="min-w-0">
                    <span className="block truncate text-[0.9375rem]">{r.label}</span>
                    <span className="s-small block truncate">{r.account}</span>
                  </span>
                  <span className="flex shrink-0 items-center gap-2.5">
                    {r.counts ? null : <span className="s-ldg__apart">Not profit</span>}
                    <span
                      className="s-num text-[0.9375rem]"
                      style={{ color: !r.counts ? "var(--s-muted)" : r.amount < 0 ? "var(--s-loss)" : "var(--s-emerald)" }}
                    >
                      {money(r.amount)}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
            <div className="s-ldg__net">
              <span>Net result</span>
              <span className="s-num text-[1.375rem] font-medium tracking-[-0.02em]">{money(NET)}</span>
            </div>
          </div>
          <p className="s-faint mt-3 text-[0.8125rem]">Illustrative records. The deposit is left out of the result.</p>
        </div>
      </div>
    </section>
  );
}
