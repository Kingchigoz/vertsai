import type { Instrument } from "./instruments.ts";

/** Initial chart request; a local refusal never claims that TradingView failed. */
export interface TradingViewSymbolRequest { symbol: string; unavailable?: "exchange-required" }

// King approved only these exchange identities. This is not a listing catalog.
const CONTINUOUS_FUTURES_EXCHANGES: Readonly<Record<string, string>> = {
  ES: "CME_MINI", NQ: "CME_MINI", CL: "NYMEX", GC: "COMEX",
};
function resolveChartSymbol(symbol: string): TradingViewSymbolRequest {
  // Display roots include 6E, M6E and recorded punctuation. The final digit run is the rank.
  // Match the whole ASCII string; qualified symbols are already explicit.
  const match = /^([A-Za-z0-9][A-Za-z0-9._\/-]*?)([0-9]+)!$/.exec(symbol);
  if (!match || match[0] !== symbol) return { symbol };
  const root = match[1].toUpperCase();
  const exchange = Object.hasOwn(CONTINUOUS_FUTURES_EXCHANGES, root) ? CONTINUOUS_FUTURES_EXCHANGES[root] : undefined;
  return exchange ? { symbol: `${exchange}:${root}${match[2]}!` } : { symbol, unavailable: "exchange-required" };
}

/** Keep recorded identity except the approved exchange qualification of bare continuous futures. */
export function resolveTradingViewSymbol({ symbol }: { symbol: string; instrument: Instrument }): TradingViewSymbolRequest {
  return resolveChartSymbol(symbol);
}

export function canEmbedTradingViewSymbol(request: TradingViewSymbolRequest): boolean {
  return request.unavailable !== "exchange-required" && resolveChartSymbol(request.symbol).unavailable !== "exchange-required";
}

export function tradingViewHref(symbol: string): string {
  return `https://www.tradingview.com/chart/?symbol=${encodeURIComponent(symbol)}`;
}

/** Only documented settings; no private trade/account data crosses the widget boundary. */
export function tradingViewWidgetConfig(request: TradingViewSymbolRequest, theme: "light" | "dark") {
  if (!canEmbedTradingViewSymbol(request)) throw new Error("An exchange-qualified symbol is required for this continuous future.");
  const initial = resolveChartSymbol(request.symbol);
  return {
    autosize: true, symbol: initial.symbol, interval: "D", timezone: "Etc/UTC",
    theme, style: "1", locale: "en", allow_symbol_change: true,
    save_image: false, hide_side_toolbar: false, support_host: "https://www.tradingview.com",
  };
}
