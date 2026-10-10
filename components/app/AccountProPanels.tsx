import { cn } from "@/lib/cn";
import { Donut } from "@/components/app/AccountMicroCharts";
import { formatPnl } from "@/lib/trading/money";
import { widestMagnitude, type SetupResult, type WeekdayResult } from "@/lib/trading/account-analytics";

/**
 * Pro's three distributions.
 *
 * Each answers a question Simple does not ask — when the account makes money, how its
 * results divide, and which setups carry it — and each is drawn from figures derived
 * upstream in account-analytics. None of them computes, and none of them fills a gap: where
 * the data cannot answer, the panel says so in the words that made it true.
 */

/* ── when the account makes its money ──────────────────────────────────────────── */

export function PerformanceByDay({
  days,
  currency,
}: {
  days: readonly WeekdayResult[];
  currency: string;
}) {
  if(days.some(day=>day.netPnlMinor===null))return <Vacant>Individual financial outcomes are incomplete; weekday comparisons are unavailable.</Vacant>;
  const knownDays=days.filter((day):day is WeekdayResult&{netPnlMinor:number}=>day.netPnlMinor!==null);
  const traded = knownDays.filter((day):day is WeekdayResult&{netPnlMinor:number} => !day.untraded&&day.netPnlMinor!==null);
  if (traded.length === 0) {
    return <Vacant>This account has no counted trading days yet, so there is no week to divide.</Vacant>;
  }

  /*
   * The scale is rounded up to a figure a ruler would carry, so the axis reads $2K rather
   * than $1.3K. Only the frame is rounded; every bar is drawn at its exact result.
   */
  const top = niceCeiling(widestMagnitude(traded.map((day) => day.netPnlMinor)));

  return (
    <div className="flex min-h-[7.5rem] flex-1 flex-col px-4 pt-2 pb-3 xl:min-h-0">
      <div className="flex min-h-0 flex-1 gap-2.5">
        {/* The scale: the frame's top, the zero line, the frame's bottom. */}
        <div className="text-faint relative w-9 shrink-0 text-right text-[0.75rem] leading-none tabular-nums">
          <span className="absolute right-0 top-0 -translate-y-1/2">{compact(top, currency)}</span>
          <span className="absolute right-0 top-1/2 -translate-y-1/2">{compact(0, currency)}</span>
          <span className="absolute right-0 bottom-0 translate-y-1/2">{compact(-top, currency)}</span>
        </div>

        {/*
         * The plot, framed as the reference frames it: an axis on the left and along the
         * bottom, a faint dashed rule at the top, a firm zero line, and a hairline between
         * weekdays so each day, traded or not, owns its column. A day the account has never
         * traded keeps its place with a short dash on the line: "never" and "broke even" are
         * different facts, and nothing is drawn for a weekend that did not happen.
         */}
        <div className="border-line-strong relative min-w-0 flex-1 border-b border-l">
          <span aria-hidden="true" className="border-line-strong absolute inset-x-0 top-0 border-t border-dashed opacity-50" />
          <span aria-hidden="true" className="bg-line-strong absolute inset-x-0 top-1/2 h-px" />

          <div className="divide-line absolute inset-0 flex divide-x">
            {knownDays.map((day, index) => {
              const share = top === 0 ? 0 : Math.min(Math.abs(day.netPnlMinor) / top, 1);
              const height = `${Math.max(share * 50, 1.5)}%`;
              const gain = day.netPnlMinor > 0;
              const loss = day.netPnlMinor < 0;
              /* The same figure the bar is drawn from: nothing is fetched or recomputed for it. */
              const value = day.untraded ? "No trades" : formatPnl({ minor: day.netPnlMinor, currency });
              const name = DAY_NAMES[day.day] ?? day.day;
              return (
                /*
                 * The whole column is the target, not just the bar, so a small day is as easy
                 * to read as a large one. Focusable for the keyboard, and a tap focuses it on
                 * touch, so hover is never the only way to read the figure.
                 */
                <div
                  key={day.day}
                  tabIndex={0}
                  role="img"
                  aria-label={`${name}: ${value}`}
                  className="group relative flex-1 transition-colors duration-150 outline-none hover:bg-line/40 focus:bg-line/40"
                >
                  {day.untraded ? (
                    <span aria-hidden="true" className="bg-line-strong absolute top-1/2 left-1/2 h-0.5 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full" />
                  ) : gain ? (
                    <span className="bg-accent absolute inset-x-[20%] bottom-1/2 rounded-t-[2px]" style={{ height }} />
                  ) : loss ? (
                    <span className="bg-error absolute inset-x-[20%] top-1/2 rounded-b-[2px]" style={{ height }} />
                  ) : null}

                  {/*
                   * The tooltip sits in the column's empty half, below the zero line for a gain
                   * and above it for a loss, so it never covers the bar it describes. The
                   * first and last columns pin it to the plot's edge so it stays in the card.
                   */}
                  <span
                    aria-hidden="true"
                    className={cn(
                      "border-line-strong bg-surface-raised pointer-events-none absolute z-10 rounded-md border px-2 py-1 whitespace-nowrap",
                      "shadow-[0_8px_20px_-8px_rgb(0_0_0/0.5)]",
                      "opacity-0 transition-[opacity,translate] duration-150 ease-out motion-reduce:transition-none",
                      "group-hover:opacity-100 group-focus:opacity-100",
                      gain ? "top-[calc(50%+0.1875rem)] -translate-y-0.5" : "bottom-[calc(50%+0.1875rem)] translate-y-0.5",
                      "group-hover:translate-y-0 group-focus:translate-y-0",
                      index === 0 ? "left-1" : index === days.length - 1 ? "right-1" : "left-1/2 -translate-x-1/2",
                    )}
                  >
                    <span className="text-muted block text-[0.6875rem] leading-none">{name}</span>
                    <span
                      className={cn(
                        "mt-0.5 block text-small leading-none font-semibold tabular-nums",
                        day.untraded ? "text-faint" : gain ? "text-accent" : loss ? "text-error" : "text-text",
                      )}
                    >
                      {value}
                    </span>
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Weekday names, under their columns. */}
      <div className="mt-1.5 flex gap-2.5">
        <span className="w-9 shrink-0" />
        <div className="flex min-w-0 flex-1">
          {knownDays.map((day) => (
            <span
              key={day.day}
              className={cn("flex-1 text-center text-[0.75rem] leading-none", day.untraded ? "text-faint/60" : "text-muted")}
              title={day.untraded ? "Never traded" : undefined}
            >
              {day.day}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

/** A weekday's full name, for the tooltip and its accessible label. */
const DAY_NAMES: Record<string, string> = {
  Mon: "Monday",
  Tue: "Tuesday",
  Wed: "Wednesday",
  Thu: "Thursday",
  Fri: "Friday",
  Sat: "Saturday",
  Sun: "Sunday",
};

/** The smallest ruler figure (1, 1.5, 2, 2.5, 3, 4, 5, 6, 8 × a power of ten) that holds the value, in minor units. */
function niceCeiling(minor: number): number {
  const major = Math.abs(minor) / 100;
  if (major === 0) return 100;
  const power = 10 ** Math.floor(Math.log10(major));
  const step = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((candidate) => candidate * power >= major) ?? 10;
  return Math.round(step * power * 100);
}

/**
 * An axis figure, short enough to be one.
 *
 * The scale beside seven columns has about three characters of room. Rounding to thousands
 * is right here and wrong everywhere else on this page: it is a label on a ruler, not a
 * statement of what the account made, and every figure that is a statement — the best and
 * worst days beneath, the setup rows, the cards — stays exact to the penny.
 */
function compact(minor: number, currency: string): string {
  const major = minor / 100;
  const sign = major < 0 ? "-" : "";
  const size = Math.abs(major);
  const symbol = formatPnl({ minor: 0, currency }).replace(/[0-9.,+\-\s]/g, "");

  if (size >= 1000) return `${sign}${symbol}${Math.round(size / 100) / 10}K`;
  return `${sign}${symbol}${Math.round(size)}`;
}

/* ── how the results divide ────────────────────────────────────────────────────── */

export function WinLossDistribution({
  winning,
  losing,
  trades,
}: {
  /** Null where the counts could not be read — which is not nought of each. */
  winning: number | null;
  losing: number | null;
  trades: number | null;
}) {
  if (trades === null || winning === null || losing === null) {
    return <Vacant>Vertsai could not read this account&rsquo;s outcome counts right now.</Vacant>;
  }
  if (trades === 0) {
    return <Vacant>No trades recorded against this account yet.</Vacant>;
  }

  /* Breakeven trades are neither, and are left out of the ring rather than assigned. */
  const flat = Math.max(trades - winning - losing, 0);
  const share = (count: number) => count / trades;
  const percent = (count: number) => Math.round((count / trades) * 100);

  /*
   * The reference's arrangement: a compact donut with the count at its centre, and the
   * legend set immediately beside it as two-line entries (the name, then the count and its
   * share), so the pair reads as one object in the middle of the panel rather than two
   * things pushed to its edges.
   */
  return (
    <div className="flex flex-1 items-center justify-center gap-6 px-4 pb-3">
      <Donut
        segments={[
          { share: share(losing), tone: "error" },
          { share: share(winning), tone: "accent" },
        ]}
        centre={String(trades)}
        caption={trades === 1 ? "Trade" : "Trades"}
        size={90}
        thickness={11}
      />

      <dl className="space-y-3 text-small leading-none">
        <Legend tone="accent" term="Wins" value={`${winning} (${percent(winning)}%)`} />
        <Legend tone="error" term="Losses" value={`${losing} (${percent(losing)}%)`} />
        {flat > 0 ? (
          <Legend tone="muted" term="Breakeven" value={`${flat} (${percent(flat)}%)`} />
        ) : null}
      </dl>
    </div>
  );
}

function Legend({
  tone,
  term,
  value,
}: {
  tone: "accent" | "error" | "muted";
  term: string;
  value: string;
}) {
  return (
    <div className="grid grid-cols-[0.625rem_auto] items-center gap-x-2 gap-y-1.5">
      <span
        aria-hidden="true"
        className={cn(
          "size-2.5 rounded-full",
          tone === "accent" && "bg-accent",
          tone === "error" && "bg-error",
          tone === "muted" && "bg-line-strong",
        )}
      />
      <dt className="text-muted">{term}</dt>
      <dd className="col-start-2 whitespace-nowrap tabular-nums">{value}</dd>
    </div>
  );
}

/* ── which setups carry the account ────────────────────────────────────────────── */

export function PerformanceBySetup({
  rows,
  other,
  currency,
  unavailable,
}: {
  rows: readonly SetupResult[];
  other: SetupResult | null;
  currency: string;
  unavailable: boolean;
}) {
  if (unavailable) {
    return <Vacant>Vertsai could not read per-setup results right now.</Vacant>;
  }

  const combined = other ? [...rows, other] : [...rows];
  if(combined.some(row=>row.netPnlMinor===null))return <Vacant>Individual financial outcomes are incomplete; setup rankings are unavailable.</Vacant>;
  const all=combined.filter((row):row is SetupResult&{netPnlMinor:number}=>row.netPnlMinor!==null);
  if (all.length === 0) {
    return <Vacant>No trades on this account carry a setup yet.</Vacant>;
  }

  const widest = widestMagnitude(all.map((row) => row.netPnlMinor));

  /*
   * Three columns every row shares, set for the full five-setups-and-Other list rather than
   * for however many rows exist today: names in one left column, bars starting at one x in a
   * bounded middle column, figures right-aligned in one right column. A single setup is then
   * the longest bar in that column, not a bar across the panel.
   *
   * The density is set for five rows, the most Account Detail shows (topSetups): 19px rows
   * with an 8px bar and a faint hairline between them, the reference's rule, so each row is
   * 20px on a pitch. They stack from the top, so one setup sits in row one and further setups
   * stack under it at the same rhythm; five take 99px of the panel's 110.
   *
   * Should a caller ever pass more than five, the rows share the panel's height rather than
   * clip or scroll.
   */
  const crowded = all.length > 5;

  return (
    <ul className="divide-line/70 flex min-h-0 flex-1 flex-col divide-y px-4 pt-0.5 pb-2">
      {all.map((row) => {
        const gain = row.netPnlMinor > 0;
        const loss = row.netPnlMinor < 0;
        const share = widest === 0 ? 0 : Math.abs(row.netPnlMinor) / widest;
        return (
          <li
            key={row.setupId}
            className={cn(
              /*
               * On a very wide panel the name keeps a bounded column and the bar takes the
               * rest, so the bar starts beside its name instead of drifting to the far edge.
               */
              /*
               * The bar gives way first on a narrow row (a phone, a tablet column), so a setup's
               * name keeps room to be read. From about 377px wide the bar is its full 10.5rem,
               * which every desktop layout already is.
               */
              "grid grid-cols-[minmax(0,1fr)_clamp(3rem,100%_-_13rem,10.5rem)_5.75rem] items-center gap-x-4 text-small leading-none",
              "min-[2200px]:grid-cols-[minmax(0,10rem)_minmax(0,1fr)_6.5rem] min-[2200px]:gap-x-5",
              crowded ? "min-h-0 flex-1" : "h-[1.1875rem] box-content",
              /* A tall wide panel shares its height across the rows, never more than 2.25rem each. */
              "min-[2200px]:h-auto min-[2200px]:max-h-9 min-[2200px]:min-h-0 min-[2200px]:flex-1",
            )}
          >
            <span className="text-muted truncate" title={row.name}>
              {row.name}
            </span>

            {/*
             * Filled from the left in proportion to the widest setup, in the direction of the
             * money: a losing setup and a winning one of the same size get the same length.
             * The column bounds the longest bar; nothing is scaled against an invented maximum.
             */}
            <span aria-hidden="true" className="block h-2">
              <span
                className={cn(
                  "block h-full rounded-[2px]",
                  gain ? "bg-accent" : loss ? "bg-error" : "bg-line-strong",
                )}
                style={{ width: `${Math.max(share * 100, 2)}%` }}
              />
            </span>

            <span
              className={cn(
                "text-right whitespace-nowrap tabular-nums",
                gain ? "text-accent" : loss ? "text-error" : "text-muted",
              )}
            >
              {formatPnl({ minor: row.netPnlMinor, currency })}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Said plainly and quietly, centred in the panel's own box. The row sets the box's size; the
 * sentence never does, so an empty panel is exactly as large as a populated one.
 */
function Vacant({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-0 flex-1 items-center justify-center px-6 pb-4">
      <p className="text-faint max-w-[34ch] text-center text-small">{children}</p>
    </div>
  );
}
