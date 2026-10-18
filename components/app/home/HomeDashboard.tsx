/*
 * Home once a trader has trades, design D "the calendar leads" (King approved 2026-10-13; preview
 * `app/app/zz-home-filled`). King: traders open Home to see their profit or loss, so the month's
 * P&L calendar leads: each day's result and trade count, each week's total (this month's days
 * only, so the weeks add up to the month), the month's total on top, today outlined. Beside it,
 * Today: today's result, the trades still waiting for the trader's own review, and the
 * Development focus. Under them, one thing worth a look from Insights, and the accounts.
 *
 * Every figure is prepared on the server from records Vertsai already keeps (app/app/(home)
 * page.tsx); nothing here reads. A month that could not be read completely shows no figures.
 *
 * Motion: Home is opened often, so it settles once on arrival (tiles and days rise in order,
 * under 400ms each) and never loops. Reduced motion shows it finished.
 */

import Link from "next/link";
import { SectionEntered } from "@/components/app/useSectionEntered";
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Plus,
  Upload,
} from "lucide-react";

import { LinkPendingIcon } from "@/components/app/LinkPendingIcon";
import { glass } from "@/components/app/trades/glass";
import { ButtonLink } from "@/components/ui/Button";
import { cn } from "@/lib/cn";
import { currencyExponent, formatPnl } from "@/lib/trading/money";

import { DayNote, type DayNoteView } from "./DayNote";

export interface HomeDay {
  day: number;
  /** Null when the day had trades whose result is not known. */
  netMinor: number | null;
  trades: number;
  today: boolean;
  future: boolean;
  /** "1 October 2026", for the cell's title. */
  label: string;
}

export interface HomeWeek {
  /** Monday to Sunday; null outside the month. */
  days: (HomeDay | null)[];
  /** This month's days only. Null when a day's result is unknown. */
  totalMinor: number | null;
  /** Any of its days has begun: a week not started yet shows nothing. */
  started: boolean;
  traded: boolean;
}

export interface HomeTodayTrade {
  id: string;
  time: string;
  symbol: string;
  side: string;
  setup: string | null;
  netMinor: number | null;
  reviewed: boolean;
  href: string;
}

export interface HomeFocus {
  behaviour: string;
  progress: string;
  /** The latest situations, oldest first. */
  marks: ("followed" | "missed" | "pending")[];
  sentence: string | null;
}

export interface HomeWorth {
  title: string;
  observation: string;
  line: string;
  /** With `against`, a pair read as text (accounts in different currencies share no scale). */
  bars: {
    label: string;
    value: string;
    share: number;
    good: boolean;
    against?: string;
  }[];
  href: string;
}

export interface HomeAccount {
  id: string;
  name: string;
  balance: string | null;
  target: { percent: number; line: string } | null;
}

export interface HomeDashboardData {
  firstName: string | null;
  dateLabel: string;
  currency: string;
  accountName: string;
  month: {
    label: string;
    previousHref: string;
    nextHref: string | null;
    available: boolean;
    netMinor: number | null;
    tradedDays: number;
    greenDays: number | null;
    weeks: HomeWeek[];
    calendarHref: string;
  };
  today: { trades: HomeTodayTrade[]; available: boolean };
  /** The coach's note on today (handoff 4ac), or null when there is none to show or ask for. */
  dayNote: DayNoteView | null;
  focus: HomeFocus | null;
  worth: HomeWorth | null;
  accounts: HomeAccount[];
  moreAccounts: number;
}

const MOTION = `
.hd-in { animation: hd-rise 380ms cubic-bezier(0.23,1,0.32,1) both; animation-delay: var(--d, 0ms); }
@keyframes hd-rise { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
@media (prefers-reduced-motion: reduce) { .hd-in { animation: none; } }
`;
const SHOWN_TO_REVIEW = 3;
const d = (ms: number) => ({ "--d": `${ms}ms` }) as React.CSSProperties;
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

/** Exact, signed: "+$1,240.00". */
const exact = (minor: number, currency: string) =>
  formatPnl({ minor, currency }).replace("-", "−");

/* Short form for the calendar cells, so any day fits its cell: thousands as K, whole units from
   100, exact below. The exact figure is in each cell's title. */
function short(minor: number, currency: string): string {
  const digits = currencyExponent(currency);
  const major = minor / 10 ** digits;
  const a = Math.abs(major);
  const format =
    a >= 1000
      ? new Intl.NumberFormat("en-US", {
          style: "currency",
          currency,
          notation: "compact",
          maximumFractionDigits: a >= 10000 ? 1 : 2,
        })
      : a >= 100
        ? new Intl.NumberFormat("en-US", {
            style: "currency",
            currency,
            maximumFractionDigits: 0,
          })
        : new Intl.NumberFormat("en-US", {
            style: "currency",
            currency,
            minimumFractionDigits: 0,
            maximumFractionDigits: digits,
          });
  const body = format.format(a);
  return `${major < 0 ? "−" : major > 0 ? "+" : ""}${body}`;
}

export function HomeDashboard({ data }: { data: HomeDashboardData }) {
  return (
    <SectionEntered as="section" sectionKey="home" className="relative pt-6 pb-16">
      <style>{MOTION}</style>

      <header className="flex flex-wrap items-end justify-between gap-x-10 gap-y-5">
        <div className="min-w-0">
          <p className="label text-muted">{data.dateLabel}</p>
          <h1 className="mt-3 text-[clamp(2rem,3.6vw,3rem)] leading-[1.02] font-semibold tracking-[-0.04em] [overflow-wrap:anywhere]">
            {data.firstName
              ? `Welcome back, ${data.firstName}.`
              : "Welcome back."}
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <ButtonLink href="/app/trades/new" variant="primary">
            <Plus className="size-4" strokeWidth={2.5} aria-hidden="true" />
            Add a trade
          </ButtonLink>
          <ButtonLink href="/app/import-new" variant="secondary">
            <Upload className="size-4" strokeWidth={2} aria-hidden="true" />
            Import
          </ButtonLink>
        </div>
      </header>

      <div className="mt-8 grid gap-4 xl:grid-cols-12 xl:gap-5">
        <MonthCalendar data={data} />
        <TodayPanel data={data} />
        {/* Below 2200px these two sit under the calendar and Today; above, they stack as a third column. */}
        <div className="contents min-[2200px]:col-span-3 min-[2200px]:grid min-[2200px]:content-start min-[2200px]:gap-5">
          <WorthALook worth={data.worth} />
          <Accounts accounts={data.accounts} more={data.moreAccounts} />
        </div>
      </div>
    </SectionEntered>
  );
}

/* ── The lead: the month's P&L, day by day, with each week's total. ── */
function MonthCalendar({ data }: { data: HomeDashboardData }) {
  const { month, currency } = data;
  const tone = (n: number) => (n >= 0 ? "text-accent-ink" : "text-error");
  return (
    <article
      className={cn(
        glass.tile,
        "hd-in p-5 sm:p-7 xl:col-span-8 xl:min-[2200px]:col-span-6",
      )}
      style={d(0)}
    >
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Link
              href={month.previousHref}
              scroll={false}
              aria-label="Previous month"
              className="text-muted hover:text-text hover:bg-text/5 inline-flex size-8 items-center justify-center rounded-full transition-colors duration-150"
            >
              <LinkPendingIcon><ChevronLeft className="size-4" aria-hidden="true" /></LinkPendingIcon>
            </Link>
            <p className="text-text text-[1.125rem] font-semibold tracking-[-0.01em]">
              {month.label}
            </p>
            {month.nextHref ? (
              <Link
                href={month.nextHref}
                scroll={false}
                aria-label="Next month"
                className="text-muted hover:text-text hover:bg-text/5 inline-flex size-8 items-center justify-center rounded-full transition-colors duration-150"
              >
                <LinkPendingIcon><ChevronRight className="size-4" aria-hidden="true" /></LinkPendingIcon>
              </Link>
            ) : (
              <span
                aria-label="Next month"
                aria-disabled="true"
                role="link"
                className="text-faint inline-flex size-8 items-center justify-center rounded-full opacity-40"
              >
                <ChevronRight className="size-4" aria-hidden="true" />
              </span>
            )}
          </div>
          <p className="text-faint mt-1 text-[0.8125rem] [overflow-wrap:anywhere]">
            {data.accountName}:{" "}
            {!month.available
              ? "this month could not be read completely"
              : month.tradedDays === 0
                ? "no trading days yet"
                : `${plural(month.tradedDays, "trading day")}${month.greenDays === null ? "" : `, ${month.greenDays} of them green`}`}
          </p>
        </div>
        <div className="text-right">
          <p className="text-faint text-[0.75rem]">This month</p>
          <p
            className={cn(
              "text-[clamp(1.75rem,2.6vw,2.25rem)] leading-none font-semibold tracking-[-0.03em] tabular-nums",
              month.netMinor === null ? "text-muted" : tone(month.netMinor),
            )}
          >
            {!month.available
              ? "Held back"
              : month.netMinor === null
                ? "Unavailable"
                : exact(month.netMinor, currency)}
          </p>
        </div>
      </div>

      <div className="mt-6 grid grid-cols-[repeat(7,minmax(0,1fr))_minmax(0,1.9fr)] gap-1 sm:gap-2 md:grid-cols-[repeat(7,minmax(0,1fr))_minmax(0,1.15fr)]">
        {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun", "Week"].map((h) => (
          <span
            key={h}
            className="text-faint pb-1 text-center text-[0.6875rem]"
          >
            {h}
          </span>
        ))}
        {month.weeks.map((week, w) => (
          <div key={w} className="contents">
            {week.days.map((cell, i) => {
              if (!cell) return <span key={i} />;
              const has = month.available && cell.trades > 0;
              const known = has && cell.netMinor !== null;
              const up = (cell.netMinor ?? 0) >= 0;
              return (
                <Link
                  key={i}
                  href={month.calendarHref}
                  title={
                    has
                      ? `${cell.label}: ${cell.netMinor === null ? "result unavailable" : exact(cell.netMinor, currency)}, ${plural(cell.trades, "trade")}`
                      : cell.label
                  }
                  className={cn(
                    "hd-in relative flex h-12 flex-col justify-between rounded-lg p-1.5 transition-colors duration-150 sm:h-[4.5rem] sm:p-2 xl:p-1.5 2xl:p-2 sm:min-[2200px]:h-24",
                    known
                      ? up
                        ? "bg-accent/[0.13] hover:bg-accent/20"
                        : "bg-error/[0.13] hover:bg-error/20"
                      : "hover:bg-text/[0.03]",
                    !known &&
                      !cell.today &&
                      "shadow-[inset_0_0_0_1px_var(--color-line)]",
                    cell.future && "opacity-45",
                    cell.today &&
                      "shadow-[inset_0_0_0_1.5px_var(--color-accent)]",
                  )}
                  style={d(60 + (w * 7 + i) * 10)}
                >
                  <span
                    className={cn(
                      "text-[0.6875rem] tabular-nums",
                      cell.today ? "text-text font-semibold" : "text-faint",
                    )}
                  >
                    {cell.day}
                  </span>
                  {has ? (
                    <span className="min-w-0">
                      {/* Phones and small tablets: a win or loss bar; the week column carries the figures. */}
                      <span
                        className={cn(
                          "block h-1 rounded-full md:hidden",
                          !known ? "bg-text/25" : up ? "bg-accent" : "bg-error",
                        )}
                      />
                      <span
                        className={cn(
                          "block truncate text-[0.8125rem] font-semibold tabular-nums max-md:hidden xl:text-[0.75rem] 2xl:text-[0.875rem]",
                          !known
                            ? "text-muted"
                            : up
                              ? "text-accent-ink"
                              : "text-error",
                        )}
                      >
                        {known
                          ? short(cell.netMinor!, currency)
                          : "Unavailable"}
                      </span>
                      <span className="text-faint block truncate text-[0.625rem] max-md:hidden">
                        {plural(cell.trades, "trade")}
                      </span>
                    </span>
                  ) : null}
                </Link>
              );
            })}
            <span
              className={cn(
                "flex h-12 min-w-0 flex-col justify-center rounded-lg px-1.5 sm:h-[4.5rem] sm:px-3 sm:min-[2200px]:h-24",
                month.available && week.traded && "bg-text/[0.04]",
              )}
            >
              <span className="text-faint text-[0.625rem] max-md:hidden">
                Week {w + 1}
              </span>
              <span
                className={cn(
                  "truncate text-[0.6875rem] font-semibold tabular-nums md:text-[0.8125rem] xl:text-[0.75rem] 2xl:text-[0.875rem]",
                  !month.available || !week.traded || week.totalMinor === null
                    ? "text-faint"
                    : tone(week.totalMinor),
                )}
              >
                {!month.available || !week.started
                  ? ""
                  : !week.traded
                    ? "No trades"
                    : week.totalMinor === null
                      ? "Unavailable"
                      : short(week.totalMinor, currency)}
              </span>
            </span>
          </div>
        ))}
      </div>

      <div className="mt-5 flex justify-end">
        <Link
          href={month.calendarHref}
          className="text-muted hover:text-text inline-flex items-center gap-1.5 text-small transition-colors duration-150"
        >
          Open Calendar
          <ArrowRight className="size-3.5" aria-hidden="true" />
        </Link>
      </div>
    </article>
  );
}

/* ── Today: the result, the trades to review, the focus. ── */
function TodayPanel({ data }: { data: HomeDashboardData }) {
  const { trades, available } = data.today;
  const known = trades.every((t) => t.netMinor !== null);
  const net = trades.reduce((s, t) => s + (t.netMinor ?? 0), 0);
  const toReview = trades.filter((t) => !t.reviewed);
  const focus = data.focus;
  return (
    <article
      className={cn(
        glass.tile,
        "hd-in flex flex-col p-5 sm:p-7 xl:col-span-4 xl:min-[2200px]:col-span-3",
      )}
      style={d(80)}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <p className="text-text text-[1.125rem] font-semibold tracking-[-0.01em]">
          Today
        </p>
        {available && trades.length ? (
          <p className="text-faint text-[0.8125rem] tabular-nums">
            {known ? (
              <span
                className={cn(
                  "font-semibold",
                  net >= 0 ? "text-accent-ink" : "text-error",
                )}
              >
                {exact(net, data.currency)}
              </span>
            ) : (
              <span className="text-muted">Result unavailable</span>
            )}{" "}
            from {plural(trades.length, "trade")}
          </p>
        ) : null}
      </div>

      {!available ? (
        <p className="text-muted mt-5 text-[0.9375rem]">
          Today&apos;s trades could not be read just now.
        </p>
      ) : trades.length === 0 ? (
        <div className="mt-5">
          <p className="text-muted text-[0.9375rem]">No trades yet today.</p>
          <div className="mt-4 flex flex-wrap gap-3">
            <ButtonLink href="/app/trades/new" variant="secondary">
              <Plus className="size-4" strokeWidth={2.5} aria-hidden="true" />
              Add a trade
            </ButtonLink>
          </div>
        </div>
      ) : toReview.length === 0 ? (
        <p className="text-accent-ink mt-5 text-small font-medium">
          All of today&apos;s trades are reviewed.
        </p>
      ) : (
        <>
          <p className="text-caution mt-5 inline-flex items-center gap-2 text-small font-medium">
            <span className="bg-caution size-1.5 rounded-full" />
            {plural(toReview.length, "trade")} to review
          </p>
          <ul className="divide-line mt-2 divide-y">
            {toReview.slice(0, SHOWN_TO_REVIEW).map((t) => (
              <li key={t.id}>
                <Link
                  href={t.href}
                  className="hover:bg-text/[0.03] -mx-2 flex items-center gap-3 rounded-lg px-2 py-2.5 transition-colors duration-150"
                >
                  <span
                    className={cn(
                      "h-8 w-[3px] shrink-0 rounded-full",
                      t.netMinor === null
                        ? "bg-text/25"
                        : t.netMinor >= 0
                          ? "bg-accent"
                          : "bg-error",
                    )}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="text-text block truncate text-[0.9375rem] font-semibold">
                      {t.symbol}{" "}
                      <span className="text-muted font-normal">{t.side}</span>
                    </span>
                    <span className="text-faint block truncate text-[0.75rem]">
                      {t.time}, {t.setup ?? "No setup"}
                    </span>
                  </span>
                  <span
                    className={cn(
                      "shrink-0 text-[0.875rem] font-semibold tabular-nums",
                      t.netMinor === null
                        ? "text-muted"
                        : t.netMinor >= 0
                          ? "text-accent-ink"
                          : "text-error",
                    )}
                  >
                    {t.netMinor === null
                      ? "Unavailable"
                      : exact(t.netMinor, data.currency)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
            <ButtonLink href={toReview[0]!.href} variant="secondary">
              Review {toReview.length === 1 ? "it" : "them"}
            </ButtonLink>
            {toReview.length > SHOWN_TO_REVIEW ? (
              <span className="text-faint text-small">
                and {toReview.length - SHOWN_TO_REVIEW} more
              </span>
            ) : null}
          </div>
        </>
      )}

      {/* The coach's note on today, when there is one to show or ask for. */}
      {data.dayNote ? <DayNote note={data.dayNote} /> : null}

      {/* The focus: what the trader is working on, counted from their trades. */}
      <div className="border-line mt-7 border-t pt-5">
        <div className="mt-1 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
          <p className="text-muted text-small">
            {focus
              ? `Your focus, ${focus.progress.toLowerCase()}`
              : "Your focus"}
          </p>
          <Link
            href="/app/development"
            className="text-muted hover:text-text inline-flex items-center gap-1.5 text-small transition-colors duration-150"
          >
            Development
            <ArrowRight className="size-3.5" aria-hidden="true" />
          </Link>
        </div>
        {focus ? (
          <>
            <p className="mt-2 text-[1.25rem] leading-tight font-semibold tracking-[-0.02em] text-balance [overflow-wrap:anywhere]">
              {focus.behaviour}
            </p>
            {focus.marks.length ? (
              <div
                className="mt-4 flex flex-wrap items-center gap-1.5"
                role="img"
                aria-label={focus.sentence ?? "Your latest situations"}
              >
                {focus.marks.map((m, i) => (
                  <span
                    key={i}
                    className={cn(
                      "size-3 rounded-full",
                      m === "followed" && "bg-accent",
                      m === "missed" && "ring-muted ring-[1.5px] ring-inset",
                      m === "pending" && "bg-text/10",
                    )}
                  />
                ))}
                {focus.sentence ? (
                  <span className="text-faint ml-2 text-[0.75rem] tabular-nums">
                    {focus.sentence}
                  </span>
                ) : null}
              </div>
            ) : (
              <p className="text-faint mt-3 text-[0.8125rem]">
                Counted from your trades as they come in.
              </p>
            )}
          </>
        ) : (
          <>
            <p className="mt-2 text-[1.0625rem] leading-snug font-semibold tracking-[-0.01em]">
              No focus yet.
            </p>
            <Link
              href="/app/development/new"
              className="text-accent-ink mt-2 inline-flex items-center gap-1.5 text-small font-medium underline-offset-4 hover:underline"
            >
              Start a focus
              <ArrowRight className="size-3.5" aria-hidden="true" />
            </Link>
          </>
        )}
      </div>

      <Link
        href="/app/ai-coach"
        className="text-muted hover:text-text mt-auto inline-flex items-center gap-1.5 self-start pt-6 text-small transition-colors duration-150"
      >
        Talk your day through with Coach
        <ArrowRight className="size-3.5" aria-hidden="true" />
      </Link>
    </article>
  );
}

/* ── One thing worth a look, from Insights. ── */
function WorthALook({ worth }: { worth: HomeWorth | null }) {
  return (
    <article
      className={cn(
        glass.tile,
        "hd-in p-5 sm:p-7 xl:col-span-8 xl:min-[2200px]:col-span-1",
      )}
      style={d(140)}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        {worth ? (
          <p className="text-caution inline-flex items-center gap-2 text-small font-medium">
            <span className="bg-caution size-1.5 rounded-full" />1 thing worth a
            look
          </p>
        ) : (
          <p className="text-muted text-small">Worth a look</p>
        )}
        <Link
          href={worth?.href ?? "/app/insights"}
          className="text-muted hover:text-text inline-flex items-center gap-1.5 text-small transition-colors duration-150"
        >
          Insights
          <ArrowRight className="size-3.5" aria-hidden="true" />
        </Link>
      </div>
      {worth ? (
        <div className="mt-3 grid gap-x-10 gap-y-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-center lg:min-[2200px]:grid-cols-1">
          <div className="min-w-0">
            <p className="text-[1.25rem] leading-tight font-semibold tracking-[-0.02em] [overflow-wrap:anywhere]">
              {worth.title}
            </p>
            {worth.observation ? (
              <p className="text-muted mt-2 text-small leading-snug [overflow-wrap:anywhere]">
                {worth.observation}
              </p>
            ) : null}
            <p className="text-faint mt-2 text-[0.75rem] [overflow-wrap:anywhere]">
              {worth.line}
            </p>
          </div>
          {worth.bars.length ? (
            <div className="grid gap-2">
              {worth.bars.map((bar) =>
                bar.against !== undefined ? (
                  <div
                    key={bar.label}
                    className="flex items-baseline justify-between gap-4"
                  >
                    <span
                      className="text-muted min-w-0 truncate text-[0.8125rem]"
                      title={bar.label}
                    >
                      {bar.label}
                    </span>
                    <span className="shrink-0 text-[0.8125rem] tabular-nums">
                      <span
                        className={cn(
                          "font-semibold",
                          bar.good ? "text-accent-ink" : "text-error",
                        )}
                      >
                        {bar.value}
                      </span>
                      <span className="text-faint"> against {bar.against}</span>
                    </span>
                  </div>
                ) : (
                  <div
                    key={bar.label}
                    className="grid grid-cols-[6.25rem_minmax(0,1fr)_auto] items-center gap-3"
                  >
                    <span
                      className="text-muted truncate text-[0.8125rem]"
                      title={bar.label}
                    >
                      {bar.label}
                    </span>
                    <span className="bg-bg/45 relative h-1.5 overflow-hidden rounded-full shadow-[0_0_0_1px_var(--color-line)]">
                      <span
                        className={cn(
                          "absolute inset-y-0 left-0 rounded-full",
                          bar.good ? "bg-accent" : "bg-error",
                        )}
                        style={{ width: `${Math.max(3, bar.share * 100)}%` }}
                      />
                    </span>
                    <span
                      className={cn(
                        "text-[0.8125rem] font-semibold tabular-nums",
                        bar.good ? "text-accent-ink" : "text-error",
                      )}
                    >
                      {bar.value}
                    </span>
                  </div>
                ),
              )}
            </div>
          ) : null}
        </div>
      ) : (
        <p className="text-faint mt-3 text-[0.875rem]">
          Nothing needs a look right now. Insights lists what is working and
          what to watch.
        </p>
      )}
    </article>
  );
}

/* ── The accounts. ── */
function Accounts({
  accounts,
  more,
}: {
  accounts: HomeAccount[];
  more: number;
}) {
  return (
    <article
      className={cn(
        glass.tile,
        "hd-in p-5 sm:p-7 xl:col-span-4 xl:min-[2200px]:col-span-1",
      )}
      style={d(180)}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <p className="text-muted text-small">Accounts</p>
        <Link
          href="/app/accounts"
          className="text-muted hover:text-text inline-flex items-center gap-1.5 text-small transition-colors duration-150"
        >
          Accounts
          <ArrowRight className="size-3.5" aria-hidden="true" />
        </Link>
      </div>
      <ul className="mt-3 grid gap-3 [&>li]:min-w-0">
        {accounts.map((a) =>
          a.target ? (
            <li key={a.id}>
              <Link
                href={`/app/accounts/${encodeURIComponent(a.id)}`}
                className="group block"
              >
                <div className="flex items-baseline justify-between gap-4">
                  <span className="text-text group-hover:text-accent-ink min-w-0 truncate text-[0.9375rem] transition-colors duration-150">
                    {a.name}
                  </span>
                  <span className="text-muted shrink-0 text-[0.8125rem] tabular-nums">
                    {a.target.percent}%
                  </span>
                </div>
                <div className="bg-text/10 mt-2 h-1 overflow-hidden rounded-full">
                  <span
                    className="bg-accent block h-full rounded-full"
                    style={{ width: `${a.target.percent}%` }}
                  />
                </div>
                <p className="text-faint mt-1.5 text-[0.75rem] tabular-nums">
                  {a.target.line}
                </p>
              </Link>
            </li>
          ) : (
            <li key={a.id}>
              <Link
                href={`/app/accounts/${encodeURIComponent(a.id)}`}
                className="group flex items-baseline justify-between gap-4"
              >
                <span className="text-text group-hover:text-accent-ink min-w-0 truncate text-[0.9375rem] transition-colors duration-150">
                  {a.name}
                </span>
                <span
                  className={cn(
                    "shrink-0 text-[0.9375rem] tabular-nums",
                    a.balance ? "text-text" : "text-faint",
                  )}
                >
                  {a.balance ?? "Unavailable"}
                </span>
              </Link>
            </li>
          ),
        )}
      </ul>
      {more ? (
        <p className="text-faint mt-3 text-[0.75rem]">
          and {plural(more, "more account")}
        </p>
      ) : null}
    </article>
  );
}
