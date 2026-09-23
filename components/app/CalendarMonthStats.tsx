import { cn } from "@/lib/cn";
import { formatMoney, formatPnl, money } from "@/lib/trading/money";
import { winRate, formatWinRate, type WinRateResult } from "@/lib/trading/performance";
import { formatProfitFactor, profitFactor } from "@/lib/trading/account-analytics";
import { dayOutcome, type MonthTotals, type WeekSummary } from "@/lib/trading/calendar";

/**
 * How the displayed month went, and how each of its weeks did.
 *
 * ─── Where every figure comes from ─────────────────────────────────────────────────
 *
 * The month block uses the same displayed-month day aggregates as the grid to its left,
 * grouped from each trade's canonical `netPnlMinor` by its stored `tradingDay`. The first
 * and last weekly rows additionally use only the neighboring dates borrowed by those grid
 * rows. Those edge trades never enter the month block or displayed-month grid figures.
 *
 * Win rate and profit factor are the product's existing definitions, imported rather than
 * restated: winners over winners-and-losers with breakeven in neither, and gross profit
 * over gross loss. Both of those already return "there is no answer" states — a month with
 * no decided trades has no win rate, a month with no losers has no profit factor — and
 * those print as an em dash instead of a nought, because nought is a different claim.
 *
 * ─── Why the weeks are loose cards and not a list inside one ───────────────────────
 *
 * Because each one sits on the same grid row as its week in the calendar. They are items of
 * the shared grid from xl up, so a wrapper around them would be one box on one track with
 * five rows inside it — which is exactly the arrangement that drifts. Centred in their
 * tracks, they keep the compact height they had and the space between them comes from the
 * rows themselves.
 *
 * The month block above spans the three tracks beside the tabs, the control row and the
 * weekday header, so it is bounded: it has to fit that height, which is why it is tighter
 * than the cards below it.
 *
 * ─── And when the month could not be read ──────────────────────────────────────────
 *
 * Every month figure is withheld. A month that hit the paging ceiling is not a flat month,
 * and printing a total from a partial read is the one failure this feature is built to
 * avoid. An incomplete edge read withholds only the cross-month week that needs it.
 */
export function CalendarMonthStats({
  monthLabel,
  totals,
  weeks,
  currency,
  monthAvailable,
  weekAvailability,
}: {
  monthLabel: string;
  totals: MonthTotals;
  weeks: readonly WeekSummary[];
  currency: string;
  /** False when this month's trades could not be read completely. */
  monthAvailable: boolean;
  /** False only for rows whose month or required neighboring edge is incomplete. */
  weekAvailability: readonly boolean[];
}) {
  const rate: WinRateResult = !monthAvailable
    ? { status: "unavailable" }
    : totals.trades === 0
      ? { status: "no-trades" }
      : (() => {
          const value = winRate(totals.winning, totals.losing);
          return value === null
            ? ({ status: "all-breakeven" } as const)
            : ({ status: "available", value } as const);
        })();

  const factor = monthAvailable
    ? profitFactor({
        grossProfitMinor: totals.grossProfitMinor,
        grossLossMinor: totals.grossLossMinor,
        trades: totals.trades,
      })
    : ({ status: "unavailable" } as const);

  const outcome = dayOutcome(totals.netPnlMinor);

  return (
    <>
      <section className="bg-surface border-line rounded-2xl border p-3 xl:[grid-row:1/4]">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="text-text text-[0.875rem] font-semibold">Month stats</h2>
          <p className="text-muted shrink-0 text-[0.8125rem]">{monthLabel}</p>
        </div>

        {monthAvailable ? (
          <p
            className={cn(
              "mt-1.5 truncate text-[1.5rem] leading-none font-semibold tracking-[-0.02em]",
              outcome === "profit" && "text-accent",
              outcome === "loss" && "text-error",
              outcome === "scratch" && "text-muted",
            )}
          >
            {formatPnl(money(totals.netPnlMinor, currency))}
          </p>
        ) : (
          <p className="text-muted mt-1.5 text-[1rem] leading-none font-semibold">—</p>
        )}
        <p className="text-muted mt-0.5 text-[0.75rem]">Total P&amp;L</p>

        {/* Three small facts, not three dashboard cards. */}
        <dl className="mt-2 grid grid-cols-3 gap-1.5">
          <Metric label="Total trades" value={monthAvailable ? String(totals.trades) : "—"} />
          <Metric label="Win rate" value={formatWinRate(rate)} />
          <Metric label="Profit factor" value={formatProfitFactor(factor)} />
        </dl>

        {!monthAvailable ? (
          <p className="text-faint mt-2 text-[0.75rem]">
            This month could not be read completely, so its figures are withheld rather than
            shown as nought.
          </p>
        ) : null}
      </section>

      {weeks.map((week, index) => (
        <WeekRow
          key={week.from}
          week={week}
          currency={currency}
          available={weekAvailability[index] === true}
        />
      ))}
    </>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="border-line rounded-lg border px-2 py-1">
      <dd className="text-text truncate text-[0.9375rem] leading-none font-semibold tabular-nums">
        {value}
      </dd>
      <dt className="text-muted mt-1 truncate text-[0.6875rem]">{label}</dt>
    </div>
  );
}

/**
 * One row of the grid, as a week.
 *
 * ─── Why it is not a control ───────────────────────────────────────────────────────
 *
 * It is a reading of the row beside it and nothing more. So it is a plain block: no link,
 * no chevron, no hover, and nothing the keyboard stops on — a card that looked pressable
 * and did nothing would be worse than one that plainly does not.
 */
function WeekRow({
  week,
  currency,
  available,
}: {
  week: WeekSummary;
  currency: string;
  available: boolean;
}) {
  const outcome = dayOutcome(week.netPnlMinor);

  return (
    <div
      className={cn(
        "border-line bg-surface flex items-center gap-2",
        "rounded-xl border px-2.5 py-1.5 xl:self-center",
      )}
    >
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-2">
          <span className="text-text text-[0.8125rem] font-medium">Week {week.index}</span>
          <span className="text-faint truncate text-[0.6875rem]">{range(week)}</span>
        </span>

        {available ? (
          <span
            className={cn(
              "mt-0.5 block truncate text-[1rem] leading-tight font-semibold",
              outcome === "profit" && "text-accent",
              outcome === "loss" && "text-error",
              outcome === "scratch" && "text-muted",
            )}
          >
            {week.trades === 0
              ? formatMoney(money(0, currency))
              : formatPnl(money(week.netPnlMinor, currency))}
          </span>
        ) : (
          <span className="text-muted mt-0.5 block text-[1rem] leading-tight font-semibold">—</span>
        )}

        <span className="text-muted mt-0.5 block text-[0.6875rem]">
          {available
            ? `${week.trades} ${week.trades === 1 ? "trade" : "trades"} · ${week.tradedDays} ${
                week.tradedDays === 1 ? "day" : "days"
              }`
            : "Unavailable"}
        </span>
      </span>
    </div>
  );
}

/** "Aug 30 – Sep 5", the way the reference labels a row. */
function range(week: WeekSummary): string {
  const label = new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
  return `${label.format(new Date(`${week.from}T00:00:00Z`))} – ${label.format(
    new Date(`${week.to}T00:00:00Z`),
  )}`;
}
