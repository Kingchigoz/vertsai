import { PriceTrialRail } from "@/components/marketing/PriceTrialRail";
import { ButtonLink } from "@/components/ui/Button";
import { SectionLabel } from "@/components/ui/SectionLabel";
import { PRICE, TRIAL } from "@/lib/pricing";

/**
 * The offer, stated once.
 *
 * There is one plan, so this is not a tier — it is the price. That removes the entire
 * apparatus a pricing page usually needs: no column headers, no feature matrix, no
 * "most popular" ribbon, no struck-through anchor price.
 *
 * The card holds the offer and nothing else — what you pay, when it starts, and the
 * way in. Everything a buyer might also want to know is on the page around it, where
 * it has the full measure to be legible. A card carrying its own feature list grows
 * into a slab the headline beside it cannot balance, which is what the first version
 * of this did at ~740px.
 *
 * Stripping it back is not the same as shrinking it, though. The height that left was
 * dead space and duplicated copy; the figure and the padding are what give the offer
 * presence, so both sit above where the lean pass put them. It lands near 505px —
 * substantial against a ~300px headline column, without towering over it.
 *
 * The emerald radial is the same device as the homepage hero and close, at lower
 * strength — enough to tie this to the rest of the site without repeating a layout.
 */
export function PriceCard() {
  return (
    <div className="ring-line bg-surface/40 relative overflow-hidden rounded-2xl p-8 ring-1 lg:p-10">
      <div
        aria-hidden="true"
        className="from-accent/12 pointer-events-none absolute -top-1/3 -right-1/4 size-[360px] rounded-full bg-radial-[at_50%_50%] to-transparent to-70% blur-2xl"
      />

      <div className="relative">
        <SectionLabel tone="accent">{TRIAL.label}, then</SectionLabel>

        {/*
         * The numeral carries the same gradient as the homepage headline, which is what
         * makes the price read as the brand making a statement rather than as a table
         * cell. The currency symbol is set small and raised rather than left at full
         * height — the single most common way a price ends up looking like a shelf
         * label. `leading-none` matters more than it looks: without it the numeral
         * inherits the body's 1.65 and reserves half a card of empty space.
         */}
        <p className="mt-7 flex items-baseline">
          <span className="text-[clamp(3rem,5.6vw,4.5rem)] leading-none font-extrabold tracking-[-0.04em]">
            <span className="text-accent-light align-super text-[0.42em] font-semibold tracking-normal">
              {PRICE.symbol}
            </span>
            <span className="from-accent-light via-accent to-accent-deep bg-linear-to-r bg-clip-text text-transparent">
              {PRICE.amount}
            </span>
          </span>
          <span className="text-faint ml-2.5 font-mono text-small">
            / {PRICE.period}
          </span>
        </p>

        <p className="text-faint mt-4 text-small">{PRICE.terms}</p>

        <PriceTrialRail className="border-line mt-8 border-t pt-8" />

        <div className="mt-9">
          <ButtonLink
            href="/signup"
            variant="primary"
            size="lg"
            className="h-13 px-7 text-body"
          >
            {TRIAL.cta}
          </ButtonLink>
        </div>

        {/*
         * Said plainly rather than buried. Nobody reaches a checkout from here yet, and
         * a visitor who discovers that for themselves trusts the next claim less.
         */}
        <p className="text-faint mt-7 text-xs leading-relaxed">
          Billing is not switched on yet. Nothing is charged when the trial ends, and
          you will not be billed without notice.
        </p>
      </div>
    </div>
  );
}
