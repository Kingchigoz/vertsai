import { AREA_DEMOS } from "@/components/site/AreaDemo";
import { CoachFace } from "@/components/site/CoachFace";
import { Live } from "@/components/site/Live";
import { Window } from "@/components/site/Window";

/**
 * The picture beside each section opening, replacing the old generated artwork. Each is
 * the product saying the page's point in its own interface, with example content and the
 * window's "Illustrative" tag.
 */

/** Product: the three layers, stacked — what you did, what repeats, what you work on. */
export function LayersVisual() {
  const Trades = AREA_DEMOS.trades;
  const Insights = AREA_DEMOS.insights;
  const Development = AREA_DEMOS.development;
  return (
    <Live className="relative grid gap-4 lg:block lg:h-[34rem]">
      <div className="lg:absolute lg:top-0 lg:left-0 lg:w-[74%]">
        <Trades />
      </div>
      <div className="hidden lg:absolute lg:top-[30%] lg:right-0 lg:block lg:w-[62%]">
        <Insights />
      </div>
      <div className="hidden lg:absolute lg:bottom-0 lg:left-[8%] lg:block lg:w-[58%]">
        <Development />
      </div>
    </Live>
  );
}

/** Principles: an honest answer to a good-looking day. */
export function TruthVisual() {
  const at = (i: number) => ({ "--i": i }) as React.CSSProperties;
  return (
    <Live>
      <Window title="Vertsai Coach / Nora">
        <div className="s-chat min-h-[17rem] content-center text-[0.875rem]">
          {/* Who is answering, as in the site's other Coach demos (AreaDemo): Nora's face and name. */}
          <div className="flex items-center gap-3">
            <CoachFace id="female" size={34} />
            <div className="leading-tight">
              <p className="font-medium">Nora</p>
              <p className="s-faint text-[0.75rem]">Direct style</p>
            </div>
          </div>
          <span className="s-bubble s-bubble--me s-pop" style={at(0)}>
            Up $400 today. Good day, right?
          </span>
          <span className="s-bubble s-bubble--coach s-pop" style={at(1)}>
            You made money. Two of today&apos;s three trades moved the stop after entry,
            which your playbook rules out. The result and the execution tell different
            stories. Want to look at those two?
          </span>
        </div>
      </Window>
    </Live>
  );
}

/** About: one trade, read twice — what happened, and what it says about who took it. */
export function MirrorVisual() {
  const recorded = [
    ["Entry", "50.00"],
    ["Exit", "49.28"],
    ["Result", "+CA$71.81"],
  ];
  const trader = [
    "Waited for the retest before entering",
    "Respected the invalidation you wrote",
    "Sized within the plan",
  ];
  return (
    <Window title="SYNC short / Mon 5 Oct">
      <div className="grid sm:grid-cols-2">
        <div className="border-b border-[var(--s-line)] p-5 sm:border-r sm:border-b-0">
          <p className="s-faint text-[0.75rem]">The trade</p>
          <dl className="mt-4 grid gap-3">
            {recorded.map(([k, val]) => (
              <div key={k} className="flex items-baseline justify-between gap-4 text-[0.875rem]">
                <dt className="s-muted">{k}</dt>
                <dd className={`s-num font-medium ${k === "Result" ? "s-up" : ""}`}>{val}</dd>
              </div>
            ))}
          </dl>
        </div>
        <div className="p-5">
          <p className="text-[0.75rem] text-[var(--s-emerald)]">The trader</p>
          <ul className="mt-4 grid gap-3 text-[0.875rem]">
            {trader.map((line) => (
              <li key={line} className="flex gap-2.5">
                <span className="mt-[0.5em] size-1.5 shrink-0 rounded-full bg-[var(--s-emerald)]" aria-hidden="true" />
                {line}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </Window>
  );
}
