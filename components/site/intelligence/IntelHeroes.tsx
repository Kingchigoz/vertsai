import Link from "next/link";

/**
 * The openings of the Insights and Development pages, in the same compact layout as the
 * Trading pages: the headline beside one small picture that plays once. CSS only and
 * light on purpose (transform and opacity, nothing loops). Reduced motion shows them
 * finished. Illustrative figures.
 */

function Opening({
  title,
  lead,
  cta,
  more,
  children,
  note,
}: {
  title: string;
  lead: string;
  cta: string;
  more: { href: string; label: string };
  children: React.ReactNode;
  note: string;
}) {
  return (
    <section className="s-acx s-pbx">
      <div className="s-acx__spot s-pbx__spot" aria-hidden="true" />
      <div className="s-wrap relative z-[2] grid items-center gap-12 lg:grid-cols-12 lg:gap-16">
        <div className="lg:col-span-6">
          <h1 className="s-h1 s-hx__lead max-w-[16ch]">{title}</h1>
          <p className="s-lead s-hx__lead mt-6">{lead}</p>
          <div className="s-hx__cta mt-8 flex flex-wrap items-center gap-x-6 gap-y-3">
            <Link href="/signup" className="s-btn s-btn--primary">
              {cta}
            </Link>
            <Link href={more.href} className="s-link text-[0.9375rem]">
              {more.label}
            </Link>
          </div>
        </div>
        <div className="lg:col-span-5 lg:col-start-8">
          {children}
          <p className="s-faint mt-3 text-[0.8125rem]">{note}</p>
        </div>
      </div>
    </section>
  );
}

/* Twelve breakouts, oldest first; true where the entry came before the 5 minute close. */
const EARLY = [false, true, true, false, true, true, false, true, false, true, false, true];
const TRADES = ["Thu 2 Oct, ES", "Tue 30 Sep, NQ", "Mon 29 Sep, ES"];

export function InsightsHero() {
  const early = EARLY.filter(Boolean).length;
  return (
    <Opening
      title="Patterns, with the trades attached."
      lead="Vertsai reads across your history for behaviour that repeats, like entering a few minutes early, hesitating on setups that qualified, or quietly executing better, and shows you the trades behind it."
      cta="Find your patterns"
      more={{ href: "#guess", label: "Why evidence comes first" }}
      note="Illustrative insight."
    >
      <article className="s-pbx__card" aria-label="An example insight">
        <p className="s-small">Opening range breakout, last 12 trades</p>
        <p className="mt-1.5 text-[1.0625rem] font-medium leading-snug">
          You entered early on {early} of your last {EARLY.length} breakouts.
        </p>
        <p className="s-small mt-1">Before the 5 minute close your playbook waits for.</p>
        <div className="s-ins__dots mt-4" aria-hidden="true">
          {EARLY.map((e, i) => (
            <i key={i} data-on={e} style={{ "--i": i } as React.CSSProperties} />
          ))}
        </div>
        <ul className="s-ins__trades mt-4">
          {TRADES.map((t) => (
            <li key={t}>{t}</li>
          ))}
          <li className="s-faint">and {early - TRADES.length} more</li>
        </ul>
        <div className="s-ins__ask mt-4">
          <span className="s-small">Does this ring true?</span>
          <span className="flex gap-2">
            <span className="s-cx__answer">Yes</span>
            <span className="s-cx__answer">Not really</span>
          </span>
        </div>
      </article>
    </Opening>
  );
}

/* Share of entries that waited for confirmation, week by week. */
const WEEKS = [41, 48, 55, 63, 70];

export function DevelopmentHero() {
  return (
    <Opening
      title="The part that actually changes you."
      lead="A recurring pattern becomes a focus area, like patience, decisiveness or consistency. You work on one at a time, chosen because the evidence supports it, and watch whether it moves."
      cta="Choose your focus"
      more={{ href: "#noise", label: "Why only one" }}
      note="Illustrative focus."
    >
      <article className="s-pbx__card" aria-label="An example focus area">
        <div className="flex items-start justify-between gap-3">
          <span>
            <span className="s-small block">Your focus</span>
            <span className="mt-0.5 block text-[1.25rem] font-medium">Patience</span>
          </span>
          <span className="s-tx__side shrink-0">Week 5 of 6</span>
        </div>
        <p className="s-small mt-3">Entries that waited for confirmation</p>
        <div className="s-dev__weeks mt-3" aria-hidden="true">
          {WEEKS.map((w, i) => (
            <span key={i} className="s-dev__week">
              <span className="s-dev__col">
                <i style={{ "--h": `${w}%`, "--i": i } as React.CSSProperties} />
              </span>
              <span className="s-num text-[0.75rem]">{w}%</span>
            </span>
          ))}
        </div>
        <p className="s-small mt-4">Tracked apart from P&amp;L. A losing week can still be a patient one.</p>
      </article>
    </Opening>
  );
}
