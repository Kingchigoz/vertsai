import { Figure } from "@/components/marketing/Figure";
import { SectionLabel } from "@/components/ui/SectionLabel";

/**
 * A picture of attention, not a metric.
 *
 * A field of faint marks against a single emerald one. No count is stated and none
 * should be inferred — the point is the ratio between everything you could work on
 * and the one thing you are working on.
 */
const FIELD = 23;

export function FocusRatio() {
  return (
    <Figure
      label="Where attention goes"
      caption="A long list of weaknesses is not feedback. Vertsai picks the behaviour worth the most to you right now, and leaves the rest alone until it is."
    >
      <div className="flex flex-col gap-8 sm:flex-row sm:items-center sm:gap-12">
        <div
          className="flex max-w-sm flex-wrap gap-3"
          role="img"
          aria-label="A field of dimmed marks with a single highlighted one, showing one focus chosen from many possible areas."
        >
          {Array.from({ length: FIELD }).map((_, i) => (
            <span
              key={i}
              aria-hidden="true"
              className="bg-line-strong size-2.5 rounded-full"
            />
          ))}
          <span
            aria-hidden="true"
            className="bg-accent size-2.5 rounded-full ring-4 ring-accent/20"
          />
        </div>

        <div className="sm:border-line sm:border-l sm:pl-12">
          <SectionLabel tone="accent" className="block">
            One focus
          </SectionLabel>
          <p className="text-muted mt-4 max-w-xs text-small">
            Everything else stays visible in your history. It is simply not what you
            are being asked to change this month.
          </p>
        </div>
      </div>
    </Figure>
  );
}
