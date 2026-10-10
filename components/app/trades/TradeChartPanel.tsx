import type { ReactNode } from "react";
import { ChartCandlestick, ExternalLink, Images } from "lucide-react";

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
}) {
  return (
    <div className="flex flex-col gap-6">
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
        <dl className="border-line text-small mt-4 flex flex-wrap gap-x-8 gap-y-2 border-t pt-4">
          <div className="flex items-baseline gap-2">
            <dt className="text-faint">Entry</dt>
            <dd className="tabular-nums">{instantText(openedAt, timezone)}</dd>
          </div>
          <div className="flex items-baseline gap-2">
            <dt className="text-faint">Exit</dt>
            <dd className="tabular-nums">{closedAt ? instantText(closedAt, timezone) : "Still open"}</dd>
          </div>
          <div className="text-faint">Chart in UTC · trade times in {zoneText(timezone, openedAt)}</div>
        </dl>
      </TradePanel>

      <TradePanel
        icon={Images}
        title={screenshotCount === undefined ? "Screenshots" : `Screenshots (${screenshotCount})`}
        labelledBy="panel-screenshots"
        description="Your own captures and evidence for this trade."
      >
        {screenshots}
      </TradePanel>
    </div>
  );
}
