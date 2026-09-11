import { SectionLabel } from "@/components/ui/SectionLabel";
import { cn } from "@/lib/cn";

/**
 * Outcome against execution, compressed to fit beside its own argument.
 *
 * The full-scale version of this diagram lives on /principles and is untouched. The
 * homepage needs the idea to land in one glance, not to be studied, so this drops the
 * axis rails and the per-quadrant notes and keeps the one thing that carries it: the
 * emerald runs along the top row, which is the execution axis, and ignores the
 * left-to-right outcome axis completely.
 *
 * Every competitor colours this grid by whether the trade made money. Reading it the
 * other way is the entire product.
 */
const QUADRANTS = [
  {
    verdict: "A trade you would take again.",
    axes: "Executed well · Lost money",
    good: true,
  },
  { verdict: "Won, and earned it.", axes: "Executed well · Made money", good: true },
  {
    verdict: "Both the process and the result failed.",
    axes: "Executed poorly · Lost money",
    good: false,
  },
  {
    verdict: "Won despite yourself.",
    axes: "Executed poorly · Made money",
    good: false,
  },
];

export function HomeQuadrant() {
  return (
    <figure>
      <div className="grid gap-2 sm:grid-cols-2">
        {QUADRANTS.map((q) => (
          <div
            key={q.verdict}
            className={cn(
              "flex min-h-[8.5rem] flex-col justify-between rounded-xl p-5 ring-1 ring-inset lg:min-h-[10rem] lg:p-6",
              q.good
                ? "bg-accent/[0.07] ring-accent/30"
                : "bg-surface/40 ring-line",
            )}
          >
            <SectionLabel tone={q.good ? "accent" : "faint"}>{q.axes}</SectionLabel>
            <p
              className={cn(
                "mt-6 text-[clamp(1rem,1.3vw,1.25rem)] leading-snug",
                q.good ? "text-text" : "text-muted",
              )}
            >
              {q.verdict}
            </p>
          </div>
        ))}
      </div>

      <figcaption className="text-faint mt-4 text-small">
        Emerald marks the rows where you followed your own plan — not the columns where
        you made money.
      </figcaption>
    </figure>
  );
}
