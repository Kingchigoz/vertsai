import Link from "next/link";

/**
 * Six questions a trader cannot answer with the tools they already own, moving.
 *
 * This replaces the block of proof every competitor puts here — trades journaled,
 * traders signed up, brokers connected. Vertsai has none of those numbers and will not
 * invent them, so the page creates need instead of claiming scale.
 *
 * One band, not two. Two rows travelling in opposite directions read as a device; a
 * single slow line reads as a ticker, which is the register this audience already
 * trusts. It also sits directly under a hero that is itself in motion, and two moving
 * things competing is the difference between alive and busy.
 *
 * The heading is locked to the page grid while the band runs full-bleed past it — the
 * frame says this is a considered element rather than decoration, and the bleed is
 * what makes it feel continuous rather than boxed.
 *
 * Pace is set by reading speed, not by taste: one pass is roughly 6000px wide, so 110s
 * is about 55px per second — slow enough to read a whole question without tracking it.
 */
interface Question {
  question: string;
  answer: string;
  href: string;
}

const QUESTIONS: Question[] = [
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
    question: "What did you learn in March that you had forgotten by June?",
    answer: "Trading Memory",
    href: "/product/growth/trading-memory",
  },
  {
    question: "Would you take your best trade again — or only its result?",
    answer: "Vertsai Coach",
    href: "/product/intelligence/coach",
  },
];

/**
 * One pass of the band. The duplicate pass is what makes the loop seamless, and it is
 * hidden from assistive technology and taken out of the tab order so each question is
 * announced and reachable exactly once.
 */
function Pass({ ghost }: { ghost?: boolean }) {
  return (
    <div className="flex shrink-0 items-center" aria-hidden={ghost} inert={ghost}>
      {QUESTIONS.map((item) => (
        <Link
          key={item.href}
          href={item.href}
          tabIndex={ghost ? -1 : undefined}
          className="group/q flex shrink-0 items-center gap-5 px-7 py-7 lg:gap-7 lg:px-10"
        >
          <span className="text-muted group-hover/q:text-text text-[clamp(1.0625rem,1.7vw,1.5rem)] leading-tight tracking-[-0.015em] whitespace-nowrap transition-colors duration-200">
            {item.question}
          </span>
          <span className="border-line text-faint group-hover/q:border-accent/50 group-hover/q:text-accent label shrink-0 rounded-full border px-3 py-1.5 transition-colors duration-200">
            {item.answer}
          </span>
        </Link>
      ))}
    </div>
  );
}

export function QuestionMarquee() {
  return (
    <section
      aria-labelledby="questions-heading"
      className="border-line bg-hero-ground border-y"
    >
      <div className="mx-auto w-full max-w-[1600px] px-6 lg:px-14">
        <div className="border-line flex flex-wrap items-baseline justify-between gap-x-10 gap-y-1 border-b py-5">
          {/* The `label` utility directly rather than SectionLabel, which takes no id. */}
          <h2 id="questions-heading" className="label text-muted">
            Questions your journal cannot answer
          </h2>
          <p className="text-faint text-small">
            Each one links to the part of Vertsai that answers it.
          </p>
        </div>
      </div>

      <div className="relative overflow-hidden">
        {/* Both edges dissolve into the ground so nothing appears to be cut off. */}
        <div
          aria-hidden="true"
          className="from-hero-ground pointer-events-none absolute inset-y-0 left-0 z-10 w-16 bg-linear-to-r to-transparent lg:w-40"
        />
        <div
          aria-hidden="true"
          className="from-hero-ground pointer-events-none absolute inset-y-0 right-0 z-10 w-16 bg-linear-to-l to-transparent lg:w-40"
        />

        {/*
         * Stops for a pointer and for the keyboard — a link that is still moving when
         * it takes focus is a link nobody can use.
         */}
        <div className="animate-marquee flex w-max hover:[animation-play-state:paused] focus-within:[animation-play-state:paused]">
          <Pass />
          <Pass ghost />
        </div>
      </div>
    </section>
  );
}
