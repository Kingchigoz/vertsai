"use client";

/*
 * The Calendar month with its day panel (approved redesign, King 2026-10-14; preview
 * `app/app/zz-cal-filled`).
 *
 * - The day panel starts hidden on every visit: the month at full width and "Show day details".
 *   Picking a day (or the button) opens it beside the month from xl, under it below xl. Arriving
 *   from an Insight's day opens that day straight away.
 * - A week's total counts this month's days only, so the weeks add up to the month. Borrowed days
 *   from the neighbouring months are context: no figure, not clickable, skipped by the keys.
 * - Day figures are never rounded: they shrink to their cell (container units).
 * - Arrow keys move a day or a week within the month; Escape hides the panel.
 * - The trader's own review answer is read for the day opened only (readDayReviewsAction).
 *
 * Motion: the day body swaps in 160ms (opacity and a 4px rise); hover is gated to real pointers;
 * reduced motion: no movement.
 */

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRight, Check, PanelRightClose, PanelRightOpen } from "lucide-react";

import { glass } from "@/components/app/trades/glass";
import { cn } from "@/lib/cn";
import { formatPnl } from "@/lib/trading/money";

export interface CalendarDayView {
  netMinor: number | null;
  trades: number;
  winning: number;
}

export interface CalendarTradeView {
  id: string;
  time: string;
  symbol: string;
  /** "Long, 1 contract": direction word and size. */
  side: string;
  setup: string | null;
  netMinor: number | null;
  href: string;
}

export const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const COMPACT_FROM = 7;
const PHONE_SHOWN = 12;

const parse = (key: string) => {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, d!));
};
const longDate = (key: string) => {
  const dt = parse(key);
  return `${DAY_NAMES[dt.getUTCDay()]} ${dt.getUTCDate()} ${MONTHS[dt.getUTCMonth()]}`;
};
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/* Shared with the loading frame (CalendarEntryLoading), so it lands exactly where the month will. */
export const ROW_COLS = "grid grid-cols-7 lg:grid-cols-[repeat(7,minmax(0,1fr))_minmax(0,1.3fr)]";
export const DAY_BOX = "min-h-[3.25rem] p-1.5 sm:min-h-[6rem] sm:p-2.5 2xl:min-h-[6.75rem]";
export const WEEK_HEAD = "border-line-strong border-l max-lg:hidden";
export const WEEK_CELL = "lg:border-l lg:px-3 max-lg:border-line max-lg:col-span-7 max-lg:flex-row max-lg:flex-wrap max-lg:justify-start max-lg:items-baseline max-lg:gap-x-3 max-lg:border-t max-lg:px-2 max-lg:py-1.5";

const MOTION = `
.cf-swap { animation: cf-swap 160ms cubic-bezier(0.23,1,0.32,1) both; }
@keyframes cf-swap { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: none; } }
.cf-day { transition: background-color 150ms ease; }
.cf-amount { font-size: min(1.0625rem, 15cqw); }
.cf-week-amount { font-size: min(0.875rem, 13.5cqw); }
@media (min-width: 1700px) {
  .cf-cell { min-height: max(6.75rem, calc((100dvh - 26.5rem) / var(--rows, 5))); }
  .cf-amount { font-size: min(1.375rem, 15cqw); }
  .cf-week-amount { font-size: min(1.125rem, 13.5cqw); }
}
@media (hover: hover) and (pointer: fine) { .cf-day:hover { background-color: color-mix(in oklab, var(--color-text) 5%, transparent); } }
@media (prefers-reduced-motion: reduce) { .cf-swap { animation: none; } .cf-day { transition: none; } }
`;

export function CalendarMonth({
  month,
  today,
  weeks,
  days,
  trades,
  currency,
  available,
  monthNetMinor,
  latestTraded,
  focusDay,
  tradesBase,
  readReviews,
  toolbar,
  focusNote,
}: {
  month: string;
  today: string;
  /** The grid, Sunday first, as trading days. */
  weeks: string[][];
  days: Record<string, CalendarDayView>;
  trades: Record<string, CalendarTradeView[]>;
  currency: string;
  /** False when the month could not be read completely: no figures are shown. */
  available: boolean;
  monthNetMinor: number | null;
  /** What "Show day details" opens when no day has been picked. */
  latestTraded: string | null;
  /** A day an Insight asked to open, already open on arrival. */
  focusDay: string | null;
  /** Trades for this account; the day panel adds that day's from and to. */
  tradesBase: string;
  readReviews: (day: string) => Promise<Record<string, "yes" | "partly" | "no" | null>>;
  /** Previous, the month and next (CalendarToolbar). */
  toolbar: React.ReactNode;
  /** The "Opened from your Insight" line, when arriving from one. */
  focusNote?: React.ReactNode;
}) {
  const inMonth = (key: string) => key.startsWith(month);
  const [selected, setSelected] = useState(focusDay ?? latestTraded ?? (inMonth(today) ? today : `${month}-01`));
  const [panelOpen, setPanelOpen] = useState(Boolean(focusDay));
  useEffect(() => {
    if (!panelOpen) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPanelOpen(false);
    };
    window.addEventListener("keydown", onEsc);
    return () => window.removeEventListener("keydown", onEsc);
  }, [panelOpen]);
  const select = (key: string) => {
    setSelected(key);
    setPanelOpen(true);
  };
  const cells = weeks.flat();
  const onKey = (e: React.KeyboardEvent, key: string) => {
    const step = ({ ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 } as Record<string, number>)[e.key];
    if (!step) return;
    const next = cells[cells.indexOf(key) + step];
    if (!next || !inMonth(next)) return;
    e.preventDefault();
    select(next);
    document.getElementById(`cf-${next}`)?.focus();
  };
  const money = (minor: number) => formatPnl({ minor, currency });

  return (
    <section className="relative">
      <style>{MOTION}</style>
      {focusNote}

      {/* The month, and its result: one slim bar; the month's other figures are on Stats. */}
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
        {toolbar}
        <div className="flex items-end gap-5">
          {panelOpen ? null : (
            <button type="button" onClick={() => setPanelOpen(true)} className="border-line-strong text-muted hover:text-text hover:bg-text/5 inline-flex h-9 items-center gap-2 rounded-full border px-3.5 text-small transition-colors duration-150">
              <PanelRightOpen className="size-4" strokeWidth={1.75} aria-hidden="true" />
              Show day details
            </button>
          )}
          <div className="sm:text-right">
            <p className="text-faint text-[0.75rem] leading-none">Month P&amp;L</p>
            <p className={cn("mt-1.5 text-[1.75rem] leading-none font-semibold tracking-[-0.03em] tabular-nums", !available || monthNetMinor === null ? "text-faint" : monthNetMinor > 0 ? "text-accent-ink" : monthNetMinor < 0 ? "text-error" : "text-muted")}>
              {!available || monthNetMinor === null ? "Unavailable" : money(monthNetMinor)}
            </p>
          </div>
        </div>
      </div>

      {/* From xl the day sits beside the month and never covers it; below xl it sits under the month. */}
      <div className={cn("mt-4 grid gap-4 xl:gap-5", panelOpen && "xl:grid-cols-[minmax(0,1fr)_23rem] 2xl:grid-cols-[minmax(0,1fr)_26rem]")}>
        <div className={cn(glass.tile, "overflow-hidden")} style={{ "--rows": weeks.length } as React.CSSProperties}>
          <div className={cn("border-line text-muted border-b", ROW_COLS)}>
            {[...WEEKDAYS, "Week"].map((w) => (
              <span key={w} className={cn("py-2.5 text-center text-[0.75rem] font-medium sm:text-[0.8125rem]", w === "Week" && WEEK_HEAD)}>
                {w}
              </span>
            ))}
          </div>
          {weeks.map((week, w) => {
            /* This month's days only, so the weeks add up to the month. */
            const traded = week.filter((k) => inMonth(k) && days[k]);
            const total = traded.reduce((s, k) => s + (days[k]!.netMinor ?? 0), 0);
            const totalKnown = traded.every((k) => days[k]!.netMinor !== null);
            const count = traded.reduce((s, k) => s + days[k]!.trades, 0);
            const upcoming = (week.find(inMonth) ?? week[0]!) > today;
            return (
              <div key={week[0]} className={cn(ROW_COLS, w < weeks.length - 1 && "border-line border-b")}>
                {week.map((key, c) => {
                  const own = inMonth(key);
                  if (!own) {
                    return (
                      <div key={key} aria-hidden="true" className={cn("cf-cell", DAY_BOX, c < 6 && "border-line border-r")}>
                        <span className="text-faint/60 text-[0.8125rem] leading-none tabular-nums">{parse(key).getUTCDate()}</span>
                      </div>
                    );
                  }
                  const day = available ? days[key] : undefined;
                  const n = day?.netMinor ?? null;
                  const isToday = key === today;
                  const isSelected = panelOpen && key === selected;
                  return (
                    <button
                      key={key}
                      id={`cf-${key}`}
                      type="button"
                      onClick={() => select(key)}
                      onKeyDown={(e) => onKey(e, key)}
                      aria-pressed={isSelected}
                      aria-label={`${longDate(key)}${day ? `, ${n === null ? "result unavailable" : money(n)}, ${plural(day.trades, "trade")}` : ", no trades"}`}
                      className={cn(
                        "cf-day cf-cell @container relative flex min-h-[3.25rem] min-w-0 flex-col items-start gap-1 p-1.5 text-left outline-none sm:min-h-[6rem] sm:p-2.5 2xl:min-h-[6.75rem]",
                        c < 6 && "border-line border-r",
                        "focus-visible:ring-accent focus-visible:ring-2 focus-visible:ring-inset",
                      )}
                      style={day && n !== null && n !== 0 ? { background: n > 0 ? "var(--calendar-profit-wash)" : "var(--calendar-loss-wash)" } : undefined}
                    >
                      {/* The open day: an inner ring, so the grid never shifts. */}
                      {isSelected ? <span aria-hidden="true" className="ring-text/70 pointer-events-none absolute inset-0 ring-[1.5px] ring-inset" /> : null}
                      <span className={cn("text-[0.8125rem] leading-none tabular-nums", isToday ? "text-accent-ink font-semibold" : key > today ? "text-muted" : "text-text")}>
                        {parse(key).getUTCDate()}
                        {isToday ? <span className="text-accent-ink ml-1.5 text-[0.6875rem] font-medium max-sm:hidden">Today</span> : null}
                      </span>
                      {day ? (
                        <span className="mt-auto w-full min-w-0 max-sm:hidden">
                          {/* Never rounded: the figure shrinks to its own cell. */}
                          <span className={cn("cf-amount block font-semibold whitespace-nowrap tabular-nums", n === null ? "text-faint" : n > 0 ? "text-accent-ink" : n < 0 ? "text-error" : "text-muted")}>
                            {n === null ? "Unavailable" : money(n)}
                          </span>
                          <span className="text-faint block text-[0.6875rem]">{plural(day.trades, "trade")}</span>
                        </span>
                      ) : null}
                    </button>
                  );
                })}
                {/* The week's result: its own column from lg; below lg a band across the foot of its row. */}
                <div className={cn("border-line-strong @container flex min-w-0 flex-col justify-center gap-0.5", WEEK_CELL, upcoming && "max-lg:hidden", traded.length > 0 && "bg-text/[0.03]")}>
                  <span className="text-faint text-[0.6875rem]">Week {w + 1}</span>
                  {!available ? null : traded.length ? (
                    <span className={cn("cf-week-amount font-semibold whitespace-nowrap tabular-nums", !totalKnown ? "text-faint" : total > 0 ? "text-accent-ink" : total < 0 ? "text-error" : "text-muted")}>
                      {totalKnown ? money(total) : "Unavailable"}
                    </span>
                  ) : upcoming ? null : (
                    <span className="text-faint truncate text-[0.75rem] sm:text-[0.8125rem]">No trades</span>
                  )}
                  {available && traded.length ? (
                    <span className="text-faint text-[0.6875rem] leading-snug">
                      {plural(count, "trade")}, {plural(traded.length, "day")}
                    </span>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>

        {panelOpen ? (
          <aside className={cn(glass.tile, "flex flex-col p-5 sm:p-6 xl:overflow-y-auto xl:[contain:size]")} aria-live="polite" aria-label="Day details">
            <DayBody
              key={selected}
              day={selected}
              today={today}
              summary={available ? days[selected] : undefined}
              trades={available ? (trades[selected] ?? []) : []}
              money={money}
              tradesHref={`${tradesBase}&from=${selected}&to=${selected}`}
              readReviews={readReviews}
              onHide={() => setPanelOpen(false)}
            />
          </aside>
        ) : null}
      </div>
    </section>
  );
}

function relative(key: string, today: string) {
  const days = Math.round((parse(key).getTime() - parse(today).getTime()) / 86_400_000);
  if (days === 0) return "Today";
  if (days === -1) return "Yesterday";
  if (days === 1) return "Tomorrow";
  return days < 0 ? `${-days} days ago` : `In ${days} days`;
}

function DayBody({
  day,
  today,
  summary,
  trades: all,
  money,
  tradesHref,
  readReviews,
  onHide,
}: {
  day: string;
  today: string;
  summary: CalendarDayView | undefined;
  trades: CalendarTradeView[];
  money: (minor: number) => string;
  tradesHref: string;
  readReviews: (day: string) => Promise<Record<string, "yes" | "partly" | "no" | null>>;
  onHide: () => void;
}) {
  const [reviews, setReviews] = useState<Record<string, "yes" | "partly" | "no" | null> | null>(null);
  useEffect(() => {
    if (!all.length) return;
    let live = true;
    readReviews(day).then(
      (found) => live && setReviews(found),
      () => live && setReviews(null),
    );
    return () => {
      live = false;
    };
  }, [all, day, readReviews]);
  const known = reviews !== null;
  const unreviewed = (t: CalendarTradeView) => known && !reviews![t.id];
  const toReview = known ? all.filter(unreviewed).length : 0;
  const compact = all.length >= COMPACT_FROM;
  const [onlyReview, setOnlyReview] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const shown = onlyReview ? all.filter(unreviewed) : all;
  const results = all.map((t) => t.netMinor).filter((n): n is number => n !== null);
  const wins = results.filter((n) => n > 0);
  const losses = results.filter((n) => n < 0);
  const n = summary?.netMinor ?? null;
  const tone = (v: number | null) => (v === null ? "text-faint" : v > 0 ? "text-accent-ink" : v < 0 ? "text-error" : "text-muted");

  return (
    <>
      {/* A short list lets the panel scroll as a whole; a long one scrolls inside its own list. */}
      <div className={cn("cf-swap flex flex-1 flex-col", compact && "min-h-0")}>
        <div className="flex items-start justify-between gap-3">
          <p className="text-faint text-[0.75rem]">{relative(day, today)}</p>
          <button type="button" onClick={onHide} aria-label="Hide day details" title="Hide day details" className="text-faint hover:text-text hover:bg-text/5 -mt-1.5 -mr-1.5 inline-flex size-8 items-center justify-center rounded-full transition-colors duration-150">
            <PanelRightClose className="size-4" strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>
        <p className="text-text mt-0.5 text-[1.125rem] font-semibold tracking-[-0.01em]">{longDate(day)}</p>

        {all.length ? (
          <>
            <div className="mt-4 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <p className={cn("text-[1.75rem] leading-none font-semibold tracking-[-0.02em] tabular-nums", tone(n))}>{n === null ? "Unavailable" : money(n)}</p>
              <p className="text-muted text-small tabular-nums">
                {plural(all.length, "trade")}, won {summary?.winning ?? wins.length}
              </p>
            </div>
            {known && !toReview && !compact ? (
              <p className="text-accent-ink mt-2 inline-flex items-center gap-1.5 text-[0.8125rem] font-medium">
                <Check className="size-3.5" strokeWidth={2.5} aria-hidden="true" />
                All reviewed
              </p>
            ) : null}

            {compact ? (
              <>
                <dl className="mt-3 grid grid-cols-2 gap-3 text-[0.8125rem] tabular-nums">
                  <div className="min-w-0">
                    <dt className="text-faint text-[0.75rem]">Biggest win</dt>
                    <dd className="text-accent-ink truncate font-semibold">{wins.length ? money(Math.max(...wins)) : "None"}</dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-faint text-[0.75rem]">Biggest loss</dt>
                    <dd className="text-error truncate font-semibold">{losses.length ? money(Math.min(...losses)) : "None"}</dd>
                  </div>
                </dl>
                <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Show">
                  {(toReview ? ([[false, `All ${all.length}`], [true, `To review ${toReview}`]] as const) : ([[false, `All ${all.length}`]] as const)).map(([value, label]) => (
                    <button
                      key={label}
                      type="button"
                      aria-pressed={onlyReview === value}
                      onClick={() => setOnlyReview(value)}
                      className={cn("h-8 rounded-full px-3.5 text-[0.8125rem] tabular-nums transition-colors duration-150", onlyReview === value ? "bg-text text-bg font-medium" : "border-line-strong text-muted hover:text-text border")}
                    >
                      {value ? <span className="bg-caution mr-1.5 inline-block size-1.5 -translate-y-px rounded-full" aria-hidden="true" /> : null}
                      {label}
                    </button>
                  ))}
                  {known && !toReview ? (
                    <span className="text-accent-ink inline-flex h-8 items-center gap-1.5 px-1 text-[0.8125rem] font-medium">
                      <Check className="size-3.5" strokeWidth={2.5} aria-hidden="true" />
                      All reviewed
                    </span>
                  ) : null}
                </div>
                <ul className="divide-line border-line mt-3 min-h-0 divide-y border-t xl:-mr-2 xl:min-h-[8rem] xl:flex-1 xl:overflow-y-auto xl:pr-2 xl:[mask-image:linear-gradient(to_bottom,#000_calc(100%-2rem),transparent)]" aria-label={plural(shown.length, "trade")}>
                  {shown.map((t, i) => (
                    <li key={t.id} className={cn(!expanded && i >= PHONE_SHOWN && "max-xl:hidden")}>
                      <Link href={t.href} className="hover:bg-text/[0.04] -mx-2 grid grid-cols-[2.75rem_minmax(0,1fr)_auto_0.5rem] items-center gap-x-3 rounded-md px-2 py-2 text-[0.8125rem] transition-colors duration-150">
                        <span className="text-faint tabular-nums">{t.time}</span>
                        <span className="text-text min-w-0 truncate">
                          <span className="font-semibold">{t.symbol}</span> <span className="text-muted">{t.side.split(",")[0]}</span>
                        </span>
                        <span className={cn("font-semibold tabular-nums", tone(t.netMinor))}>{t.netMinor === null ? "Unavailable" : money(t.netMinor)}</span>
                        <span className={cn("size-1.5 rounded-full", unreviewed(t) ? "bg-caution" : "bg-transparent")} title={unreviewed(t) ? "Not reviewed yet" : undefined} />
                      </Link>
                    </li>
                  ))}
                </ul>
                {shown.length > PHONE_SHOWN && !expanded ? (
                  <button type="button" onClick={() => setExpanded(true)} className="text-muted hover:text-text mt-3 self-start text-small underline-offset-4 hover:underline xl:hidden">
                    Show all {shown.length}
                  </button>
                ) : null}
              </>
            ) : (
              <ul className="divide-line border-line mt-5 divide-y border-t">
                {all.map((t) => (
                  <li key={t.id}>
                    <Link href={t.href} className="hover:bg-text/[0.04] -mx-2 grid grid-cols-[2.75rem_minmax(0,1fr)_auto] items-start gap-x-3 rounded-lg px-2 py-3.5 transition-colors duration-150">
                      <span className="text-faint pt-0.5 text-[0.8125rem] tabular-nums">{t.time}</span>
                      <span className="min-w-0">
                        <span className="text-text block truncate text-[0.9375rem] font-semibold">
                          {t.symbol} <span className="text-muted font-normal">{t.side}</span>
                        </span>
                        <span className="text-faint block truncate text-[0.8125rem]">{t.setup ?? "No setup"}</span>
                        <span className="mt-1 block text-[0.75rem]">
                          {!known ? (
                            <span className="text-faint">&nbsp;</span>
                          ) : reviews![t.id] ? (
                            <span className="text-muted">
                              {t.setup ? "Setup" : "Plan"} followed: <span className="text-text">{{ yes: "Yes", partly: "Partly", no: "No" }[reviews![t.id]!]}</span>
                            </span>
                          ) : (
                            <span className="text-caution inline-flex items-center gap-1.5 font-medium">
                              <span className="bg-caution size-1.5 rounded-full" />
                              Not reviewed yet
                            </span>
                          )}
                        </span>
                      </span>
                      <span className={cn("pt-0.5 text-[0.9375rem] font-semibold tabular-nums", tone(t.netMinor))}>{t.netMinor === null ? "Unavailable" : money(t.netMinor)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}

            <div className={cn("mt-auto flex flex-wrap items-center gap-x-5 gap-y-2", compact ? "pt-4" : "pt-5")}>
              <Link href={tradesHref} className="text-text border-line-strong hover:bg-text/5 inline-flex h-9 items-center gap-1.5 rounded-full border px-4 text-small font-medium transition-colors duration-150">
                {toReview ? `Review ${toReview === 1 ? "it" : `these ${toReview}`}` : "Open in Trades"}
                <ArrowRight className="size-3.5" aria-hidden="true" />
              </Link>
            </div>
          </>
        ) : (
          <p className="text-muted mt-4 text-[0.9375rem]">{day > today ? "This day hasn't happened yet." : day === today ? "No trades yet today." : "No trades on this day."}</p>
        )}
      </div>
      {compact ? null : <p className="text-faint mt-4 shrink-0 text-[0.75rem] max-xl:hidden">Use the arrow keys to move between days.</p>}
    </>
  );
}
