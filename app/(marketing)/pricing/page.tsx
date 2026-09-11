import Link from "next/link";
import { ArrowUpRight, Check } from "lucide-react";

import { CtaBand } from "@/components/marketing/CtaBand";
import { PageHero } from "@/components/marketing/PageHero";
import { PriceCard } from "@/components/marketing/PriceCard";
import { SectionLabel } from "@/components/ui/SectionLabel";
import {
  INCLUDED_AREAS,
  NOT_INCLUDED,
  OFFER_LABEL,
  PLAN_TERMS,
} from "@/lib/pricing";

export const metadata = {
  title: "Pricing",
  description: `Vertsai is ${OFFER_LABEL}. One plan, every part of the product, for a single trader.`,
};

/*
 * ─────────────────────────────────────────────────────────────────────────────
 * Pricing is decided: one plan, one figure, published.
 *
 * The page this replaced existed to say the price was not set yet. Its structure —
 * a hero, a numbered list of open questions, a CTA — was built around not having an
 * answer, so it has been rewritten rather than filled in, and PricingHeroMark (a card
 * with a blank rule where the number would go) is gone with it.
 *
 * Three decisions carry this page. First, there is one plan, so there is no comparison
 * table: nothing to compare against, and inventing a Basic and an Enterprise to fill
 * the row would be the only fabricated thing on the site. Second, the page gives equal
 * weight to what the price does not buy, because for a product that reads a trader's
 * own behaviour, "this is not a signal service" is a feature, not a disclaimer. Third,
 * the trial is drawn as a dated span rather than announced as a badge — the day that
 * worries a visitor is the seventh, and saying what happens on it is worth more than
 * saying "free" twice.
 *
 * Every figure and every line of the offer comes from lib/pricing.ts, and the included
 * list is derived from the product definition so it cannot promise an area that does
 * not exist. There is no checkout: every action points at /signup.
 * ─────────────────────────────────────────────────────────────────────────────
 */
export default function PricingPage() {
  return (
    <div className="relative overflow-hidden">
      <div className="relative mx-auto w-full max-w-[1600px] px-6 lg:px-14">
        <PageHero
          eyebrow="Pricing"
          title={
            <>
              Seven days free.
              <br />
              Then one price,
            </>
          }
          accent="for everything."
          lead="Start with a week of the whole product — every part of it, not a sampler. After that it is one plan at one price: no tiers to compare, no capability held back for a plan above the one you are on, and no quote to request."
          media={<PriceCard />}
        />

        {/*
         * The plan's own terms, moved out of the card and given the full measure.
         * Inside the card they made a slab the headline beside it could not balance;
         * as a strip they read in one pass and cost about 100px.
         */}
        <section className="border-line border-t py-8 lg:py-10">
          <ul className="grid gap-x-12 gap-y-5 sm:grid-cols-2 xl:grid-cols-4">
            {PLAN_TERMS.map((term) => (
              <li key={term} className="flex items-start gap-3">
                <Check
                  className="text-accent mt-0.5 size-4 shrink-0"
                  strokeWidth={2}
                  aria-hidden="true"
                />
                <span className="text-muted text-small">{term}</span>
              </li>
            ))}
          </ul>
        </section>

        {/* ─────────────────────────────────────────────── what the price covers */}
        <section className="border-line grid gap-10 border-t py-16 lg:grid-cols-12 lg:gap-16 lg:py-24">
          <div className="lg:col-span-3">
            <SectionLabel as="h2" className="block lg:sticky lg:top-32">
              What it covers
            </SectionLabel>
            <p className="text-muted mt-5 max-w-xs text-small">
              All six parts of Vertsai, from the first day of the trial.
            </p>
          </div>

          <div className="lg:col-span-9">
            <ul className="grid gap-x-16 sm:grid-cols-2">
              {INCLUDED_AREAS.map((area, i) => (
                <li key={area.href} className="border-line border-b">
                  <Link
                    href={area.href}
                    className="group flex items-baseline gap-5 py-5"
                  >
                    <span className="text-faint shrink-0 font-mono text-small">
                      {String(i + 1).padStart(2, "0")}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="group-hover:text-accent block transition-colors duration-200">
                        {area.label}
                      </span>
                      <span className="text-muted mt-1 block text-small">
                        {area.summary}
                      </span>
                    </span>
                    <ArrowUpRight
                      className="text-faint group-hover:text-accent size-4 shrink-0 translate-y-1 transition-all duration-200 group-hover:translate-y-0"
                      strokeWidth={1.5}
                      aria-hidden="true"
                    />
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* ──────────────────────────────────────────── what the price does not buy */}
        <section className="border-line grid gap-10 border-t py-16 lg:grid-cols-12 lg:gap-16 lg:py-24">
          <div className="lg:col-span-3">
            <SectionLabel as="h2" className="block lg:sticky lg:top-32">
              What it is not
            </SectionLabel>
            <p className="text-muted mt-5 max-w-xs text-small">
              Worth being exact about before you pay for it.
            </p>
          </div>

          <div className="lg:col-span-9">
            {/*
             * Rows, not three columns. Inside a nine-column well these three items got
             * ~180px each between 1024 and 1280, which broke four-word claims onto
             * three lines. Rows also let the claim and its detail sit on one baseline.
             */}
            <dl>
              {NOT_INCLUDED.map((item) => (
                <div
                  key={item.claim}
                  className="border-line grid gap-x-8 gap-y-2 border-t py-6 sm:grid-cols-12"
                >
                  <dt className="text-[1.0625rem] leading-snug sm:col-span-4">
                    {item.claim}
                  </dt>
                  <dd className="text-muted text-small sm:col-span-8">
                    {item.detail}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <CtaBand />
      </div>
    </div>
  );
}
