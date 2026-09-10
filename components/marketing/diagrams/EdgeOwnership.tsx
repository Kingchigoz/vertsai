import { Figure } from "@/components/marketing/Figure";
import { SectionLabel } from "@/components/ui/SectionLabel";

/**
 * Who owns what.
 *
 * The asymmetry is the argument: everything that defines a trade is the trader's,
 * and Vertsai's entire contribution is one question about it. A product that told
 * you what to trade would have these two columns the other way around.
 */

const YOURS = [
  "Which setups you trade",
  "What confirms them",
  "What invalidates them",
  "How risk is handled",
  "When you are willing to trade",
  "What proper execution means",
];

export function EdgeOwnership() {
  return (
    <Figure
      label="Who defines what"
      caption="Vertsai does not have an opinion about your strategy. It has one question about your execution of it."
    >
      <div className="border-line bg-surface-raised rounded-xl border p-5">
        <SectionLabel className="block">Yours</SectionLabel>
        <ul className="mt-4 space-y-3">
          {YOURS.map((item) => (
            <li key={item} className="flex items-baseline gap-3 text-small">
              <span
                aria-hidden="true"
                className="bg-line-strong mt-1.5 size-1 shrink-0 rounded-full"
              />
              {item}
            </li>
          ))}
        </ul>
      </div>

      <div aria-hidden="true" className="bg-line-strong mx-auto h-6 w-px" />

      <div className="border-accent/30 bg-accent/5 rounded-xl border p-5">
        <SectionLabel tone="accent" className="block">
          Vertsai&rsquo;s
        </SectionLabel>
        <p className="mt-4 text-title">Did you follow it?</p>
      </div>
    </Figure>
  );
}
