import Link from "next/link";
import { ArrowRight, Check } from "lucide-react";

import { onboardingSteps, type OnboardingFacts } from "@/lib/trading/onboarding";
import { cn } from "@/lib/cn";

/**
 * What to do first, on a day when there is nothing to look at.
 *
 * An empty dashboard's real job is to stop being empty, and a row of three ordered
 * steps does more for that than three separate calls to action scattered across the
 * panels. The order is the product's own dependency — account, trade, setup — so
 * following it teaches how Vertsai is put together as well as filling the database.
 *
 * Drawn on a rail with a node per step, the same device the marketing site uses for
 * anything that happens in sequence.
 *
 * A step already done is marked, not removed. Three steps that shrink to two would
 * make the rail move under the trader between visits, and the completed node is the
 * only thing on Home that ever says "you did that".
 */
export function StartSteps({ facts }: { facts: OnboardingFacts }) {
  const steps = onboardingSteps(facts);

  return (
    <section aria-label="Getting started" className="relative">
      <div
        aria-hidden="true"
        className="bg-line-strong absolute top-[7px] left-[7px] hidden h-px w-[calc(100%-14px)] sm:block"
      />

      <ol className="grid gap-6 sm:grid-cols-3 sm:gap-5">
        {steps.map((step, i) => {
          const Icon = step.done ? Check : step.icon;

          return (
            <li key={step.href} className="relative">
              <Link href={step.href} className="group block">
                <span
                  aria-hidden="true"
                  className={cn(
                    "bg-bg relative z-10 mb-5 flex size-[15px] items-center justify-center rounded-full border transition-colors duration-200",
                    step.done
                      ? "border-accent"
                      : "border-line-strong group-hover:border-accent",
                  )}
                >
                  <span
                    className={cn(
                      "bg-accent size-[5px] rounded-full transition-opacity duration-200",
                      step.done ? "opacity-100" : "opacity-0 group-hover:opacity-100",
                    )}
                  />
                </span>

                <span className="flex items-center gap-2.5">
                  <Icon
                    className={cn(
                      "size-4 shrink-0 transition-colors duration-200",
                      step.done ? "text-accent" : "text-faint group-hover:text-accent",
                    )}
                    strokeWidth={1.5}
                    aria-hidden="true"
                  />
                  <span className="text-faint font-mono text-small">
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  {step.done ? (
                    <span className="label text-accent">Done</span>
                  ) : null}
                </span>

                <span
                  className={cn(
                    "mt-3 flex items-center gap-2 text-[1.0625rem] leading-snug",
                    step.done && "text-muted",
                  )}
                >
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
