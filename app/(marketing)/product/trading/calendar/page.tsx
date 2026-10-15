import { CalendarHero } from "@/components/site/calendar/CalendarHero";
import { BY_WEEKDAY, MONTH_TOTAL, PREVIOUS_MONTH, WEEKDAYS, money } from "@/components/site/calendar/month";
import { AreaNav, AreaWillDo } from "@/components/site/AreaParts";
import { Closing } from "@/components/site/Parts";
import { PlayOnce } from "@/components/site/PlayOnce";
import { Window } from "@/components/site/Window";
import { getArea } from "@/lib/product-content";

export const metadata = { title: "Calendar" };

/**
 * Calendar, staged like the homepage and kept light on the browser (every motion plays
 * once). A month fills in beside the headline; an empty day is shown against the usual
 * zero; Stats compares the month with the one before and reads it by weekday; then
 * what the area does, from lib/product-content.ts. All figures are summed from one
 * illustrative month (components/site/calendar/month.ts).
 */
export default function Page() {
  const area = getArea("calendar")!;
  const peak = Math.max(...BY_WEEKDAY.map(Math.abs));

  return (
    <>
      <AreaNav area={area} />
      <CalendarHero />

      {/* ───────────────────────────────────────── the empty day */}
      <section className="s-light scroll-mt-20" id="empty">
        <div className="s-wrap s-section grid items-center gap-14 lg:grid-cols-12 lg:gap-16">
          <div className="lg:col-span-5">
            <h2 className="s-h2">{area.statement}</h2>
            <p className="s-body mt-6">{area.body[0]}</p>
          </div>
          <div className="lg:col-span-6 lg:col-start-7">
            <div className="grid gap-4 sm:grid-cols-2">
              <figure className="s-empty">
                <figcaption className="s-small">A record that fills the gap</figcaption>
                <span className="s-cal__day s-empty__day" data-tone="zero">
                  <span className="s-cal__date">Wed 14</span>
                  <span className="s-cal__pnl s-num">$0.00</span>
                  <span className="s-cal__count">0 trades</span>
                </span>
                <p className="s-small mt-3">Reads as a flat day. It drags your averages toward zero.</p>
              </figure>
              <figure className="s-empty">
                <figcaption className="s-small">Vertsai</figcaption>
                <span className="s-cal__day s-empty__day" data-tone="none">
                  <span className="s-cal__date">Wed 14</span>
                </span>
                <p className="s-small mt-3">Empty, because you did not trade. Nothing to average.</p>
              </figure>
            </div>
          </div>
        </div>
      </section>

      {/* ───────────────────────────────────────── stats */}
      <section className="s-rule">
        <div className="s-wrap s-section grid items-center gap-14 lg:grid-cols-12 lg:gap-16">
          <div className="lg:order-2 lg:col-span-5 lg:col-start-8">
            <h2 className="s-h2">
              The month, read back.
              <span className="s-muted block">Against the one before.</span>
            </h2>
            <p className="s-body mt-6">{area.body[1]}</p>
          </div>
          <div className="lg:order-1 lg:col-span-7 lg:row-start-1">
            <Window title="Calendar / Stats, October">
              <PlayOnce className="s-stx p-5 sm:p-6">
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <p className="s-small">October</p>
                    <p className="s-num mt-1 text-[1.75rem] font-medium tracking-[-0.03em] text-[var(--s-emerald)]">
                      {money(MONTH_TOTAL)}
                    </p>
                  </div>
                  <div>
                    <p className="s-small">{PREVIOUS_MONTH.label}</p>
                    <p className="s-num mt-1 text-[1.75rem] font-medium tracking-[-0.03em] text-[var(--s-muted)]">
                      {money(PREVIOUS_MONTH.total)}
                    </p>
                  </div>
                </div>
                <p className="s-small mt-6">By weekday</p>
                <ul className="mt-3 grid gap-2.5">
                  {WEEKDAYS.map((w, i) => {
                    const v = BY_WEEKDAY[i];
                    return (
                      <li key={w} className="grid grid-cols-[2.5rem_minmax(0,1fr)_4.5rem] items-center gap-3 text-[0.875rem]">
                        <span className="s-muted">{w}</span>
                        <span className="s-stx__track">
                          <i
                            className="s-stx__bar"
                            data-tone={v < 0 ? "down" : "up"}
                            style={{ "--w": `${(Math.abs(v) / peak) * 100}%`, "--i": i } as React.CSSProperties}
                          />
                        </span>
                        <span className="s-num text-right" style={{ color: v < 0 ? "var(--s-loss)" : "var(--s-text)" }}>
                          {money(v)}
                        </span>
                      </li>
                    );
                  })}
                </ul>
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
