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
  const traded = days.filter((day) => !day.untraded);
  if (traded.length === 0) {
    return <Vacant>This account has no counted trading days yet, so there is no week to divide.</Vacant>;
  }

  const widest = widestMagnitude(traded.map((day) => day.netPnlMinor));

  return (
    <div className="px-4 pb-4">
      <div className="flex items-stretch gap-2">
        {/*
         * A scale, so the columns are a quantity rather than a mood. Three figures is all it
         * needs — the widest week either way, and the line between them — and they are the
         * account's own money rather than a percentage of itself.
         */}
        <div className="text-faint flex w-9 shrink-0 flex-col justify-between py-0.5 text-right text-[11px] tabular-nums">
          <span>{compact(widest, currency)}</span>
          <span>{compact(0, currency)}</span>
          <span>{compact(-widest, currency)}</span>
        </div>

        {/*
         * A column per weekday, growing from a shared middle. A day the account has never
         * traded keeps its place on the axis and is drawn as absent rather than as flat —
         * "never" and "broke even" are different facts and the chart should not merge them.
         */}
        <div className="border-line-strong/50 flex min-w-0 flex-1 items-end gap-1.5 rounded-md border px-1.5">
        {days.map((day) => {
          const share = widest === 0 ? 0 : Math.abs(day.netPnlMinor) / widest;
          const gain = day.netPnlMinor > 0;
          return (
            <div key={day.day} className="flex min-w-0 flex-1 flex-col items-center">
              <div className="flex h-20 w-full flex-col justify-end">
                <div className="flex h-1/2 w-full items-end pb-px">
                  {gain && !day.untraded ? (
                    <span
                      className="bg-accent w-full rounded-t-[2px]"
                      style={{ height: `${Math.max(share * 88, 5)}%` }}
                    />
                  ) : null}
                </div>
                {/* The line results are read against — visible whether or not a bar meets it. */}
                <span className="bg-line-strong h-px w-full shrink-0" />
                <div className="flex h-1/2 w-full items-start pt-px">
                  {!gain && !day.untraded && day.netPnlMinor !== 0 ? (
                    <span
                      className="bg-error w-full rounded-b-[2px]"
                      style={{ height: `${Math.max(share * 88, 5)}%` }}
                    />
                  ) : null}
                </div>
              </div>
              <span
                className={cn("mt-1.5 mb-1 text-small", day.untraded ? "text-faint/50" : "text-muted")}
                title={day.untraded ? "Never traded" : undefined}
              >
                {day.day}
              </span>
            </div>
          );
        })}
        </div>
      </div>

      <p className="text-faint mt-2.5 text-small tabular-nums">
        Best {best(traded, currency)} · worst {worst(traded, currency)}
      </p>
    </div>
  );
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

function best(days: readonly WeekdayResult[], currency: string): string {
  const top = [...days].sort((a, b) => b.netPnlMinor - a.netPnlMinor)[0]!;
  return `${top.day} ${formatPnl({ minor: top.netPnlMinor, currency })}`;
}

function worst(days: readonly WeekdayResult[], currency: string): string {
  const low = [...days].sort((a, b) => a.netPnlMinor - b.netPnlMinor)[0]!;
  return `${low.day} ${formatPnl({ minor: low.netPnlMinor, currency })}`;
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

  return (
    <div className="flex flex-wrap items-center justify-center gap-x-7 gap-y-4 px-4 pb-4">
      <Donut
        segments={[
          { share: share(losing), tone: "error" },
          { share: share(winning), tone: "accent" },
        ]}
        centre={String(trades)}
        caption={trades === 1 ? "Trade" : "Trades"}
        size={112}
        thickness={17}
      />

      <dl className="space-y-2.5 text-small">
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
    <div className="flex items-center gap-2.5">
      <span
        aria-hidden="true"
        className={cn(
          "size-2.5 shrink-0 rounded-full",
          tone === "accent" && "bg-accent",
          tone === "error" && "bg-error",
          tone === "muted" && "bg-line-strong",
        )}
      />
      <dt className="text-muted">{term}</dt>
      <dd className="tabular-nums">{value}</dd>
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

  const all = other ? [...rows, other] : [...rows];
  if (all.length === 0) {
    return (
      <Vacant>
        No trades on this account carry a setup yet. Tag a trade with one and its results
        appear here.
      </Vacant>
    );
  }

  const widest = widestMagnitude(all.map((row) => row.netPnlMinor));

  return (
    <ul className="space-y-2 px-4 pb-4">
      {all.map((row) => {
        const gain = row.netPnlMinor > 0;
        const share = widest === 0 ? 0 : Math.abs(row.netPnlMinor) / widest;
        return (
          <li key={row.setupId} className="flex items-center gap-3 text-small">
            <span className="text-muted w-[7.5rem] shrink-0 truncate" title={row.name}>
              {row.name}
            </span>

            {/*
             * One track, filled from the left in the direction of the money. A losing setup
             * and a winning setup of the same size get bars of the same length, which is what
             * makes them comparable at a glance.
             */}
            <span className="bg-line-strong/50 h-2.5 min-w-0 flex-1 overflow-hidden rounded-full">
              <span
                className={cn("block h-full rounded-full", gain ? "bg-accent" : "bg-error")}
                style={{ width: `${Math.max(share * 100, 2)}%` }}
              />
            </span>

            <span
              className={cn(
                "w-[6rem] shrink-0 text-right tabular-nums",
                row.netPnlMinor === 0 ? "text-muted" : gain ? "text-accent" : "text-error",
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

/** Said plainly, in the panel's own shape, rather than left as an empty box. */
function Vacant({ children }: { children: React.ReactNode }) {
  return <p className="text-faint max-w-[46ch] px-4 pb-4 text-small">{children}</p>;
}
