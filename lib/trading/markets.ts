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
}

export const MARKET_SPECS: Record<Market, MarketSpec> = {
  stocks: {
    id: "stocks",
    label: "Stocks",
    quantityUnit: "shares",
    summary: "Equities, traded in shares.",
  },
  options: {
    id: "options",
    label: "Options",
    quantityUnit: "contracts",
    summary: "Calls and puts, with a strike and an expiry.",
  },
  futures: {
    id: "futures",
    label: "Futures",
    quantityUnit: "contracts",
    summary: "Contracts with a tick value and a delivery month.",
  },
  forex: {
    id: "forex",
    label: "Forex",
    quantityUnit: "lots",
    summary: "Currency pairs, traded in lots.",
  },
  cfds: {
    id: "cfds",
    label: "CFDs",
    quantityUnit: "units",
    summary: "Contracts for difference on an underlying instrument.",
  },
  crypto: {
    id: "crypto",
    label: "Crypto",
    quantityUnit: "units",
    summary: "Digital assets, often traded in fractional size.",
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
