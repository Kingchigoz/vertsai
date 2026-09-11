import Link from "next/link";
import { ArrowRight, BookOpen, Compass, LineChart } from "lucide-react";

/**
 * What to do first, on a day when there is nothing to look at.
 *
 * An empty dashboard's real job is to stop being empty, and a row of three ordered
 * steps does more for that than three separate calls to action scattered across the
 * panels. The order is the product's own loop — record, define, focus — so following
 * it teaches the model as well as filling the database.
 *
 * Drawn on a rail with a node per step, the same device the marketing site uses for
 * anything that happens in sequence.
 */
const STEPS = [
  {
    icon: LineChart,
    title: "Record a trade",
    body: "What you did, and what you were working from.",
    href: "/app/trades",
  },
  {
    icon: BookOpen,
    title: "Write a setup",
    body: "Your rules, in your words, before the pressure.",
    href: "/app/playbook",
  },
  {
    icon: Compass,
    title: "Find a focus",
    body: "One behaviour worth working on at a time.",
    href: "/app/development",
  },
];

export function StartSteps() {
  return (
    <section aria-label="Getting started" className="relative">
      <div
        aria-hidden="true"
        className="bg-line-strong absolute top-[7px] left-[7px] hidden h-px w-[calc(100%-14px)] sm:block"
      />

      <ol className="grid gap-6 sm:grid-cols-3 sm:gap-5">
        {STEPS.map((step, i) => {
          const Icon = step.icon;

          return (
            <li key={step.href} className="relative">
              <Link href={step.href} className="group block">
                <span
                  aria-hidden="true"
                  className="bg-bg border-line-strong group-hover:border-accent relative z-10 mb-5 flex size-[15px] items-center justify-center rounded-full border transition-colors duration-200"
                >
                  <span className="bg-accent size-[5px] rounded-full opacity-0 transition-opacity duration-200 group-hover:opacity-100" />
                </span>

                <span className="flex items-center gap-2.5">
                  <Icon
                    className="text-faint group-hover:text-accent size-4 shrink-0 transition-colors duration-200"
                    strokeWidth={1.5}
                    aria-hidden="true"
                  />
                  <span className="text-faint font-mono text-small">
                    {String(i + 1).padStart(2, "0")}
                  </span>
                </span>

                <span className="mt-3 flex items-center gap-2 text-[1.0625rem] leading-snug">
                  {step.title}
                  <ArrowRight
                    className="text-faint group-hover:text-accent size-3.5 shrink-0 transition-all duration-200 group-hover:translate-x-0.5"
                    aria-hidden="true"
                  />
                </span>

                <span className="text-muted mt-2 block max-w-[18rem] text-small">
                  {step.body}
                </span>
              </Link>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
