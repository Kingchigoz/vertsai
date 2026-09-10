import { CtaBand } from "@/components/marketing/CtaBand";
import { PageHero } from "@/components/marketing/PageHero";
import { PricingHeroMark } from "@/components/marketing/PricingHeroMark";
import { SectionLabel } from "@/components/ui/SectionLabel";

export const metadata = {
  title: "Pricing",
  description:
    "Vertsai pricing is not finalised yet. It will be published once the first version is in traders' hands.",
};

/*
 * ─────────────────────────────────────────────────────────────────────────────
 * PRICING IS NOT DECIDED YET.
 *
 * There are deliberately no plans, figures or tiers on this page. A made-up price
 * presented as real is the fastest way to lose a visitor's trust, and it would be
 * the one piece of invented data on the entire site.
 *
 * To publish real pricing: fill in PLANS below and render it in place of the
 * `NOT_YET` block. The page structure, hero and CTA stay exactly as they are.
 * ─────────────────────────────────────────────────────────────────────────────
 */

/** What each plan will need to state, once the model is decided. */
const WHAT_IT_WILL_COVER = [
  "What a single trader gets, and what it costs.",
  "How trade history, screenshots and storage are handled over time.",
  "How much of the Vertsai Coach is included.",
  "Whether there is a free way to start.",
];

export default function PricingPage() {
  return (
    <div className="relative overflow-hidden">
      <div className="relative mx-auto w-full max-w-[1600px] px-6 lg:px-14">
        <PageHero
          eyebrow="Pricing"
          title={
            <>
              Pricing designed
              <br />
              around your
            </>
          }
          accent="development."
          lead="Vertsai is being built with real traders before it is packaged. Pricing will be published once the first version is in their hands and we know what it is genuinely worth — not before."
          media={<PricingHeroMark />}
        />

        <section className="border-line grid gap-8 border-t py-16 lg:grid-cols-12 lg:gap-16 lg:py-24">
          <div className="lg:col-span-3">
            <SectionLabel as="h2" className="lg:sticky lg:top-32 block">
              What it will cover
            </SectionLabel>
          </div>

          <div className="lg:col-span-9">
            <ul className="grid gap-x-16 sm:grid-cols-2">
              {WHAT_IT_WILL_COVER.map((item, i) => (
                <li
                  key={item}
                  className="border-line flex items-baseline gap-5 border-b py-5"
                >
                  <span className="text-faint shrink-0 font-mono text-small">
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  <span className="text-muted">{item}</span>
                </li>
              ))}
            </ul>

            <p className="text-muted mt-10 max-w-2xl text-small">
              Create an account now and you will be among the traders shaping what
              Vertsai becomes — and the first to hear when pricing is set.
            </p>
          </div>
        </section>

        <CtaBand />
      </div>
    </div>
  );
}
