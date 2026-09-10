import { SectionLabel } from "@/components/ui/SectionLabel";

/**
 * The pricing hero, built rather than photographed.
 *
 * A plan card with the number deliberately absent — a blank rule where the price
 * will eventually sit. It states the page's honest position visually: the shape of
 * the offer exists, the figure does not yet.
 *
 * Nothing here implies a tier count, a currency or an amount. When pricing is
 * decided this component is replaced, not edited around.
 */
export function PricingHeroMark() {
  return (
    <div className="relative flex h-[240px] w-full items-center justify-center sm:h-[300px] lg:h-[360px]">
      <div className="border-accent/25 bg-surface/60 w-full max-w-sm rounded-2xl border p-8">
        <SectionLabel tone="accent" className="block">
          Vertsai
        </SectionLabel>

        {/* Where the number goes. */}
        <div className="mt-8 flex items-end gap-3">
          <span
            aria-hidden="true"
            className="bg-line-strong h-14 w-32 rounded-md"
          />
          <span className="text-faint pb-1 font-mono text-small">/ month</span>
        </div>

        <p className="text-muted mt-6 text-small">
          The figure is not set. When it is, it will be published here — not
          estimated, not anchored, not tested on you first.
        </p>

        <div className="border-line mt-8 space-y-3 border-t pt-6">
          {[0, 1, 2].map((i) => (
            <span
              key={i}
              aria-hidden="true"
              className="bg-line block h-2 rounded-full"
              style={{ width: `${[86, 68, 74][i]}%` }}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
