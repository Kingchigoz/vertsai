"use client";

/*
 * Calendar before it has anything to show (4i, King approved 2026-10-13; preview
 * `app/app/zz-cal-first`), in the same family as the other first runs: a short line and the real
 * actions beside a small replica of the Calendar that fills itself in once: each traded day lands
 * with its result, the weeks total up beside them, and the month's result counts up at the top.
 * Then it stays. Two cases:
 *   no-account: the calendar needs an account first (its timezone sets the day, its currency the results)
 *   no-trades:  an account exists, nothing traded on it yet (with the account switcher, so another
 *               account is one choice away)
 * Every figure is an example and is labelled as one. Reduced motion shows the finished month.
 */

import { Plus, Upload } from "lucide-react";

import { glass } from "@/components/app/trades/glass";
import { ButtonLink } from "@/components/ui/Button";
import { ART, FirstRunCursor, FirstRunSteps, PRESS_AFTER } from "@/components/app/FirstRunSteps";
import { FirstRunMotion, useFirstRunCount } from "@/components/app/FirstRunMotion";
import { cn } from "@/lib/cn";

/* October 2026 starts on a Thursday. Example results by day (no weekend trading, 15 Oct untraded). */
const RESULTS: Record<number, number> = {
  1: 420, 2: -185.5,
  5: 1240, 6: -310, 7: 95, 8: 5, 9: 260,
  12: 180, 13: -120, 14: 640, 16: 210,
  19: -75, 20: 330, 21: 150, 22: -260, 23: 515,
};
const FIRST_WEEKDAY = 4; // Thursday, with Sunday first
const DAYS_IN_MONTH = 31;
const WEEKS = Array.from({ length: 5 }, (_, w) => Array.from({ length: 7 }, (_, d) => w * 7 + d - FIRST_WEEKDAY + 1));
const TRADED = Object.keys(RESULTS).map(Number).sort((a, b) => a - b);
const STEP = 110; // ms between traded days landing
const START = 500;
const MONTH_TOTAL = TRADED.reduce((sum, d) => sum + RESULTS[d], 0);
/* Once the month has landed, the cursor opens one day (5 Oct, the best). */
const PICKED = 5;
const CURSOR_AT = START + TRADED.length * STEP + 100;

const money = (n: number) => `${n < 0 ? "−" : "+"}$${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const short = (n: number) => `${n < 0 ? "−" : "+"}$${Math.abs(n) >= 1000 ? `${(Math.abs(n) / 1000).toFixed(2)}k` : Math.abs(n).toFixed(Math.abs(n) % 1 ? 2 : 0)}`;

const MOTION = `
.cf-day { animation: cf-day 420ms var(--coach-ease-out, cubic-bezier(0.23,1,0.32,1)) both; animation-delay: var(--d); }
.cf-week { animation: cf-fade 360ms ease-out both; animation-delay: var(--d); }
.cf-pick { animation: cf-pick 260ms cubic-bezier(0.23,1,0.32,1) both; animation-delay: var(--d); }
@keyframes cf-pick { from { box-shadow: 0 0 0 1px var(--color-line); } to { box-shadow: 0 0 0 1.5px var(--color-accent); } }
.cf-in { animation: cf-rise 520ms cubic-bezier(0.23,1,0.32,1) both; animation-delay: var(--d, 0ms); }
@keyframes cf-day { from { opacity: 0; transform: translateY(4px) scale(0.96); } to { opacity: 1; transform: none; } }
@keyframes cf-fade { from { opacity: 0; } to { opacity: 1; } }
@keyframes cf-rise { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
@media (prefers-reduced-motion: reduce) {
  .cf-day, .cf-week, .cf-in { animation: none; }
  .cf-pick { animation-duration: 1ms; animation-delay: 0ms; }
}
`;

export type CalendarFirstRunVariant = "no-account" | "no-trades";

export function CalendarFirstRun({
  variant,
  accountName,
  addTradeHref = "/app/trades/new",
  switcher,
}: {
  variant: CalendarFirstRunVariant;
  accountName?: string;
  addTradeHref?: string;
  /** The account switcher, beside the label, when there is an account. */
  switcher?: React.ReactNode;
}) {
  return (
    <FirstRunMotion screen="calendar">
      <div>
        <section className="relative pt-6 pb-16">
          <style>{MOTION}</style>
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
            <p className="label text-muted">Calendar</p>
            {switcher}
          </div>
          <div className="mt-6 grid items-center gap-x-16 gap-y-12 xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] 2xl:gap-x-24 xl:min-[2200px]:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
            <div className="max-w-xl">
              {variant === "no-account" ? (
                <>
                  <h1 className="text-[clamp(2.5rem,5vw,4.25rem)] leading-[0.98] font-semibold tracking-[-0.045em]">
                    Your trading,
                    <span className="text-muted block text-balance">day by day.</span>
                  </h1>
                  <p className="text-muted mt-7 text-[1.0625rem] leading-relaxed">
                    The calendar shows each day you trade with its result, and what every week and month came to. It starts with an account: the account&apos;s timezone decides which day a trade belongs to, and its currency is what results are counted in.
                  </p>
                  <div className="mt-9 flex flex-wrap items-center gap-x-6 gap-y-3">
                    <ButtonLink href="/app/accounts/new" variant="primary" size="lg">
                      <Plus className="size-4" strokeWidth={2.5} aria-hidden="true" />
                      Add an account
                    </ButtonLink>
                  </div>
                </>
              ) : (
                <>
                  <h1 className="text-[clamp(2.5rem,5vw,4.25rem)] leading-[0.98] font-semibold tracking-[-0.045em]">
                    A quiet month.
                    <span className="text-muted block text-balance">Your first trade fills it in.</span>
                  </h1>
                  <p className="text-muted mt-7 text-[1.0625rem] leading-relaxed [overflow-wrap:anywhere]">
                    Nothing is traded on <span className="text-text">{accountName ?? "this account"}</span> yet. Each day you trade will show its result here, with the week&apos;s total beside it and the month&apos;s at the top.
                  </p>
                  <div className="mt-9 flex flex-wrap items-center gap-x-6 gap-y-3">
                    <ButtonLink href={addTradeHref} variant="primary" size="lg">
                      <Plus className="size-4" strokeWidth={2.5} aria-hidden="true" />
                      Add your first trade
                    </ButtonLink>
                    <ButtonLink href="/app/trades/import" variant="secondary" size="lg">
                      <Upload className="size-4" strokeWidth={2} aria-hidden="true" />
                      Import trades
                    </ButtonLink>
                  </div>
                </>
              )}
            </div>
            <MonthReplica />
          </div>
          <FirstRunSteps
            steps={[
              { title: "Each day gets its result", text: "Every trade lands on its trading day, on the account's own clock, with the day's result in its currency.", art: <StepDay /> },
              { title: "Weeks and the month add up", text: "Each week's total sits beside it and the month's at the top. Different currencies are never added together.", art: <StepWeek /> },
              { title: "Stats shows what made the month", text: "Win rate, best and worst days, weekdays and setups, side by side with any other month.", art: <StepStats /> },
            ]}
          />
        </section>
      </div>
    </FirstRunMotion>
  );
}

/* The Calendar, small: October fills in day by day, the weeks total up, the month counts up. */
function MonthReplica() {
  const doneAt = START + TRADED.length * STEP;
  const total = useFirstRunCount(MONTH_TOTAL, doneAt, 900);
  const landing = (day: number) => START + TRADED.indexOf(day) * STEP;
  return (
    <figure className="cf-in m-0 w-full min-w-0 xl:max-w-[46rem] xl:justify-self-end 2xl:max-w-[54rem] 2xl:min-[2200px]:max-w-[66rem]" style={{ "--d": "120ms" } as React.CSSProperties}>
      <div aria-hidden="true" className={cn(glass.tile, "relative overflow-hidden [container-type:inline-size]")}>
        <FirstRunCursor x="calc(19cqw + 0.25rem)" y="12.2rem" at={CURSOR_AT} className="max-sm:hidden" />
        <div className="border-line flex items-center gap-3 border-b px-5 py-3.5">
          <span className="text-small font-semibold">October 2026</span>
          <span className="text-faint text-[0.75rem]">Example</span>
          <span className="ml-auto text-right">
            <span className="text-faint block text-[0.6875rem]">This month</span>
            <span className="text-accent-ink block text-[1.0625rem] font-semibold tabular-nums">{money(total)}</span>
          </span>
        </div>
        <div className="px-3 pt-3 pb-4 sm:px-4">
          <div className="text-faint grid grid-cols-[repeat(7,minmax(0,1fr))_minmax(0,1.15fr)] gap-1.5 px-0.5 pb-1.5 text-[0.6875rem]">
            {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
              <span key={d} className="px-1">
                {d}
              </span>
            ))}
            <span className="px-1 text-right">Week</span>
          </div>
          <div className="grid gap-1.5">
            {WEEKS.map((week, w) => {
              const traded = week.filter((d) => RESULTS[d] !== undefined);
              const weekTotal = traded.reduce((s, d) => s + RESULTS[d], 0);
              const weekAt = traded.length ? Math.max(...traded.map(landing)) + 160 : 0;
              return (
                <div key={w} className="grid grid-cols-[repeat(7,minmax(0,1fr))_minmax(0,1.15fr)] gap-1.5">
                  {week.map((day, i) => {
                    const inMonth = day >= 1 && day <= DAYS_IN_MONTH;
                    const result = inMonth ? RESULTS[day] : undefined;
                    return (
                      <div
                        key={i}
                        className={cn(
                          "relative h-14 rounded-lg px-1.5 py-1 sm:h-16 sm:min-[2200px]:h-20",
                          inMonth ? "bg-bg/45 shadow-[0_0_0_1px_var(--color-line)]" : "",
                          day === PICKED && "cf-pick",
                        )}
                        style={day === PICKED ? ({ "--d": `${CURSOR_AT + PRESS_AFTER}ms` } as React.CSSProperties) : undefined}
                      >
                        {inMonth ? <span className="text-faint text-[0.6875rem] tabular-nums">{day}</span> : null}
                        {result !== undefined ? (
                          <span className="cf-day absolute inset-x-1 bottom-1.5 flex flex-col items-start gap-1 px-0.5" style={{ "--d": `${landing(day)}ms` } as React.CSSProperties}>
                            {/* On a phone the day is too narrow for a figure: its colour says win or loss, the week column gives the amount. */}
                            <span className={cn("h-[3px] w-full rounded-full sm:w-5", result >= 0 ? "bg-accent" : "bg-error")} />
                            <span className={cn("text-[0.75rem] font-semibold tabular-nums max-sm:hidden xl:text-[0.6875rem] 2xl:text-[0.75rem]", result >= 0 ? "text-accent-ink" : "text-error")}>{short(result)}</span>
                          </span>
                        ) : null}
                      </div>
                    );
                  })}
                  <div className="flex h-14 flex-col items-end justify-center px-1 sm:h-16 sm:min-[2200px]:h-20">
                    {traded.length ? (
                      <span className="cf-week text-right" style={{ "--d": `${weekAt}ms` } as React.CSSProperties}>
                        <span className={cn("block text-[0.75rem] font-semibold tabular-nums", weekTotal >= 0 ? "text-text" : "text-error")}>{short(weekTotal)}</span>
                        <span className="text-faint block text-[0.625rem]">{traded.length} days</span>
                      </span>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
      <figcaption className="text-faint mt-3 text-small">Example month. Your own trades fill in your calendar.</figcaption>
    </figure>
  );
}

/* The strip's pictures, from the same example October. */
function StepDay() {
  return (
    <div className={ART}>
      <p className="text-faint text-[0.6875rem]">Mon 5 Oct</p>
      <p className="text-accent-ink mt-1 text-[1.75rem] leading-none font-semibold tracking-[-0.03em] tabular-nums">{money(RESULTS[5]!)}</p>
      <ul className="mt-4 space-y-1.5 text-[0.75rem] tabular-nums">
        {[["NQ, Long", "+$860.00"], ["ES, Long", "+$495.00"], ["NQ, Short", "−$115.00"]].map(([l, r]) => (
          <li key={l} className="flex justify-between gap-4">
            <span className="text-muted">{l}</span>
            <span className={r!.startsWith("−") ? "text-error" : "text-text"}>{r}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function StepWeek() {
  const week = [5, 6, 7, 8, 9];
  const total = week.reduce((s, d) => s + RESULTS[d]!, 0);
  return (
    <div className={ART}>
      <div className="grid grid-cols-5 gap-1.5">
        {week.map((d) => (
          <div key={d} className="bg-bg/45 rounded-md px-1.5 py-1.5 shadow-[0_0_0_1px_var(--color-line)]">
            <span className="text-faint block text-[0.625rem] tabular-nums">{d}</span>
            <span className={cn("mt-1 block h-[3px] w-4 rounded-full", RESULTS[d]! >= 0 ? "bg-accent" : "bg-error")} />
          </div>
        ))}
      </div>
      <div className="border-line mt-3 flex items-baseline justify-between border-t pt-3 text-small tabular-nums">
        <span className="text-muted">Week, 5 days</span>
        <span className="font-semibold">{money(total)}</span>
      </div>
      <div className="mt-1.5 flex items-baseline justify-between text-small tabular-nums">
        <span className="text-muted">October</span>
        <span className="text-accent-ink font-semibold">{money(MONTH_TOTAL)}</span>
      </div>
    </div>
  );
}

function StepStats() {
  const rows = [
    { label: "October", value: MONTH_TOTAL, rate: "69%", width: 100 },
    { label: "September", value: -923.95, rate: "41%", width: Math.round((923.95 / MONTH_TOTAL) * 100) },
  ];
  return (
    <div className={ART}>
      {rows.map((r) => (
        <div key={r.label} className="mt-3 first:mt-0">
          <div className="flex items-baseline justify-between text-[0.75rem] tabular-nums">
            <span className="text-muted">{r.label}</span>
            <span className={r.value >= 0 ? "text-accent-ink font-semibold" : "text-error font-semibold"}>{money(r.value)}</span>
          </div>
          <span className="bg-text/[0.06] mt-1.5 block h-2 rounded-full">
            <span className={cn("block h-2 rounded-full", r.value >= 0 ? "bg-accent" : "bg-error/80")} style={{ width: `${r.width}%` }} />
          </span>
          <span className="text-faint mt-1 block text-[0.6875rem]">Won {r.rate} of days</span>
        </div>
      ))}
    </div>
  );
}
