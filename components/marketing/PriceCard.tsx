import { PriceTrialRail } from "@/components/marketing/PriceTrialRail";
import { ButtonLink } from "@/components/ui/Button";
import { SectionLabel } from "@/components/ui/SectionLabel";
import { PRICE, TRIAL } from "@/lib/pricing";

/**
 * The offer, built as an instrument panel rather than a marketing card.
 *
 * Three things changed from the version before it, all for the same reason — a raised
 * grey rectangle with a soft glow is what every SaaS pricing page looks like, and this
 * product does not look like those anywhere else.
 *
 *   · The ground is the site's deepest, not a lifted surface, so the panel reads as a
 *     well cut into the page instead of a tile floating on it. The glow is gone.
 *   · A ruled header names the panel, which is how a readout is labelled and how none
 *     of the cards on the internet are.
 *   · The figure is measured. A bracket is drawn against the number in the brand's own
 *     measurement idiom — the same device as the homepage hero, where the whole thesis
 *     is the distance between two things. Here it says: this is the quantity.
 *
 * Content is unchanged and deliberately thin: what you pay, when it starts, the way
 * in. The plan's terms sit on the page below at full measure, where they are legible.
 */
export function PriceCard() {
  return (
    <div className="ring-line bg-hero-ground overflow-hidden rounded-xl ring-1">
      <div className="border-line flex items-center justify-between border-b px-7 py-4 lg:px-8">
        <SectionLabel tone="faint">Pricing</SectionLabel>
        <SectionLabel tone="accent">{TRIAL.label}</SectionLabel>
      </div>

      <div className="p-7 lg:p-8">
        {/*
         * The measured figure. The bracket stretches to the numeral's own height, so
         * it holds at every step of the clamp without a hard-coded size.
         *
         * The numeral carries the homepage headline's gradient, and the currency symbol
         * is set small and raised — left at full height in front of a display numeral
         * it is the fastest way to look like a shelf label. `leading-none` matters more
         * than it looks: without it the numeral inherits the body's 1.65 and reserves
         * half again its own height in empty space.
         */}
        <div className="flex items-stretch gap-5">
          <span
            aria-hidden="true"
            className="border-accent/55 w-2.5 shrink-0 border-y border-l"
          />
          <p className="flex items-baseline">
            <span className="text-[clamp(2.875rem,5.2vw,4rem)] leading-none font-extrabold tracking-[-0.04em]">
              <span className="text-accent-light align-super text-[0.4em] font-semibold tracking-normal">
                {PRICE.symbol}
              </span>
              <span className="from-accent-light via-accent to-accent-deep bg-linear-to-r bg-clip-text text-transparent">
                {PRICE.amount}
              </span>
            </span>
            <span className="text-faint ml-3 font-mono text-small">
              / {PRICE.period}
            </span>
          </p>
        </div>

        {/* Aligned to the figure, clear of the bracket: 10px rule + 20px gap. */}
        <p className="text-faint mt-5 pl-[30px] text-small">{PRICE.terms}</p>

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
        <p className="text-faint mt-6 text-xs leading-relaxed">
          Billing is not switched on yet. Nothing is charged when the trial ends, and
          you will not be billed without notice.
        </p>
      </div>
    </div>
  );
}
