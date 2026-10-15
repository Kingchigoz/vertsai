import { cn } from "@/lib/cn";
import { glass } from "@/components/app/trades/glass";

/**
 * Under an empty screen's statement and example: what the area does, in three steps, each with its
 * own small picture (King, 2026-10-14: "i love how trade is designed ... let's do that for playbook
 * insight development calendar and finance"). The same strip as Trades' first run, so on a big
 * screen every empty screen is a full composition rather than a block at the top.
 *
 * The pictures are still: no loops, no motion (light on the browser). Every figure in them is an
 * example, and the strip says so.
 */
export interface FirstRunStep {
  title: string;
  text: string;
  art: React.ReactNode;
}

export function FirstRunSteps({ steps, note = "All figures on this page are examples.", className }: { steps: readonly FirstRunStep[]; note?: string; className?: string }) {
  return (
    <div className={cn("mt-16 xl:mt-20", className)}>
      {/*
       * Three across only where each picture has room (from xl); a tablet's third of the width
       * cuts the pictures' labels and figures. Between md and xl each step is one row, the
       * picture beside its words; on a phone, stacked.
       */}
      <ol className="grid gap-4 lg:gap-5 xl:grid-cols-3">
        {steps.map((step, index) => (
          <li key={step.title} className={cn(glass.tile, "flex min-w-0 flex-col px-6 py-6 md:max-xl:flex-row md:max-xl:items-center md:max-xl:gap-8")}>
            <div aria-hidden="true" className="flex h-[11rem] items-center md:max-xl:w-[22rem] md:max-xl:shrink-0">
              {step.art}
            </div>
            <div className="min-w-0">
              <span className="text-accent-ink mt-6 block text-[0.8125rem] font-semibold tabular-nums md:max-xl:mt-0">0{index + 1}</span>
              <p className="mt-1.5 text-[1.0625rem] font-semibold tracking-[-0.01em]">{step.title}</p>
              <p className="text-muted mt-1.5 text-[0.9375rem] leading-relaxed">{step.text}</p>
            </div>
          </li>
        ))}
      </ol>
      <p className="text-faint mt-4 text-small">{note}</p>
    </div>
  );
}

/** The small card each picture sits on, as Trades' ticket and journal. */
export const ART = "bg-bg/40 w-full max-w-sm rounded-xl px-5 py-4 shadow-[0_0_0_1px_var(--color-line)]";

/**
 * The example's cursor, as on Trades: it comes in from the lower right, lands on (x, y) inside the
 * example (any CSS length; the example is an inline-size container, so cqw works), presses once at
 * `at` + 1000ms, then fades. Played once, never looped; hidden for reduced motion. Drawn inside an
 * element that is `relative` and `[container-type:inline-size]`.
 */
export function FirstRunCursor({ x, y, at, className }: { x: string; y: string; at: number; className?: string }) {
  return (
    <>
      <style>{CURSOR}</style>
      <svg
        aria-hidden="true"
        className={cn("frc pointer-events-none absolute top-0 left-0 z-10 size-5 drop-shadow-[0_2px_4px_rgb(0_0_0/0.45)]", className)}
        viewBox="0 0 20 20"
        style={{ "--cx": x, "--cy": y, "--d": `${at}ms` } as React.CSSProperties}
      >
        <path d="M3 2 L3 16 L7 12.5 L9.8 18 L12.2 17 L9.5 11.6 L15 11.4 Z" fill="var(--color-text)" stroke="var(--color-bg)" strokeWidth="1.2" strokeLinejoin="round" />
      </svg>
    </>
  );
}

/** When the cursor presses, from its `at`: for the pressed thing's own change. */
export const PRESS_AFTER = 1000;

const CURSOR = `
.frc { opacity: 0; animation: frc 1500ms cubic-bezier(0.23,1,0.32,1) both; animation-delay: var(--d); }
@keyframes frc {
  0% { opacity: 0; transform: translate(min(22rem, 70cqw), 13rem); }
  15% { opacity: 1; }
  60% { opacity: 1; transform: translate(var(--cx), var(--cy)) scale(1); }
  67% { transform: translate(var(--cx), var(--cy)) scale(0.86); }
  74% { opacity: 1; transform: translate(var(--cx), var(--cy)) scale(1); }
  100% { opacity: 0; transform: translate(calc(var(--cx) + 0.8rem), calc(var(--cy) + 0.9rem)) scale(1); }
}
@media (prefers-reduced-motion: reduce) { .frc { display: none; } }
`;
