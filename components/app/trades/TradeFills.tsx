import { quantityUnitFor } from "@/lib/trading/execution-language";
import Link from "next/link";
import { ListOrdered, Pencil, SlidersHorizontal } from "lucide-react";

import { buttonClassName } from "@/components/ui/Button";
import { cn } from "@/lib/cn";
import { glass } from "@/components/app/trades/glass";
import { formatMoney } from "@/lib/trading/money";
import type { Market } from "@/lib/trading/markets";
import type { TradeFillsView } from "@/lib/trading/trades-presentation";
import {
  AmountFigure, FactList, FillSideChip, PnlFigure, TradePanel,
  dayText, priceText, quantityText, timeText, zoneText,
} from "@/components/app/trades/trades-ui";

function localDay(iso: string, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone }).format(new Date(iso));
  } catch {
    return iso.slice(0, 10);
  }
}

function Fee({ feeMinor, currency }: { feeMinor: number | null; currency: string }) {
  if (feeMinor === null) return <span className="text-faint">Not provided</span>;
  return <span className="tabular-nums">{formatMoney({ minor: feeMinor, currency })}</span>;
}

/** One side's totals as its own glass card: the size large, its average price beneath. */
function SummaryGroup({
  label, value, average, averageValue, tone,
}: { label: string; value: string; average: string; averageValue: React.ReactNode; tone: "buy" | "sell" }) {
  return (
    <div className={cn(glass.tile, "px-5 py-5 sm:px-6")}>
      <p className={cn("text-muted flex items-center gap-2 text-small before:size-2 before:rounded-full before:content-['']", tone === "buy" ? "before:bg-accent" : "before:bg-error")}>{label}</p>
      <p className="mt-3 text-[1.625rem] leading-none font-semibold tracking-[-0.02em] tabular-nums">{value}</p>
      <div className="border-line mt-5 flex items-baseline justify-between gap-4 border-t pt-4">
        <p className="text-faint text-[0.75rem]">{average}</p>
        <p className="text-small font-medium tabular-nums">{averageValue}</p>
      </div>
    </div>
  );
}

const pagerLink = buttonClassName({ variant: "secondary", size: "sm", className: "max-sm:h-11" });

export function TradeFills({
  view, market, quantityUnit, resultLabel, note,
}: {
  view: TradeFillsView;
  market: Market;
  quantityUnit: string;
  resultLabel: string;
  /** Said only when there is more than one fill to be confused about. */
  note?: string | null;
}) {
  const { rows, summary, timezone, currency } = view;
  const multiDay = new Set(rows.map((fill) => localDay(fill.at, timezone))).size > 1;
  const hasBrokerId = rows.some((fill) => fill.externalId);
  const paged = view.total > 100;
  const fees = summary.fees;

  return (
    <div className="space-y-6">
      {/* The totals lead: what was bought, what was sold, and what it cost. The rows below are the evidence. */}
      <section aria-labelledby="fill-summary" className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
          <h2 id="fill-summary" className="flex items-center gap-2 text-[0.9375rem] font-medium">
            <SlidersHorizontal className="text-accent-ink size-4" strokeWidth={1.75} aria-hidden="true" />
            Fill summary
          </h2>
          <p className="text-faint text-[0.75rem]">Totals by side from the fills below. Side averages are not the position&apos;s entry or exit basis.</p>
        </div>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          <SummaryGroup
            tone="buy"
            label="Bought"
            value={`${quantityText(summary.totalBought)} ${quantityUnitFor(summary.totalBought, quantityUnit)}`}
            average="Average buy price"
            averageValue={summary.averageBuy === null ? <span className="text-faint">No buys</span> : priceText(summary.averageBuy, market)}
          />
          <SummaryGroup
            tone="sell"
            label="Sold"
            value={`${quantityText(summary.totalSold)} ${quantityUnitFor(summary.totalSold, quantityUnit)}`}
            average="Average sell price"
            averageValue={summary.averageSell === null ? <span className="text-faint">No sells</span> : priceText(summary.averageSell, market)}
          />
          <div className={cn(glass.tile, "px-5 py-5 sm:px-6 md:col-span-2 xl:col-span-1")}>
            <p className="text-muted text-small">Fees and result</p>
            <FactList
              className="mt-3"
              facts={[
                {
                  label: fees.knownCount === 0 ? "Fill fees (unavailable)" : fees.state !== "known" || view.costs.totalCosts.state === "unavailable" && view.costs.totalCosts.reason === "partial" ? "Fill fees (partial)" : "Fill fees",
                  hint: fees.state === "known" ? undefined : `${fees.unknownCount} of ${summary.count} fees not provided`,
                  value:
                    fees.knownCount === 0 ? (
                      <span className="text-faint">Unavailable</span>
                    ) : fees.state === "known" ? (
                      formatMoney({ minor: fees.amountMinor, currency })
                    ) : (
                      <>
                        <span className="text-faint">Partly known</span>
                        <span className="block">{formatMoney({ minor: fees.knownSubtotalMinor, currency })} known</span>
                      </>
                    ),
                },
                { label: "Trade total costs", hint: "From the trade's financial record", value: <AmountFigure value={view.costs.totalCosts} /> },
              ]}
            />
            <div className="border-line mt-3 flex items-baseline justify-between gap-6 border-t pt-3">
              <p className="text-muted text-small">{resultLabel}</p>
              <PnlFigure value={view.costs.net} size="panel" />
            </div>
          </div>
        </div>
      </section>

      <TradePanel
        icon={ListOrdered}
        title="Executions"
        description={`Every fill in the order it happened. Times in ${zoneText(timezone, rows[0]?.at)}.${note ? ` ${note}` : ""}`}
        action={
          <Link href={view.editHref} prefetch={false} className={buttonClassName({ variant: "secondary", size: "sm", className: "max-sm:h-11" })}>
            <Pencil className="size-3.5" aria-hidden="true" />
            Edit fills
          </Link>
        }
        bodyClassName="px-0 py-0 sm:px-0"
      >
        <div className="hidden md:block">
          <table className="w-full text-left text-small">
            <caption className="sr-only">Fills for this trade</caption>
            <thead>
              <tr className="border-line border-b">
                <th scope="col" className="label text-faint w-16 py-3 pl-6 font-medium">#</th>
                <th scope="col" className="label text-faint py-3 font-medium">Time</th>
                <th scope="col" className="label text-faint py-3 font-medium">Side</th>
                <th scope="col" className="label text-faint py-3 text-right font-medium">Quantity</th>
                <th scope="col" className="label text-faint py-3 text-right font-medium">Price</th>
                <th scope="col" className={`label text-faint py-3 text-right font-medium ${hasBrokerId ? "" : "pr-6"}`}>Fee</th>
                {hasBrokerId ? <th scope="col" className="label text-faint py-3 pr-6 pl-6 font-medium">Broker ID</th> : null}
              </tr>
            </thead>
            <tbody>
              {rows.map((fill, index) => (
                <tr key={fill.sequence} className="hover:bg-surface-raised/30 transition-colors duration-150">
                  <td className="relative py-3.5 pl-6">
                    {/* A thread through the fills, in order: each one a bead, emerald buys and red sells. */}
                    <span aria-hidden="true" className={cn("bg-line absolute left-[2.0625rem] w-px", index === 0 ? "top-1/2" : "top-0", index === rows.length - 1 ? "bottom-1/2" : "bottom-0")} />
                    <span className={cn("relative flex size-6 items-center justify-center rounded-full text-[0.6875rem] font-semibold tabular-nums", fill.side === "buy" ? "bg-accent/15 text-accent-ink shadow-[0_0_0_1px_color-mix(in_oklab,var(--color-accent)_35%,transparent)]" : "bg-error/15 text-error shadow-[0_0_0_1px_color-mix(in_oklab,var(--color-error)_35%,transparent)]")}>
                      {view.offset + index + 1}
                    </span>
                  </td>
                  <td className="py-3.5 tabular-nums">
                    {multiDay ? <span className="text-faint mr-2">{dayText(localDay(fill.at, timezone))}</span> : null}
                    {timeText(fill.at, timezone)}
                  </td>
                  <td className="py-3.5"><FillSideChip side={fill.side} /></td>
                  <td className="py-3.5 text-right font-medium tabular-nums">{quantityText(fill.quantity)}</td>
                  <td className="py-3.5 text-right font-medium tabular-nums">{priceText(fill.price, market)}</td>
                  <td className={`py-3 text-right ${hasBrokerId ? "" : "pr-6"}`}><Fee feeMinor={fill.feeMinor} currency={currency} /></td>
                  {hasBrokerId ? (
                    <td className="text-faint max-w-40 truncate py-3 pr-6 pl-6 font-mono text-[0.75rem]" title={fill.externalId ?? undefined}>
                      {fill.externalId ?? ""}
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <ul className="divide-line divide-y md:hidden">
          {rows.map((fill, index) => (
            <li key={fill.sequence} className="px-5 py-3.5 sm:px-6">
              <div className="flex items-center justify-between gap-3">
                <p className="flex items-center gap-2 tabular-nums">
                  <span className="text-faint text-small">{view.offset + index + 1}</span>
                  <FillSideChip side={fill.side} />
                  <span>{quantityText(fill.quantity)} @ {priceText(fill.price, market)}</span>
                </p>
                <span className="text-small"><Fee feeMinor={fill.feeMinor} currency={currency} /></span>
              </div>
              <p className="text-faint mt-1 text-small tabular-nums">
                {multiDay ? `${dayText(localDay(fill.at, timezone))} ` : ""}{timeText(fill.at, timezone)}
              </p>
            </li>
          ))}
        </ul>
        {paged ? (
          <nav aria-label="Fill windows" className="border-line flex flex-wrap items-center justify-between gap-3 border-t px-5 py-3 sm:px-6">
            <p className="text-muted text-small tabular-nums">
              Showing {view.offset + 1}-{view.offset + rows.length} of {view.total}
            </p>
            <div className="flex gap-2">
              {view.previousHref ? <Link href={view.previousHref} prefetch={false} scroll={false} className={pagerLink}>Previous fills</Link> : null}
              {view.nextHref ? <Link href={view.nextHref} prefetch={false} scroll={false} className={pagerLink}>Next fills</Link> : null}
            </div>
          </nav>
        ) : null}
      </TradePanel>

    </div>
  );
}
