import { PlayOnce } from "@/components/site/PlayOnce";
import { AreaNav, AreaWillDo } from "@/components/site/AreaParts";
import { Closing } from "@/components/site/Parts";
import { TradesHero } from "@/components/site/trades/TradesHero";
import { Window } from "@/components/site/Window";
import { getArea } from "@/lib/product-content";

export const metadata = { title: "Trades" };

/* A broker's export, matched to Vertsai's fields. Illustrative. */
const COLUMNS = [
  { from: "Time", to: "Opened" },
  { from: "Sym", to: "Symbol" },
  { from: "B/S", to: "Side" },
  { from: "Qty", to: "Quantity" },
  { from: "Price", to: "Fill price" },
];

/* One trading day: its trades and the reflection written after. Illustrative. */
const DAY = [
  { symbol: "ES", side: "Long", time: "09:41", result: "+$310.00", up: true },
  { symbol: "NQ", side: "Short", time: "10:15", result: "−$120.00", up: false },
  { symbol: "ES", side: "Long", time: "13:02", result: "+$85.00", up: true },
];

/**
 * Trades, staged like the homepage rather than the shared area template, and kept light
 * on the browser (every motion plays once). One trade assembles in the opening; a CSV's
 * columns are matched to Vertsai's and saved as a format; one trading day shows its
 * trades beside the reflection; then what the area will do, from lib/product-content.ts.
 */
export default function Page() {
  const area = getArea("trades")!;

  return (
    <>
      <AreaNav area={area} />
      <TradesHero />

      {/* ───────────────────────────────────────── bring them in */}
      <section className="s-light scroll-mt-20" id="import">
        <div className="s-wrap s-section grid items-center gap-14 lg:grid-cols-12 lg:gap-16">
          <div className="lg:col-span-5">
            <h2 className="s-h2">Bring them in your way.</h2>
            <p className="s-body mt-6">{area.body[0]}</p>
            <p className="s-body mt-4">
              No file? Record a trade by hand instead.
            </p>
          </div>
          <div className="lg:col-span-7">
            <Window title="Import / broker-export.csv">
              <PlayOnce className="s-map p-5 sm:p-7">
                <div className="grid grid-cols-[minmax(0,1fr)_3.5rem_minmax(0,1fr)] items-center gap-y-3 sm:grid-cols-[minmax(0,1fr)_6rem_minmax(0,1fr)]">
                  <p className="s-small">In your file</p>
                  <span />
                  <p className="s-small">In Vertsai</p>
                  {COLUMNS.map((c, i) => (
                    <div key={c.from} className="contents">
                      <span className="s-map__col s-num" style={{ "--i": i } as React.CSSProperties}>
                        {c.from}
                      </span>
                      <span className="s-map__wire" style={{ "--i": i } as React.CSSProperties} aria-hidden="true" />
                      <span className="s-map__field" style={{ "--i": i } as React.CSSProperties}>
                        {c.to}
                      </span>
                    </div>
                  ))}
                </div>
                <p className="s-map__saved mt-6">
                  <svg className="s-map__tick" viewBox="0 0 16 16" aria-hidden="true">
                    <circle cx="8" cy="8" r="8" />
                    <path d="M4.5 8.5l2.2 2.2L11.5 6" />
                  </svg>
                  Saved as a format, so later imports from this broker are easier.
                </p>
              </PlayOnce>
            </Window>
          </div>
        </div>
      </section>

      {/* ───────────────────────────────────────── more than its fills */}
      <section className="s-rule">
        <div className="s-wrap s-section grid items-center gap-14 lg:grid-cols-12 lg:gap-16">
          <div className="lg:order-2 lg:col-span-5 lg:col-start-8">
            <h2 className="s-h2">
              A trade is more than its fills.
              <span className="s-muted block">So is a trading day.</span>
            </h2>
            <p className="s-body mt-6">{area.body[1]}</p>
          </div>
          <div className="lg:order-1 lg:col-span-7 lg:row-start-1">
            <Window title="Trades / Thu 2 Oct">
              <PlayOnce className="s-day-x p-5 sm:p-6">
                <ul className="grid gap-2">
                  {DAY.map((t, i) => (
                    <li key={t.time} className="s-day-x__trade" style={{ "--i": i } as React.CSSProperties}>
                      <span className="w-12 font-medium">{t.symbol}</span>
                      <span className="s-tx__side" data-side={t.side}>
                        {t.side}
                      </span>
                      <span className="s-small s-num">{t.time}</span>
                      <span
                        className="s-num ml-auto font-medium"
                        style={{ color: t.up ? "var(--s-emerald)" : "var(--s-loss)" }}
                      >
                        {t.result}
                      </span>
                    </li>
                  ))}
                </ul>
                <div className="s-day-x__note mt-4">
                  <p className="s-small">Reflection, after the close</p>
                  <p className="mt-1.5 text-[0.9375rem] leading-relaxed">
                    The NQ short was boredom, not a setup. The two ES longs were the plan. Next
                    time I sit out the middle of the day.
                  </p>
                </div>
              </PlayOnce>
            </Window>
          </div>
        </div>
      </section>

      <AreaWillDo area={area} />

      <Closing />
    </>
  );
}
