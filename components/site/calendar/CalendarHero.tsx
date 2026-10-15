import Link from "next/link";

import { WEEKDAYS, WEEKS, money, weekTotal } from "@/components/site/calendar/month";

/**
 * The Calendar opening: the headline beside a small month that fills in day by day.
 * Each day shows its result and trade count, each week its total, and a day without
 * trades stays empty rather than showing a zero.
 *
 * CSS only and light on purpose: plays once on load (each day fades in 30ms after the
 * last), opacity only, nothing loops. Reduced motion shows the month filled.
 * Illustrative month.
 */
export function CalendarHero() {
  return (
    <section className="s-acx s-pbx">
      <div className="s-acx__spot s-pbx__spot" aria-hidden="true" />
      <div className="s-wrap relative z-[2] grid items-center gap-12 lg:grid-cols-12 lg:gap-16">
        <div className="lg:col-span-5">
          <h1 className="s-h1 s-hx__lead max-w-[16ch]">Every trading day, in one month&apos;s view.</h1>
          <p className="s-lead s-hx__lead mt-6">
            Each day carries its result and how many trades it held, each week its own total,
            and a day you did not trade stays empty instead of showing a zero.
          </p>
          <div className="s-hx__cta mt-8 flex flex-wrap items-center gap-x-6 gap-y-3">
            <Link href="/signup" className="s-btn s-btn--primary">
              See your month
            </Link>
            <Link href="#empty" className="s-link text-[0.9375rem]">
              Why empty days stay empty
            </Link>
          </div>
        </div>

        <div className="lg:col-span-7">
          <div className="s-pbx__card s-cal" aria-label="An example trading month">
            <div className="flex items-baseline justify-between gap-3">
              <span className="font-medium">October 2026</span>
              <span className="s-small">Personal account</span>
            </div>
            <div className="s-cal__grid mt-4" role="table">
              <div className="contents" role="row">
                {WEEKDAYS.map((w) => (
                  <span key={w} className="s-cal__head" role="columnheader">
                    {w}
                  </span>
                ))}
                <span className="s-cal__head text-right" role="columnheader">
                  Week
                </span>
              </div>
              {WEEKS.map((week, wi) => (
                <div key={wi} className="contents" role="row">
                  {week.map((day, di) => {
                    if (!day) return <span key={di} className="s-cal__day s-cal__day--out" role="cell" />;
                    const i = wi * 5 + di;
                    const tone = day.pnl === null ? "none" : day.pnl >= 0 ? "up" : "down";
                    return (
                      <span key={di} className="s-cal__day" data-tone={tone} role="cell" style={{ "--i": i } as React.CSSProperties}>
                        <span className="s-cal__date">{day.date}</span>
                        {day.pnl === null ? null : (
                          <>
                            <span className="s-cal__pnl s-num">{money(day.pnl)}</span>
                            <span className="s-cal__count">
                              {day.trades} {day.trades === 1 ? "trade" : "trades"}
                            </span>
                          </>
                        )}
                      </span>
                    );
                  })}
                  <span className="s-cal__week s-num" role="cell" style={{ "--i": wi * 5 + 4 } as React.CSSProperties}>
                    {money(weekTotal(week))}
                  </span>
                </div>
              ))}
            </div>
          </div>
          <p className="s-faint mt-3 text-[0.8125rem]">Illustrative month.</p>
        </div>
      </div>
    </section>
  );
}
