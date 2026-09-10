import { Figure } from "@/components/marketing/Figure";
import { SectionLabel } from "@/components/ui/SectionLabel";

/**
 * The boundary the product refuses to cross.
 *
 * Above the line, observable behaviour — things that happened and can be pointed at.
 * Below it, the conclusions about a person that those things do not prove. The lower
 * zone is deliberately unlit: it is drawn to be visible and withheld, not offered.
 *
 * Vertical by design so it stays legible in a narrow rail.
 */

const OBSERVABLE = [
  "Entered before the setup confirmed.",
  "Moved a stop that was already set.",
  "Sized up after a loss.",
];

const NOT_CLAIMED = [
  "That you are impatient.",
  "That you are undisciplined.",
  "That you are afraid.",
];

export function TheLimit() {
  return (
    <Figure
      label="What trading can and cannot say"
      caption="Vertsai reaches the line on its own. Only you decide whether anything crosses it."
    >
      <div className="border-accent/25 bg-accent/5 rounded-xl border p-5">
        <SectionLabel tone="accent" className="block">
          What it can show
        </SectionLabel>
        <ul className="mt-4 space-y-3">
          {OBSERVABLE.map((item) => (
            <li key={item} className="text-small">
              {item}
            </li>
          ))}
        </ul>
      </div>

      {/* The limit itself. */}
      <div className="flex items-center gap-4 py-5">
        <span aria-hidden="true" className="bg-accent/40 h-px flex-1" />
        <SectionLabel tone="accent">The limit</SectionLabel>
        <span aria-hidden="true" className="bg-accent/40 h-px flex-1" />
      </div>

      <div className="border-line rounded-xl border border-dashed p-5">
        <SectionLabel tone="faint" className="block">
          What it does not claim
        </SectionLabel>
        <ul className="mt-4 space-y-3">
          {NOT_CLAIMED.map((item) => (
            <li key={item} className="text-faint text-small">
              {item}
            </li>
          ))}
        </ul>
      </div>
    </Figure>
  );
}
