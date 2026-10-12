import Link from "next/link";

import { cn } from "@/lib/cn";

/**
 * Questions a trader cannot answer with the tools they already own. Each one names the
 * part of Vertsai that answers it. A still list rather than a ticker: they are read, so
 * they hold still.
 */
const QUESTIONS = [
  {
    question: "How many of last month's trades broke a rule you wrote yourself?",
    answer: "Playbook",
    href: "/product/trading/playbook",
  },
  {
    question: "Is your hesitation getting better, or has it just moved somewhere else?",
    answer: "Development",
    href: "/product/growth/development",
  },
  {
    question: "Which setups do you actually follow, and which do you improvise?",
    answer: "Insights",
    href: "/product/intelligence/insights",
  },
  {
    question: "When you sized up, what were you feeling ten minutes earlier?",
    answer: "Trades",
    href: "/product/trading/trades",
  },
  {
    question: "Would you take your best trade again — or only its result?",
    answer: "Vertsai Coach",
    href: "/product/intelligence/coach",
  },
];

export function Questions() {
  return (
    <ul className="border-b border-[var(--s-line)]">
      {QUESTIONS.map((item) => (
        <li key={item.href}>
          <Link href={item.href} className="s-q">
            <span className="s-q__text">{item.question}</span>
            <span className="s-q__area">{item.answer}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** The product's loop: a real sequence, so it is numbered and drawn as one line. */
export const LOOP = [
  { step: "Trade", body: "Capture what you did, and what you were working from." },
  { step: "Reflect", body: "Record what the data cannot know — intent, doubt, pressure." },
  { step: "Discover", body: "Find the behaviour that repeats across enough history to matter." },
  { step: "Develop", body: "Turn one recurring pattern into a deliberate focus." },
  { step: "Measure", body: "Track whether the behaviour changed, separately from P&L." },
  { step: "Trade again", body: "Return to the market with something specific to practise." },
];

/**
 * The line draws itself as the section scrolls through view (native scroll-driven CSS,
 * so no listener and no hijacking). Browsers without it, and reduced motion, show it
 * drawn.
 */
export function LoopLine({ className }: { className?: string }) {
  return (
    <div className={cn("s-loop", className)}>
      <span className="s-loop__track" aria-hidden="true" />
      <span className="s-loop__fill" aria-hidden="true" />
      <ol className="relative grid gap-9 lg:grid-cols-6 lg:gap-6">
        {LOOP.map((item, i) => (
          <li key={item.step} className="relative pl-8 lg:pl-0">
            <span className="s-loop__node" aria-hidden="true" />
            <h3 className="flex items-baseline gap-2.5 text-[1.0625rem] font-medium tracking-[-0.015em] lg:mt-8">
              <span className="s-faint s-num text-[0.875rem]">{i + 1}</span>
              {item.step}
            </h3>
            <p className="s-small mt-2 max-w-[16rem]">{item.body}</p>
          </li>
        ))}
      </ol>
    </div>
  );
}
