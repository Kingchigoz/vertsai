import { Figure } from "@/components/marketing/Figure";
import { SectionLabel } from "@/components/ui/SectionLabel";

/**
 * Structure, not scale.
 *
 * A thin band for what most tools measure, over a deeper one for what produced it.
 * The proportions say "the trade is the surface of something larger" without
 * implying any measurement.
 */
export function TwoLayers() {
  return (
    <Figure
      label="Where most tools stop"
      caption="The trade is the output. The trader is what produced it — and the part that carries into the next one."
    >
      <div className="space-y-3">
        <div className="border-line bg-surface-raised rounded-xl border p-5">
          <SectionLabel tone="faint" className="block">
            Most trading tools stop here
          </SectionLabel>
          <p className="mt-3 text-title">The trade</p>
          <p className="text-muted mt-2 text-small">
            What was bought, what was sold, what it returned.
          </p>
        </div>

        <div
          aria-hidden="true"
          className="bg-line-strong mx-auto h-6 w-px"
        />

        <div className="border-accent/30 bg-accent/5 rounded-xl border p-5 sm:p-8">
          <SectionLabel tone="accent" className="block">
            Vertsai asks about
          </SectionLabel>
          <p className="mt-3 text-title">The trader</p>
          <p className="text-muted mt-2 max-w-xl text-small">
            How you waited, decided, sized, and responded when the information
            changed — the behaviour that will show up again tomorrow, on a different
            symbol.
          </p>
        </div>
      </div>
    </Figure>
  );
}
