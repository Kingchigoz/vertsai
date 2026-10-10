# Trades summary bands: historical proposal and implementation status

Status: **implemented under the approved [Trades summary contract](trades-summary-contract.md)**. CLAUDE wrote the original presentation proposal on 2026-10-08; sections 1–6 below retain that historical proposal, including its tentative DTO and decisions. They are not the current API or implementation authority. The approved contract supersedes those proposals, including the newest-1,000 partial-scope idea, payload and time-series bounds, and financial knowledge states. Section 7 records the current implementation.

The implemented reader summarizes a complete admitted scope. A scope above the approved resource limits receives an unavailable result without partial-history metrics. No figure is derived from the displayed list page.

Governing rule (unchanged from `docs/trades-rebuild-contract.md`): Vertsai computes, the UI formats. No summary figure is derived in React, no filtered trade set is fetched to the browser, no live valuation exists, no R-multiple, and money of different currencies or capital kinds is never combined.

## 1. Where the bands appear

| View | Band | Reference |
| --- | --- | --- |
| Open Positions (`view=open`) | Three panels below the table and pager | `open.png` bottom row |
| Closed Positions (`view=closed`) | Three panels below the table and pager | `Closed.png` bottom row |
| Trade Log | No band | `Trade.png` has none |

Layout: three panels in one row at laptop width and up (roughly 5 / 4 / 3 of 12 columns), two plus one at tablet, stacked on phones. Each panel uses the existing `TradePanel` header (icon, title, one-line purpose).

## 2. Scope and bounds (both bands)

1. **Same filter as the table.** The summary uses the exact validated `TradesListContext` the table uses (view-forced status, account, capital, market, from, to) through the shared filtered query builder. It ignores `sort`, `size`, `after` and `before`: paging the table must not change the summary.
2. **Bounded.** Proposed: at most 1,000 matching trades (the Playbook `SETUP_STATS_CAP` precedent), newest first by `(tradingDay, id)`. When more match, the DTO says so and the UI prints "Based on the newest 1,000 of N matching trades." Astra decides the cap, or whether a deployed aggregation makes it unnecessary.
3. **Grouped, never blended.** All money is reported per **group = (currency, capitalKind)**. With one group the UI shows it directly. With several, the UI shows a small group switcher (for example `USD · Personal`, `CAD · Personal`, `USD · Funded`). Counts that carry no money (positions by symbol or by setup) may span groups.
4. **Independent loading.** It is streamed like the matching count: the table and pager never wait for it, and a summary failure never breaks paging.
5. **Payload.** Target 16 KiB or less. Labels are strings, money is `TradeMoneyView`-style (`known` with safe integer `amountMinor`, currency and basis, or `unavailable` with a reason), and ratios are numbers or null.
6. **Ownership and security.** UID comes from the session and the account filter is revalidated, exactly as for the list and count. There is no per-row screenshot or journal access.
7. **Invalidation.** Same as the count: recomputed per request, with no long-lived cache unless it is keyed by UID, every filter and the mutation generation.

## 3. Open Positions summary (recorded facts only, no quote provider)

No current price, market value, day change, unrealized P&L or unrealized percentage, now or later, without a separately approved quote contract.

| Panel | Purpose | Data needed |
| --- | --- | --- |
| **Open positions by symbol** (replaces the reference's value-weighted donut) | What is open, weighted by **count**, never by value | `bySymbol: { symbol, market, positions, share }[]`, top 6 by positions, then `other: { symbols, positions }`. `share` = positions ÷ total open positions, computed on the server. |
| **Recorded position facts** (replaces the reference's "Unrealized P&L" chart) | What Vertsai honestly knows about open risk | Per group: `positions`, `long`, `short`, `partiallyClosed` (remaining < opened), `realizedToDate` (money from recorded closing fills, known or unavailable with known/unknown counts), `oldestOpenedAt` (ISO) with that trade's `detailHref`. **Astra decision:** whether `entryNotional` (Σ remaining × entry basis × multiplier, labelled "Recorded entry notional", explicitly not market value) is permitted. The UI will not show it unless approved. |
| **Open positions by setup** | Which setups the open book is filed under | `bySetup: { name (historical revision name), positions, share }[]`, top 5, plus `noSetup: positions`. |

## 4. Closed Positions summary (deterministic historical statistics)

Every statistic below is per group, computed on the server with existing domain helpers where they exist (`winRate` and outcome coverage in `lib/trading/performance.ts` and `financial-coverage.ts`; `setupPerformance` in `lib/trading/playbook-stats.ts`). Astra decides which are approved and their exact definitions.

| Panel | Data needed (per group) |
| --- | --- |
| **Closed positions performance** | `closedTrades`; `wins`, `losses`, `breakeven`, `unknownOutcome` (net unavailable); `winRate`: number or null, defined as wins ÷ (wins + losses) with breakeven excluded (Astra to confirm); `netPnl` (money, known only when every included trade's net is known, otherwise unavailable with known/unknown counts, and group-only amounts handled per contract §B); `averageWin` and `averageLoss` (money or unavailable); `profitFactor` (number or null when there are no losses or coverage is incomplete); `expectancy` (money per known trade, **only if Astra approves**). No R, average R or anything stop-based. |
| **P&L over time** | `series: { bucket: "day" \| "week" \| "month"; points: { label, start (trading day), net: money, cumulative: money, complete: boolean }[] }`, bucketed by **closing trading day** in the account's own day definition. Proposed granularity: day when the span is 62 days or less, week up to 1 year, month beyond. At most 120 points. A point whose amounts are partly unknown has `complete: false`; the UI draws it hollow and the line does not pretend it is exact. Cumulative is computed on the server. |
| **Top setups (closed)** | `bySetup: { name (historical revision name), trades, share, winRate (number \| null), net: money }[]`, top 5 by trades, plus `noSetup`. Reuses `setupPerformance` semantics per group. |

## 5. Proposed DTO shape (for Astra to amend, not authoritative)

```ts
type SummaryMoney =
  | { state: "known"; amountMinor: number; currency: string; basis: string }
  | { state: "unavailable"; currency: string; reason: string; knownTrades: number; unknownTrades: number };

interface TradesSummaryScope {
  includedTrades: number;      // trades actually summarised
  matchingTrades: number | null; // null when the count is unavailable
  capped: boolean;             // true when included < matching because of the bound
}

interface SummaryGroup { key: string; currency: string; capitalKind: "cash" | "funded" | "evaluation"; label: string }

interface OpenPositionsSummaryView {
  kind: "open";
  scope: TradesSummaryScope;
  bySymbol: { symbol: string; market: string; positions: number; share: number }[];
  otherSymbols: { symbols: number; positions: number } | null;
  bySetup: { name: string; positions: number; share: number }[];
  noSetupPositions: number;
  groups: (SummaryGroup & {
    positions: number; long: number; short: number; partiallyClosed: number;
    realizedToDate: SummaryMoney;
    oldestOpen: { openedAt: string; symbol: string; detailHref: string } | null;
  })[];
}

interface ClosedPositionsSummaryView {
  kind: "closed";
  scope: TradesSummaryScope;
  groups: (SummaryGroup & {
    closedTrades: number; wins: number; losses: number; breakeven: number; unknownOutcome: number;
    winRate: number | null; netPnl: SummaryMoney; averageWin: SummaryMoney; averageLoss: SummaryMoney;
    profitFactor: number | null; expectancy?: SummaryMoney;
    series: { bucket: "day" | "week" | "month"; points: { label: string; start: string; net: SummaryMoney; cumulative: SummaryMoney; complete: boolean }[] };
    bySetup: { name: string; trades: number; share: number; winRate: number | null; net: SummaryMoney }[];
    noSetupTrades: number;
  })[];
}

type TradesSummaryResult =
  | { state: "ready"; summary: OpenPositionsSummaryView | ClosedPositionsSummaryView }
  | { state: "unavailable"; message: string; retryable: boolean };
```

`detailHref` values are built on the server with the same `tradeDetailHref(..., returnTo)` as rows, so opening the oldest open position keeps list context.

## 6. UI states the DTO must support

| State | UI |
| --- | --- |
| Loading | Panel headers plus geometry-matched placeholders. Never a spinner wall. |
| Ready, one group | Figures shown directly. |
| Ready, several groups | Group switcher above the band; nothing summed across groups. |
| Partial coverage | Figures with a coverage note ("12 of 14 results known"); unknown amounts are never shown as zero. |
| Capped | "Based on the newest 1,000 of N matching trades." |
| Empty (no matching trades) | The band is hidden, and the table's own empty state explains why. |
| Unavailable | A calm message in the band with a working Retry; the table is unaffected. |

## 7. Current implementation

`app/app/trades/page.tsx` renders an independent Suspense boundary for the Open and Closed summaries; Trade Log has no summary query or band. `components/app/trades/TradesSummaryData.tsx` obtains the session-owned server result through `getTradesSummary` in `lib/firestore/trades-summary.ts`. That reader validates the same financial filter scope, admits one complete bounded query snapshot, hydrates verified records, resolves bounded frozen setup labels and uses `lib/trading/trades-summary.ts` for aggregation. Sorting and paging do not change financial membership; links preserve the originating canonical list URL.

`components/app/trades/TradesSummaryBand.tsx` accepts the approved `TradesSummaryResult`. An absent result renders geometry-matched loading placeholders. A ready result renders `TradesSummaryOpen` or `TradesSummaryClosed`; an empty complete scope hides the band. Unavailable results show the reason and a Retry link only when retryable, leaving table paging independent. Currency and capital groups remain separate; unavailable individual amounts are not zero, and recorded market facts never become live valuation.

The existing implementation formats the approved server facts and coverage states. The closed summary's “Average net per trade” is the contract's recorded-net expectancy, not a new metric definition or a promise to implement the tentative DTO above. The approved contract governs exact fields, arithmetic, coverage and limits. The browser receives no full filtered trade set, performs no summary aggregation and extracts no TradingView quotes.
