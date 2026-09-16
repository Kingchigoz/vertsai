import { SectionLabel } from "@/components/ui/SectionLabel";
import type { Provenance } from "@/lib/trading/development-presentation";

/**
 * What the frozen half was drawn from.
 *
 * ─── Why it is one step away rather than on the page ───────────────────────────────
 *
 * The same argument Insights makes about its methodology. "Read 60 reviews across 70 trades,
 * covering 2 January to 19 September" is the most reassuring line on the screen to somebody
 * who already trusts the engine and the most alienating to somebody meeting it. It has to be
 * findable, auditable and permanent; it does not have to be first.
 *
 * ─── Why a Development needs one at all ────────────────────────────────────────────
 *
 * Because the before is frozen, and a trader who imports two years of history next month and
 * watches it not move is owed an answer better than "that is how it works". Phase 5A keeps
 * the window alongside the figure precisely so this can be answered later, and this is where
 * the answer lives.
 *
 * Opens with no JavaScript, like every other fold in this product.
 */
export function DevelopmentProvenance({ provenance }: { provenance: Provenance }) {
  return (
    <details className="group border-line mt-10 border-t pt-6">
      <summary className="label text-faint hover:text-muted marker:content-none cursor-pointer list-none transition-colors duration-150">
        Where the before came from
        <span aria-hidden="true" className="ml-2 inline-block group-open:hidden">
          +
        </span>
        <span aria-hidden="true" className="ml-2 hidden group-open:inline-block">
          −
        </span>
      </summary>

      <div className="mt-6 flex flex-col gap-10 sm:flex-row sm:gap-16">
        <div className="min-w-0">
          <SectionLabel tone="faint">The window</SectionLabel>
          <ul className="mt-4 flex flex-col gap-2">
            {provenance.lines.map((line) => (
              <li key={line} className="text-muted max-w-[52ch] text-small">
                {line}
              </li>
            ))}
          </ul>
        </div>

        <div className="min-w-0">
          <SectionLabel tone="faint">What a comparison has to clear</SectionLabel>
          <ul className="mt-4 flex flex-col gap-2">
            {provenance.floors.map((floor) => (
              <li key={floor} className="text-muted max-w-[52ch] text-small">
                {floor}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </details>
  );
}
