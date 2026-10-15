import Link from "next/link";

/**
 * The Playbook opening: the headline beside one compact setup card whose rules arrive
 * part by part, because the page's point is that you define the process Vertsai
 * measures you against. Sized so the whole opening fits one laptop screen.
 *
 * CSS only and light on purpose: it plays once on load, moves only transform and
 * opacity, and nothing loops, blurs or follows the pointer. Reduced motion shows it
 * written. Illustrative setup.
 */
const RULES = [
  { part: "Conditions", rule: "Higher time frame trend is clear." },
  { part: "Entry", rule: "A 5 minute close outside the opening range." },
  { part: "Invalidation", rule: "Back inside the range for two closes." },
  { part: "Risk", rule: "Half a percent, stop beyond the range." },
  { part: "Exit", rule: "Half at 1R, trail the rest." },
];

export function PlaybookHero() {
  return (
    <section className="s-acx s-pbx">
      <div className="s-acx__spot s-pbx__spot" aria-hidden="true" />
      <div className="s-wrap relative z-[2] grid items-center gap-12 lg:grid-cols-12 lg:gap-16">
        <div className="lg:col-span-6">
          <h1 className="s-h1 s-hx__lead max-w-[16ch]">You define what good trading means.</h1>
          <p className="s-lead s-hx__lead mt-6">
            Describe your setups in your own words. Vertsai measures your execution against
            your process, not against its own opinion, and never because a trade won.
          </p>
          <div className="s-hx__cta mt-8 flex flex-wrap items-center gap-x-6 gap-y-3">
            <Link href="/signup" className="s-btn s-btn--primary">
              Write your playbook
            </Link>
            <Link href="#against" className="s-link text-[0.9375rem]">
              See a trade measured against it
            </Link>
          </div>
        </div>

        <div className="lg:col-span-5 lg:col-start-8">
          <article className="s-pbx__card" aria-label="An example setup">
            <header className="flex items-start justify-between gap-3">
              <span className="min-w-0">
                <span className="block font-medium">Opening range breakout</span>
                <span className="s-small block">Futures, 1m and 5m</span>
              </span>
              <span className="s-tx__side shrink-0">Your setup</span>
            </header>
            <dl className="mt-4">
              {RULES.map((r, i) => (
                <div key={r.part} className="s-pbx__rule" style={{ "--i": i } as React.CSSProperties}>
                  <dt>{r.part}</dt>
                  <dd>{r.rule}</dd>
                </div>
              ))}
            </dl>
          </article>
          <p className="s-faint mt-3 text-[0.8125rem]">Illustrative setup.</p>
        </div>
      </div>
    </section>
  );
}
