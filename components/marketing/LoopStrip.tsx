import { RotateCw } from "lucide-react";

/**
 * The development loop as one horizontal mechanism.
 *
 * A single rule runs behind every node so the eye reads one process rather than five
 * tiles, and the only emerald is the return to the start — the point being that this
 * closes, and that closing is where the change compounds. Five columns at lg, a
 * vertical spine below that, which suits a narrow screen better than five slivers.
 */
const STEPS = [
  { step: "Trade", body: "What you did, and what you were working from." },
  { step: "Reflect", body: "What the data cannot know — intent, doubt, pressure." },
  { step: "Discover", body: "Behaviour that repeats across enough history to matter." },
  { step: "Develop", body: "One recurring pattern becomes a deliberate focus." },
  { step: "Measure", body: "Whether it changed, separately from P&L." },
];

export function LoopStrip() {
  return (
    <div className="relative">
      <div
        aria-hidden="true"
        className="bg-line-strong absolute top-1.5 left-[5px] h-[calc(100%-2rem)] w-px lg:top-[5px] lg:left-0 lg:h-px lg:w-full"
      />

      <ol className="relative grid gap-6 lg:grid-cols-5 lg:gap-6">
        {STEPS.map((item, i) => (
          <li key={item.step} className="relative pl-7 lg:pl-0">
            <span
              aria-hidden="true"
              className="bg-bg border-line-strong absolute top-0 left-0 block size-[11px] rounded-full border"
            />
            <h3 className="label mt-0 flex items-baseline gap-2.5 lg:mt-6">
              <span className="text-faint font-mono">{String(i + 1).padStart(2, "0")}</span>
              <span className="text-text">{item.step}</span>
            </h3>
            <p className="text-muted mt-2.5 max-w-[17rem] text-small">{item.body}</p>
          </li>
        ))}
      </ol>

      <div className="mt-7 flex items-center gap-3 pl-7 lg:pl-0">
        <RotateCw className="text-accent size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
        <span className="label text-accent">Trade again</span>
        <span aria-hidden="true" className="bg-accent/25 h-px flex-1" />
      </div>
    </div>
  );
}
