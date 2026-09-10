import { Figure } from "@/components/marketing/Figure";
import { SectionLabel } from "@/components/ui/SectionLabel";
import { cn } from "@/lib/cn";

/**
 * Outcome × Execution.
 *
 * The whole Vertsai thesis in one graphic: emerald falls on both cells where the
 * process was followed, regardless of whether the trade made money. The accent
 * tracks the vertical axis and never the horizontal one.
 *
 * Built as an HTML grid rather than SVG so the labels stay real selectable text,
 * reflow to one column on narrow screens, and reach screen readers for free.
 */

interface Cell {
  outcome: string;
  execution: string;
  verdict: string;
  /** True when the process was followed — the only thing that earns the accent. */
  good: boolean;
}

const CELLS: Cell[] = [
  {
    execution: "Executed well",
    outcome: "Lost money",
    verdict: "A trade you would take again.",
    good: true,
  },
  {
    execution: "Executed well",
    outcome: "Made money",
    verdict: "Won, and earned it.",
    good: true,
  },
  {
    execution: "Executed poorly",
    outcome: "Lost money",
    verdict: "The result and the process both failed.",
    good: false,
  },
  {
    execution: "Executed poorly",
    outcome: "Made money",
    verdict: "Won despite yourself. The habit will return.",
    good: false,
  },
];

export function OutcomeExecutionMatrix() {
  return (
    <Figure
      label="Outcome × Execution"
      caption="Most journals colour this grid left to right, by whether the trade made money. Vertsai colours it bottom to top, by whether you followed your own plan."
    >
      <div className="grid gap-3 sm:grid-cols-2">
        {CELLS.map((cell) => (
          <div
            key={cell.verdict}
            className={cn(
              "rounded-xl border p-5",
              cell.good
                ? "border-accent/35 bg-accent/5"
                : "border-line bg-surface-raised",
            )}
          >
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <SectionLabel tone={cell.good ? "accent" : "faint"}>
                {cell.execution}
              </SectionLabel>
              <span className="text-faint text-small" aria-hidden="true">
                ·
              </span>
              <SectionLabel tone="faint">{cell.outcome}</SectionLabel>
            </div>

            <p className={cn("mt-4", cell.good ? "text-text" : "text-muted")}>
              {cell.verdict}
            </p>
          </div>
        ))}
      </div>
    </Figure>
  );
}
