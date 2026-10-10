import { quantityUnitFor } from "@/lib/trading/execution-language";
import Link from "next/link";
import { ListOrdered, Pencil, SlidersHorizontal } from "lucide-react";

import { buttonClassName } from "@/components/ui/Button";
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

function SummaryGroup({
  label, value, average, averageValue, className,
}: { label: string; value: string; average: string; averageValue: React.ReactNode; className?: string }) {
  return (
    <div className={className}>
      <p className="label text-faint">{label}</p>
      <p className="mt-2 text-[1.125rem] font-medium tabular-nums">{value}</p>
      <div className="border-line mt-4 border-t pt-3">
        <p className="text-muted text-small">{average}</p>
        <p className="mt-0.5 text-small tabular-nums">{averageValue}</p>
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
    <div className="space-y-4 lg:space-y-5">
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
                <th scope="col" className="label text-faint py-3 pl-6 font-medium">#</th>
                <th scope="col" className="label text-faint py-3 font-medium">Time</th>
                <th scope="col" className="label text-faint py-3 font-medium">Side</th>
                <th scope="col" className="label text-faint py-3 text-right font-medium">Quantity</th>
                <th scope="col" className="label text-faint py-3 text-right font-medium">Price</th>
                <th scope="col" className={`label text-faint py-3 text-right font-medium ${hasBrokerId ? "" : "pr-6"}`}>Fee</th>
                {hasBrokerId ? <th scope="col" className="label text-faint py-3 pr-6 pl-6 font-medium">Broker ID</th> : null}
              </tr>
            </thead>
            <tbody className="divide-line divide-y">
              {rows.map((fill, index) => (
                <tr key={fill.sequence}>
                  <td className="text-faint py-3 pl-6 tabular-nums">{view.offset + index + 1}</td>
                  <td className="py-3 tabular-nums">
                    {multiDay ? <span className="text-faint mr-2">{dayText(localDay(fill.at, timezone))}</span> : null}
                    {timeText(fill.at, timezone)}
                  </td>
                  <td className="py-3"><FillSideChip side={fill.side} /></td>
                  <td className="py-3 text-right tabular-nums">{quantityText(fill.quantity)}</td>
                  <td className="py-3 text-right tabular-nums">{priceText(fill.price, market)}</td>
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

      <TradePanel
        icon={SlidersHorizontal}
        title="Fill summary"
        description="Totals by side from the fills above. Side averages are not the position's entry or exit basis."
      >
        <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3 lg:gap-0">
          <SummaryGroup
            label="Bought"
            value={`${quantityText(summary.totalBought)} ${quantityUnitFor(summary.totalBought, quantityUnit)}`}
            average="Average buy price"
            averageValue={summary.averageBuy === null ? <span className="text-faint">No buys</span> : priceText(summary.averageBuy, market)}
            className="md:pr-8"
          />
          <SummaryGroup
            label="Sold"
            value={`${quantityText(summary.totalSold)} ${quantityUnitFor(summary.totalSold, quantityUnit)}`}
            average="Average sell price"
            averageValue={summary.averageSell === null ? <span className="text-faint">No sells</span> : priceText(summary.averageSell, market)}
            className="md:border-line md:border-l md:pl-8 lg:border-r lg:px-8"
          />
          <div className="border-line md:col-span-2 md:border-t md:pt-6 lg:col-span-1 lg:border-t-0 lg:pt-0 lg:pl-8">
            <p className="label text-faint">Fees and result</p>
            <FactList
              className="mt-3"
              facts={[
                {
                  label: "Fill fees",
                  hint: fees.state === "known" ? undefined : `${fees.unknownCount} of ${summary.count} fees not provided`,
                  value:
                    fees.state === "known" ? (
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
              <PnlFigure value={view.costs.net} size="row" />
            </div>
          </div>
        </div>
      </TradePanel>
    </div>
  );
}
