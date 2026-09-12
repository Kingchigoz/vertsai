/**
 * The asset classes Vertsai records.
 *
 * This file is a registry, not a switch statement. Everything that differs between
 * asset classes is declared here as data, so adding one later — crypto, bonds, spread
 * bets — is a new entry plus a new member of the instrument union in the trade model.
 * No table changes, no branching scattered through the UI.
 *
 * Phase 1 needs only identity and labelling. The per-market P&L maths arrives in
 * Phase 2 as an added field on this same spec, which is why the shape is a record
 * rather than a bare string union.
 */
export const MARKETS = [
  "stocks",
  "options",
  "futures",
  "forex",
  "cfds",
  "crypto",
] as const;

export type Market = (typeof MARKETS)[number];

export interface MarketSpec {
  id: Market;
  label: string;
  /** What one unit of size means. Shares and lots are not interchangeable. */
  quantityUnit: string;
  summary: string;
  /**
   * The most decimal places a price may carry.
   *
   * Not cosmetic: it is the difference between accepting a real forex quote and
   * accepting a typo. A stock priced to four decimals is plausible; one priced to
   * twelve is a mis-paste, and catching it at entry is far cheaper than reconciling it
   * later.
   */
  priceScale: number;
  /**
   * The most decimal places a quantity may carry. Zero means whole units only — you
   * cannot hold a third of a futures contract.
   */
  quantityScale: number;
}

export const MARKET_SPECS: Record<Market, MarketSpec> = {
  stocks: {
    id: "stocks",
    label: "Stocks",
    quantityUnit: "shares",
    summary: "Equities, traded in shares.",
    // Sub-penny quoting is real, and fractional shares are now ordinary.
    priceScale: 4,
    quantityScale: 6,
  },
  options: {
    id: "options",
    label: "Options",
    quantityUnit: "contracts",
    summary: "Calls and puts, with a strike and an expiry.",
    priceScale: 4,
    // You cannot hold part of a contract.
    quantityScale: 0,
  },
  futures: {
    id: "futures",
    label: "Futures",
    quantityUnit: "contracts",
    summary: "Contracts with a tick value and a delivery month.",
    // Ticks are fractions of a point, not of a cent: ES moves in 0.25, ZB in 1/32.
    priceScale: 8,
    quantityScale: 0,
  },
  forex: {
    id: "forex",
    label: "Forex",
    quantityUnit: "lots",
    summary: "Currency pairs, traded in lots.",
    // Five decimals is the ordinary quote; some venues carry more.
    priceScale: 8,
    // Micro lots are 0.01.
    quantityScale: 2,
  },
  cfds: {
    id: "cfds",
    label: "CFDs",
    quantityUnit: "units",
    summary: "Contracts for difference on an underlying instrument.",
    priceScale: 6,
    quantityScale: 2,
  },
  crypto: {
    id: "crypto",
    label: "Crypto",
    quantityUnit: "units",
    summary: "Digital assets, often traded in fractional size.",
    priceScale: 12,
    // A satoshi is 1e-8; some tokens carry eighteen decimals.
    quantityScale: 18,
  },
};

/*
 * A market is an instrument class and nothing more. CFDs and crypto are markets you can
 * trade inside a cash account, a funded account or an evaluation — they say nothing
 * about whose money is at risk, which is the sole job of capitalKind. Adding a market
 * must never add a capital kind.
 */

export function isMarket(value: unknown): value is Market {
  return typeof value === "string" && (MARKETS as readonly string[]).includes(value);
}

/** Filters unknown input down to a valid, de-duplicated, canonically ordered list. */
export function normaliseMarkets(input: readonly unknown[]): Market[] {
  const seen = new Set<Market>();
  for (const value of input) if (isMarket(value)) seen.add(value);
  return MARKETS.filter((market) => seen.has(market));
}
