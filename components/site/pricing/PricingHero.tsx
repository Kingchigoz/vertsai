import Link from "next/link";

import { PRODUCT_AREAS } from "@/lib/product-content";
import { COACH_CAP_COPY } from "@/lib/coach-cap-copy";
import { PRICE, TRIAL } from "@/lib/pricing";

/**
 * The Pricing opening, staged like the homepage: the plan rises out of the dark as one
 * glass card, a dot travels the seven days of the trial to the day it ends,
 * and every part of the product lifts off around the card, because "everything
 * included" is the offer. Everything plays once and then holds still. Reduced motion
 * shows it settled. Every figure comes from lib/pricing.ts.
 */
export function PricingHero() {
  return (
    <section className="s-px">
      <div className="s-hx__spot" aria-hidden="true" />
      <div className="s-wrap relative z-[2] text-center">
        <h1 className="s-hx__title">One price. The full Vertsai platform.</h1>
        <p className="s-lead s-hx__lead mx-auto mt-4 max-w-[38rem] leading-[1.55]">
          {TRIAL.days} days free, no card needed. {COACH_CAP_COPY.pricingLine} Then {PRICE.symbol}
          {PRICE.amount} a {PRICE.period} if you choose to subscribe. One plan, no higher
          tier to buy, and no quote to request.
        </p>
      </div>

      <div className="s-px__stage">
        <div className="s-px__scene">
          <div className="s-px__rise">
            <div className="s-px__card">
              <p className="s-px__price s-num">
                <span className="s-px__sym">{PRICE.symbol}</span>
                {PRICE.amount}
                <span className="s-px__per">/ {PRICE.period}</span>
              </p>
              <p className="s-small mt-2">{PRICE.terms}</p>
              <p className="s-small mt-1">{COACH_CAP_COPY.fairUse}</p>

              {/* The trial, travelled: day 0 to the day it ends. */}
              <div className="s-px__trial mt-8" aria-hidden="true">
                <span className="s-px__track" />
                <span className="s-px__fill" />
                <span className="s-px__run">
                  <span className="s-px__dot" />
                </span>
              </div>
              <dl className="mt-3 flex justify-between gap-6 text-left">
                <div>
                  <dt className="text-[0.875rem] font-medium text-[var(--s-emerald)]">{TRIAL.start.day}</dt>
                  <dd className="s-small mt-0.5">{TRIAL.start.detail}</dd>
                </div>
                <div className="text-right">
                  <dt className="s-muted text-[0.875rem] font-medium">{TRIAL.end.day}</dt>
                  <dd className="s-small mt-0.5">{TRIAL.end.detail}</dd>
                </div>
              </dl>

              <Link href="/signup" className="s-btn s-btn--primary mt-8 w-full justify-center">
                {TRIAL.cta}
              </Link>
              <p className="s-faint mt-4 text-[0.8125rem] leading-relaxed">
                Nothing is charged when the trial ends: you pay only if you choose to
                subscribe.
              </p>
              <span className="s-hx__sheen" aria-hidden="true" />
            </div>

            {/* Everything included, lifting off around the plan (wide screens). */}
            {PRODUCT_AREAS.map((area, i) => {
              const Icon = area.icon;
              return (
                <span
                  key={area.slug}
                  className="s-px__chip"
                  data-side={i % 2 ? "right" : "left"}
                  style={{ "--i": i, "--row": Math.floor(i / 2) } as React.CSSProperties}
                  aria-hidden="true"
                >
                  <Icon className="size-4 text-[var(--s-emerald)]" strokeWidth={1.75} />
                  {area.label}
                </span>
              );
            })}
          </div>
        </div>
        <div className="s-hx__floor" aria-hidden="true" />
      </div>
    </section>
  );
}
