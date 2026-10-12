import Link from "next/link";

import { Closing } from "@/components/site/Parts";
import { PRODUCT_GROUPS, areaHref, areasInGroup } from "@/lib/product-content";
import { NOT_INCLUDED, OFFER_LABEL, PLAN_TERMS, PRICE, TRIAL } from "@/lib/pricing";

export const metadata = {
  title: "Pricing",
  description: `Vertsai is ${OFFER_LABEL}. One plan, every part of the product, for a single trader.`,
};

/**
 * One plan, one figure. Every number and line of the offer comes from lib/pricing.ts;
 * the list of what it covers is the product registry itself, grouped as the product is,
 * so the page can never promise an area that does not exist or miscount the ones that do.
 * There is no checkout: every action points at /signup, and the page says billing is not
 * switched on yet.
 */
export default function PricingPage() {
  return (
    <>
      <header className="s-wrap pt-32 pb-12 lg:pt-40 lg:pb-14">
        <p className="s-kicker">Pricing</p>
        <h1 className="s-h2 mt-4 max-w-[22ch]">Seven days free. Then one price, for everything.</h1>
        <p className="s-lead mt-5">
          A week of the whole product, then one plan at one price — no tiers, nothing held back,
          no quote to request.
        </p>
      </header>

      {/* The offer in one line of sight: what it costs, when that starts, the way in. */}
      <section className="s-wrap pb-14 lg:pb-16">
        <div className="grid gap-10 rounded-[1.25rem] bg-[var(--s-ground-2)] p-6 shadow-[inset_0_0_0_1px_var(--s-line)] sm:p-8 lg:grid-cols-12 lg:items-center lg:gap-12 lg:p-10">
          <div className="lg:col-span-3">
            <p className="flex items-baseline gap-2.5">
              <span className="s-num text-[clamp(2.75rem,4.4vw,3.5rem)] leading-none font-medium tracking-[-0.05em]">
                <span className="align-super text-[0.42em] text-[var(--s-emerald-light)]">{PRICE.symbol}</span>
                {PRICE.amount}
              </span>
              <span className="s-muted">/ {PRICE.period}</span>
            </p>
            <p className="s-small mt-3">{PRICE.terms}</p>
          </div>

          <div className="lg:col-span-5">
            <div aria-hidden="true" className="flex items-center">
              <span className="size-2 shrink-0 rounded-full bg-[var(--s-emerald)]" />
              <span className="h-px flex-1 bg-linear-to-r from-[var(--s-emerald)] to-[var(--s-line-2)]" />
              <span className="size-2 shrink-0 rounded-full shadow-[inset_0_0_0_1px_var(--s-line-2)]" />
            </div>
            <dl className="mt-3.5 flex justify-between gap-6">
              <div>
                <dt className="text-[0.875rem] font-medium text-[var(--s-emerald)]">{TRIAL.start.day}</dt>
                <dd className="s-small mt-1">{TRIAL.start.detail}</dd>
              </div>
              <div className="text-right">
                <dt className="s-muted text-[0.875rem] font-medium">{TRIAL.end.day}</dt>
                <dd className="s-small mt-1">{TRIAL.end.detail}</dd>
              </div>
            </dl>
          </div>

          <div className="lg:col-span-4 lg:justify-self-end">
            <Link href="/signup" className="s-btn s-btn--primary">
              {TRIAL.cta}
            </Link>
            <p className="s-faint mt-4 max-w-xs text-[0.8125rem] leading-relaxed">
              Billing is not switched on yet. Nothing is charged when the trial ends, and you
              will not be billed without notice.
            </p>
          </div>
        </div>
      </section>

      <section className="s-rule">
        <ul className="s-wrap grid gap-x-12 gap-y-5 py-10 sm:grid-cols-2 xl:grid-cols-4">
          {PLAN_TERMS.map((term) => (
            <li key={term} className="flex gap-3 text-[0.9375rem] text-[rgba(245,247,250,0.82)]">
              <span className="mt-[0.5em] size-1.5 shrink-0 rounded-full bg-[var(--s-emerald)]" aria-hidden="true" />
              {term}
            </li>
          ))}
        </ul>
      </section>

      <section className="s-light">
        <div className="s-wrap s-section grid gap-12 lg:grid-cols-12 lg:gap-16">
          <div className="lg:col-span-4">
            <h2 className="s-h2">What it covers</h2>
            <p className="s-body mt-5">Every part of Vertsai, from the first day of the trial.</p>
          </div>
          <div className="grid gap-10 sm:grid-cols-3 lg:col-span-8">
            {PRODUCT_GROUPS.map((group) => (
              <div key={group.slug}>
                <p className="s-faint text-[0.875rem]">{group.label}</p>
                <ul className="mt-3">
                  {areasInGroup(group.slug).map((area) => (
                    <li key={area.slug} className="border-t border-[var(--s-line)]">
                      <Link href={areaHref(area)} className="group block py-4">
                        <span className="block text-[1.0625rem] font-medium tracking-[-0.015em] transition-colors group-hover:text-[var(--s-emerald-light)]">
                          {area.label}
                        </span>
                        <span className="s-small mt-1 block">{area.summary}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="s-rule">
        <div className="s-wrap s-section grid gap-12 lg:grid-cols-12 lg:gap-16">
          <div className="lg:col-span-4">
            <h2 className="s-h2">What it is not</h2>
            <p className="s-body mt-5">Worth being exact about before you pay for it.</p>
          </div>
          <dl className="lg:col-span-8">
            {NOT_INCLUDED.map((item) => (
              <div key={item.claim} className="grid gap-2 border-t border-[var(--s-line)] py-7 sm:grid-cols-2 sm:gap-10">
                <dt className="s-h3">{item.claim}</dt>
                <dd className="s-body">{item.detail}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      <Closing />
    </>
  );
}
