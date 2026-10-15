import Link from "next/link";

/**
 * The Accounts opening: the headline beside three accounts that arrive as one blended
 * pile and pull apart into their own rows, which is the page's whole point said without words. CSS only, and
 * light on purpose: it plays once on load, moves only transform and opacity, and nothing
 * loops, blurs or follows the pointer afterwards. Reduced motion shows them already
 * apart. Illustrative figures.
 */
const ACCOUNTS = [
  {
    name: "Personal",
    kind: "Personal",
    meta: "Your broker, USD",
    figure: "$10,000",
    figureLabel: "Starting balance",
    bar: 84,
    barLabel: "Plan followed",
  },
  {
    name: "MAX50",
    kind: "Evaluation",
    meta: "Prop firm, USD",
    figure: "$50,000",
    figureLabel: "Account size",
    bar: 62,
    barLabel: "Profit target",
  },
  {
    name: "Funded 50K",
    kind: "Funded",
    meta: "Linked from MAX50",
    figure: "$50,000",
    figureLabel: "Account size",
    bar: 28,
    barLabel: "Daily loss limit used",
  },
];

export function AccountsHero() {
  return (
    <section className="s-acx s-pbx">
      <div className="s-acx__spot s-pbx__spot" aria-hidden="true" />
      <div className="s-wrap relative z-[2] grid items-center gap-12 lg:grid-cols-12 lg:gap-16">
        <div className="lg:col-span-6">
          <h1 className="s-h1 s-hx__lead max-w-[16ch]">Different accounts are different money.</h1>
          <p className="s-lead s-hx__lead mt-6">
            Your own capital, a prop firm evaluation and a funded account are not the same
            thing. Vertsai keeps their records apart, so you read one kind of money at a time.
          </p>
          <div className="s-hx__cta mt-8 flex flex-wrap items-center gap-x-6 gap-y-3">
            <Link href="/signup" className="s-btn s-btn--primary">
              Add your accounts
            </Link>
            <Link href="#together" className="s-link text-[0.9375rem]">
              See why it matters
            </Link>
          </div>
        </div>

        <div className="lg:col-span-5 lg:col-start-8">
          <ul className="s-acx__stack">
            {ACCOUNTS.map((a, i) => (
              <li key={a.name} className="s-acx__mini" style={{ "--i": i } as React.CSSProperties}>
                <div className="flex items-center justify-between gap-3">
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{a.name}</span>
                    <span className="s-small block truncate">{a.meta}</span>
                  </span>
                  <span className="flex shrink-0 items-center gap-3">
                    <span className="s-num text-[1.0625rem] font-medium">{a.figure}</span>
                    <span className="s-acx__kind" data-kind={a.kind}>
                      {a.kind}
                    </span>
                  </span>
                </div>
                <div className="mt-3 flex items-center gap-3 text-[0.8125rem]">
                  <span className="s-acx__bar flex-1" aria-hidden="true">
                    <i style={{ width: `${a.bar}%` }} />
                  </span>
                  <span className="s-muted shrink-0">
                    {a.barLabel} <span className="s-num">{a.bar}%</span>
                  </span>
                </div>
              </li>
            ))}
          </ul>
          <p className="s-faint mt-3 text-[0.8125rem]">Illustrative accounts. Each keeps its own history.</p>
        </div>
      </div>
    </section>
  );
}
