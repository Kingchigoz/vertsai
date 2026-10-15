import type { ReactNode } from "react";
import { ChartCandlestick, Crosshair, ExternalLink, Images } from "lucide-react";
import { cn } from "@/lib/cn";
import { glass } from "@/components/app/trades/glass";

import { buttonClassName } from "@/components/ui/Button";
import { TradingViewChart } from "@/components/app/trades/TradingViewChart";
import { TradePanel, instantText, zoneText } from "@/components/app/trades/trades-ui";
import { canEmbedTradingViewSymbol, tradingViewHref, type TradingViewSymbolRequest } from "@/lib/trading/tradingview-symbols";

/**
 * The Chart tab: live TradingView market data, then (as its own panel) the trader's own
 * screenshots. The two are deliberately separate: the chart is third-party market data and
 * is never part of the trade record; screenshots are the trader's evidence.
 */
export function TradeChartPanel({
  resolution,
  symbol,
  theme,
  openedAt,
  closedAt,
  timezone,
  screenshots,
  screenshotCount,
  trade,
}: {
  resolution: TradingViewSymbolRequest;
  /** The trade's own recorded symbol, requested without a local listing gate. */
  symbol: string;
  theme: "light" | "dark";
  openedAt: string;
  closedAt: string | null;
  timezone: string;
  screenshots: ReactNode;
  /** Optional count shown beside the Screenshots title. */
  screenshotCount?: number;
  /** The trade's own recorded prices, formatted on the server, for the rail beside the chart. */
  trade?: { direction: "long" | "short"; size: string; entry: string; exit: string | null; held: string | null };
}) {
  const long = trade?.direction !== "short";
  return (
    /* Desktop: the chart takes the width and a rail beside it holds this trade and its evidence. */
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_20rem] 2xl:grid-cols-[minmax(0,1fr)_23rem]">
      <TradePanel
        icon={ChartCandlestick}
        title="Live chart"
        description={canEmbedTradingViewSymbol(resolution) ? `Opens on ${symbol}. You can search any symbol or market in the widget. Its market data is separate from your trade record.` : `${symbol} needs an exchange before it can be embedded. Open in TradingView to choose the intended instrument. Market data is separate from your trade record.`}
      >
        <TradingViewChart resolution={resolution} theme={theme} />
        {resolution.symbol.trim() ? (
          <div className="mt-4">
            <a
              href={tradingViewHref(resolution.symbol)}
              target="_blank"
              rel="noopener noreferrer"
              className={buttonClassName({ variant: "secondary", size: "sm", className: "min-h-11 sm:min-h-8" })}
            >
              Open in TradingView
              <span className="sr-only"> (opens in a new tab)</span>
              <ExternalLink className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
            </a>
          </div>
        ) : null}
        {/* Where to look on the chart: the trade's entry and exit times, as markers. */}
        <dl className="text-small mt-4 flex flex-wrap items-center gap-2">
          <div className="bg-surface-raised/60 inline-flex h-8 items-center gap-2 rounded-full px-3 shadow-[0_0_0_1px_var(--color-line)]">
            <span aria-hidden="true" className={cn("size-2 rounded-full", long ? "bg-accent" : "bg-error")} />
            <dt className="text-faint">Entry</dt>
            <dd className="tabular-nums">{instantText(openedAt, timezone)}</dd>
          </div>
          <div className="bg-surface-raised/60 inline-flex h-8 items-center gap-2 rounded-full px-3 shadow-[0_0_0_1px_var(--color-line)]">
            <span aria-hidden="true" className={cn("size-2 rounded-full", closedAt ? "bg-text" : "border-line-strong border")} />
            <dt className="text-faint">Exit</dt>
            <dd className="tabular-nums">{closedAt ? instantText(closedAt, timezone) : "Still open"}</dd>
          </div>
          <div className="text-faint px-1 text-[0.75rem]">Chart in UTC · trade times in {zoneText(timezone, openedAt)}</div>
        </dl>
      </TradePanel>

      <div className="space-y-5 xl:self-start">
      {trade ? (
        <section aria-labelledby="chart-your-trade" className={cn(glass.tile, "px-5 py-5 sm:px-6")}>
          <h2 id="chart-your-trade" className="text-muted mb-5 flex items-center gap-2.5 text-small font-medium">
            <span aria-hidden="true" className={cn(glass.mono, "text-accent-ink flex size-8 shrink-0 items-center justify-center rounded-[0.625rem]")}>
              <Crosshair className="size-4" strokeWidth={1.75} />
            </span>
            Your trade
          </h2>
          <p className={cn("text-small font-medium", long ? "text-accent-ink" : "text-error")}>{long ? "Long" : "Short"} · {trade.size}</p>
          <dl className="mt-4 grid grid-cols-2 gap-3">
            <div className="bg-bg/30 rounded-xl px-4 py-3.5 shadow-[0_0_0_1px_var(--color-line)]">
              <dt className="text-faint text-[0.75rem] leading-none">Entry</dt>
              <dd className="mt-2 text-[1.125rem] leading-none font-semibold tabular-nums">{trade.entry}</dd>
            </div>
            <div className="bg-bg/30 rounded-xl px-4 py-3.5 shadow-[0_0_0_1px_var(--color-line)]">
              <dt className="text-faint text-[0.75rem] leading-none">Exit</dt>
              <dd className={cn("mt-2 text-[1.125rem] leading-none font-semibold tabular-nums", !trade.exit && "text-faint text-small font-normal")}>{trade.exit ?? "No exits yet"}</dd>
            </div>
          </dl>
          {trade.held ? <p className="text-muted mt-4 text-small">Held {trade.held}</p> : null}
          <p className="text-faint mt-4 text-[0.75rem] leading-snug">Prices from your own fills. The chart beside it is TradingView&apos;s market data.</p>
        </section>
      ) : null}

      <TradePanel
        icon={Images}
        title={screenshotCount === undefined ? "Screenshots" : `Screenshots (${screenshotCount})`}
        labelledBy="panel-screenshots"
        description="Your own captures and evidence for this trade."
      >
        {screenshots}
      </TradePanel>
      </div>
    </div>
  );
}
