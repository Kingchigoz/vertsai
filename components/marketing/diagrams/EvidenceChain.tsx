import { Figure } from "@/components/marketing/Figure";
import { SectionLabel } from "@/components/ui/SectionLabel";
import { cn } from "@/lib/cn";

/**
 * Behaviour → Evidence → Observation → ⟨you decide⟩ → Meaning.
 *
 * The fourth link is a gate rather than a step: nothing reaches "meaning" without
 * the trader confirming it. That gate is the difference between reflecting and
 * diagnosing, so it is the only emerald in the diagram.
 */

const LINKS = [
  { label: "Behaviour", body: "Something you did, more than once." },
  { label: "Evidence", body: "The specific trades it happened on." },
  { label: "Observation", body: "What Vertsai noticed, shown with its proof." },
  { label: "You decide", body: "Does this resonate? Yes, not really, or not sure.", gate: true },
  { label: "Meaning", body: "Only what you confirmed becomes development." },
];

export function EvidenceChain() {
  return (
    <Figure
      label="How an observation earns its conclusion"
      caption="Vertsai can reach the fourth step on its own. It cannot pass it. That step belongs to you."
    >
      <ol className="grid gap-3 sm:grid-cols-5">
        {LINKS.map((link, i) => (
          <li
            key={link.label}
            className={cn(
              "relative rounded-xl border p-4",
              link.gate
                ? "border-accent/40 bg-accent/5"
                : "border-line bg-surface-raised",
            )}
          >
            <span className="text-faint block font-mono text-small">
              {String(i + 1).padStart(2, "0")}
            </span>
            <SectionLabel
              tone={link.gate ? "accent" : "muted"}
              className="mt-3 block"
            >
              {link.label}
            </SectionLabel>
            <p className="text-muted mt-3 text-small">{link.body}</p>
          </li>
        ))}
      </ol>
    </Figure>
  );
}
