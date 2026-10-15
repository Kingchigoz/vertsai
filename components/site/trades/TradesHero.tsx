import Link from "next/link";

/**
 * The Trades opening: the headline beside one compact trade assembling itself. The bare
 * fill lands first, then the evidence attaches to it piece by piece (the chart, the setup you meant to take, your
 * note from the moment, whether you followed your plan), because that is the page's
 * point: a trade is the record of what you did, not only what it paid.
 *
 * CSS only, and light on purpose: it plays once on load, moves only transform and
 * opacity, and nothing loops, blurs or follows the pointer. Reduced motion shows it
 * assembled. Illustrative trade.
 */
const PIECES = [
  { label: "Setup", value: "Opening range breakout" },
  { label: "Your note", value: "Waited for the close above the range." },
  { label: "Plan", value: "Followed", good: true },
];

export function TradesHero() {
  return (
    <section className="s-acx s-pbx">
      <div className="s-acx__spot s-pbx__spot" aria-hidden="true" />
      <div className="s-wrap relative z-[2] grid items-center gap-12 lg:grid-cols-12 lg:gap-16">
        <div className="lg:col-span-6">
          <h1 className="s-h1 s-hx__lead max-w-[16ch]">Your trades are the evidence.</h1>
          <p className="s-lead s-hx__lead mt-6">
            Record or import every trade with its screenshots, setup, notes and execution, so
            everything Vertsai notices later can point at something real you did.
          </p>
          <div className="s-hx__cta mt-8 flex flex-wrap items-center gap-x-6 gap-y-3">
            <Link href="/signup" className="s-btn s-btn--primary">
              Start your journal
            </Link>
            <Link href="#import" className="s-link text-[0.9375rem]">
              See how trades come in
            </Link>
          </div>
        </div>

        <div className="lg:col-span-5 lg:col-start-8">
          <article className="s-pbx__card s-tx__mini" aria-label="An example trade">
            {/* The fill: what a statement would show. */}
            <header className="s-tx__fill">
              <span className="flex items-center gap-2.5">
                <span className="font-medium">ES</span>
                <span className="s-tx__side">Long</span>
                <span className="s-small">Thu 2 Oct, 09:41</span>
              </span>
              <span className="s-num font-medium text-[var(--s-emerald)]">+$310.00</span>
            </header>

            {/* The evidence: what only a journal keeps. */}
            <div className="s-tx__evidence">
              <div className="s-tx__shot" style={{ "--i": 0 } as React.CSSProperties} aria-hidden="true">
                <svg viewBox="0 0 240 120" preserveAspectRatio="none">
                  <rect x="0" y="44" width="240" height="26" className="s-tx__range" />
                  <path
                    d="M0 78 L20 70 L36 74 L52 60 L70 66 L88 52 L104 58 L122 50 L140 56 L156 40 L176 34 L196 22 L216 26 L240 14"
                    className="s-tx__price"
                  />
                  <circle cx="156" cy="40" r="4" className="s-tx__entry" />
                </svg>
              </div>
              <dl className="s-tx__facts">
                {PIECES.map((p, i) => (
                  <div key={p.label} className="s-tx__fact" style={{ "--i": i + 1 } as React.CSSProperties}>
                    <dt className="s-small">{p.label}</dt>
                    <dd className={p.good ? "text-[var(--s-emerald-light)]" : undefined}>{p.value}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </article>
          <p className="s-faint mt-3 text-[0.8125rem]">Illustrative trade.</p>
        </div>
      </div>
    </section>
  );
}
