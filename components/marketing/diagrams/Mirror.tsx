import { Figure } from "@/components/marketing/Figure";
import { SectionLabel } from "@/components/ui/SectionLabel";

/**
 * The page's own title, made literal.
 *
 * Two columns facing an emerald centre line. Left, what a broker or a journal
 * records. Right, what the same trade records about the person who took it.
 * The rows are deliberately parallel — each behaviour sits opposite the datum it
 * hides behind.
 */
const REFLECTIONS: Array<[string, string]> = [
  ["Entry", "How long you waited before taking it"],
  ["Exit", "Whether you respected your own invalidation"],
  ["Size", "What your confidence was doing"],
  ["Result", "How you responded to being wrong"],
];

export function Mirror() {
  return (
    <Figure
      label="The same trade, read twice"
      caption="The left column is what your broker knows. The right column is what it costs you to ignore."
    >
      <div className="relative">
        {/* The mirror itself. */}
        <div
          aria-hidden="true"
          className="bg-accent/40 absolute inset-y-0 left-1/2 hidden w-px sm:block"
        />

        <dl className="space-y-3">
          {REFLECTIONS.map(([recorded, revealed]) => (
            <div
              key={recorded}
              className="grid gap-3 sm:grid-cols-2 sm:gap-0"
            >
              <dt className="bg-surface-raised border-line rounded-xl border p-4 sm:mr-6 sm:rounded-r-none">
                <SectionLabel tone="faint" className="block">
                  Recorded
                </SectionLabel>
                <span className="mt-3 block text-title">{recorded}</span>
              </dt>

              <dd className="border-accent/25 bg-accent/5 rounded-xl border p-4 sm:ml-6">
                <SectionLabel tone="accent" className="block">
                  Also recorded
                </SectionLabel>
                <span className="text-muted mt-3 block">{revealed}</span>
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </Figure>
  );
}
