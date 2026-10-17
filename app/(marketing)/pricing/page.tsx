import Link from "next/link";

import { PriceCompare } from "@/components/site/pricing/PriceCompare";
import { PricingHero } from "@/components/site/pricing/PricingHero";
import { Closing } from "@/components/site/Parts";
import { PRODUCT_GROUPS, areaHref, areasInGroup } from "@/lib/product-content";
import { NOT_INCLUDED, OFFER_LABEL, PLAN_TERMS, PRICE, TRIAL } from "@/lib/pricing";

export const metadata = {
  title: "Pricing",
  description: `Vertsai pricing: one plan with every feature. Try it free for ${TRIAL.days} days, including 20 AI Coach replies.`,
};

/**
 * Pricing, staged like the homepage. The plan rises with everything it includes lifting
 * off around it; then what the one price brings together (no other app's price, King 2026-10-14); then every area the
 * price covers, read from the product registry so the page can never promise one that
 * does not exist; then the straight answers. Every figure comes from lib/pricing.ts.
 * There is no checkout: every action points at /signup.
 */
export default function PricingPage() {
  return (
    <>
      <PricingHero />

      {/* ───────────────────────────────────────── what the one price brings together */}
      <section className="s-light">
        <div className="s-wrap s-section grid items-center gap-14 lg:grid-cols-12 lg:gap-16">
          <div className="lg:col-span-5">
            <h2 className="s-h2">
              The help shouldn&apos;t cost more than the lesson.
            </h2>
            <p className="s-body mt-6">
              Understanding your trading shouldn&apos;t come with a price that holds you back.
              Vertsai brings performance analytics, journaling, playbooks and AI-assisted
              coaching together for {PRICE.symbol}
              {PRICE.amount} a {PRICE.period}, so you can see your patterns and focus on what to
              work on next.
            </p>
            <Link href="/about" className="s-link mt-6 inline-block text-[0.9375rem]">
              Why Vertsai costs this
            </Link>
          </div>
          <div className="lg:col-span-6 lg:col-start-7">
            <PriceCompare />
          </div>
        </div>
      </section>

      {/* ───────────────────────────────────────────────── everything included */}
      <section className="s-rule">
        <div className="s-wrap s-section">
          <div className="max-w-3xl">
            <h2 className="s-h2">Everything is included.</h2>
            <p className="s-lead mt-5">Every Vertsai feature from the first day, with 20 AI Coach replies during the trial.</p>
          </div>
          <div className="mt-14 grid gap-12 lg:grid-cols-3 lg:gap-8">
            {PRODUCT_GROUPS.map((group) => (
              <div key={group.slug}>
                <p className="s-faint text-[0.875rem]">{group.label}</p>
                <ul className="mt-4 grid gap-3">
                  {areasInGroup(group.slug).map((area) => {
                    const Icon = area.icon;
                    return (
                      <li key={area.slug}>
                        <Link href={areaHref(area)} className="s-inc group">
                          <span className="s-inc__icon">
                            <Icon className="size-[1.125rem]" strokeWidth={1.75} />
                          </span>
                          <span className="min-w-0">
                            <span className="s-inc__label block">{area.label}</span>
                            <span className="s-small mt-0.5 block">{area.summary}</span>
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ──────────────────────────────────────────────────── straight answers */}
      <section className="s-light">
        <div className="s-wrap s-section grid gap-14 lg:grid-cols-12 lg:gap-16">
          <div className="lg:col-span-4">
            <h2 className="s-h2 lg:sticky lg:top-32">Straight answers before you pay.</h2>
          </div>
          <div className="grid gap-14 lg:col-span-8">
            <div>
              <h3 className="s-faint text-[0.9375rem]">The plan</h3>
              <ul className="mt-2">
                {PLAN_TERMS.map((term) => (
                  <li key={term} className="flex gap-4 border-t border-[var(--s-line)] py-5 text-[1.0625rem]">
                    <span className="mt-[0.55em] size-1.5 shrink-0 rounded-full bg-[var(--s-emerald)]" aria-hidden="true" />
                    {term}
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <h3 className="s-faint text-[0.9375rem]">What it is not</h3>
              <dl className="mt-2">
                {NOT_INCLUDED.map((item) => (
                  <div key={item.claim} className="grid gap-2 border-t border-[var(--s-line)] py-5 sm:grid-cols-2 sm:gap-10">
                    <dt className="text-[1.0625rem] font-medium">{item.claim}</dt>
                    <dd className="s-body">{item.detail}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </div>
        </div>
      </section>

      <Closing />
    </>
  );
}
