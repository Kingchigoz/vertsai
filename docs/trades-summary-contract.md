# Trades summary contract amendment

Status: **Astra architecture contract, ready for SOL 6.1 High implementation.** This is not an implementation approval. The original `docs/trades-rebuild-contract.md` remains authoritative except for the narrow additions specified here. `docs/trades-summary-ui-requirements.md` is a proposal; this amendment settles its open decisions. No Claude polish, Git mutation, deployment, importer change, or accounting rewrite is authorized.

Baseline: `/private/tmp/vertsai-trades-summary-baseline-596mmqjc/baseline.json`, captured 2026-10-09 03:03:53 UTC, HEAD `ffa03c9c743e2684e603d157f5d20ebdfe94a7ad`, 512 staged paths, 57 unstaged paths, 1,004 untracked paths. Preserve the entire captured state, including Claude's current presentation. Implementation and review compare against this fresh baseline, not an earlier core-only snapshot.

## A. Open Positions

Approve recorded facts only: total positions, long/short counts, partially closed count, fill count, symbol/market count distribution, frozen-setup-revision count distribution, and per currency/capital group recorded gross realized-to-date and recorded total costs. Approve oldest opening instant and its server-built detail link. Never label the open gross aggregate as net P&L or final outcome.

The authoritative sources are verified `Trade.status`, `direction`, `executions.length`, `quantity`, `remainingQuantity`, `openedAt`, `symbol`, `market`, `setup`, `currency`, and `capitalKind`. A partial close is exact `remainingQuantity < quantity` on a verified open record, compared with domain decimal arithmetic, not floating-point conversion. Count every stored trade once; do not merge trades by symbol/account or count fills as trades.

Gross uses `financial.computedGross` when present, otherwise verified legacy `grossPnlMinor` with calculated basis. Costs use `financial.totalCost` when present, otherwise verified legacy `feesTotalMinor` with calculated basis. Do not derive either by subtraction. No group amount is assigned to an individual trade.

**Reject entry notional in this amendment.** It adds a valuation-like metric without an existing product requirement and can mislead across scaling/basis changes. Do not sum quantities across instruments. Current price, unrealized P&L/percentage, market value, day change, quote extraction, TradingView data reuse and R-multiple remain forbidden.

## B. Closed Positions

Approve per currency/capital group: closed trade count; known wins, known losses, known breakeven and unknown outcome counts; complete-coverage win rate; net P&L with knowledge state; average win, average loss and expectancy; profit factor; bounded closing-day net/cumulative series; and top frozen setup revisions.

Use verified effective individual net: `financial.effectiveNet` when present, otherwise legacy `netPnlMinor` with the existing `pnlSource` basis. The financial reader already guarantees compatible stored compatibility fields. Never accept a raw Firestore sum as the financial authority.

Reuse `tradeOutcomeCoverage` and `winRate`. Win rate is wins / (wins + losses), breakeven excluded. If any individual outcome is unknown, return unavailable for the scope-wide rate; do not silently show a known-subset rate. Wins/losses/breakeven remain counts of known outcomes and carry the unknown count alongside them.

For completely known, compatible closed records, reuse `setupPerformance` for net, `avgWinMinor`, `avgLossMinor`, `avgTradeMinor` and `profitFactor`. Invoke it only after grouping by both currency and capital kind and checking safe integer subtotals. Its per-currency grouping alone is insufficient. Expectancy means average recorded net per closed trade, including breakeven, and equals its `avgTradeMinor`; label it “Average net per trade” for clarity. Preserve the helper's `Math.round` whole-minor-unit rounding, including negative half cases; do not introduce a competing mean convention. Average loss remains negative. Average win/loss with no qualifying outcomes is unavailable, not zero. Profit factor reuses the existing helper's distinct available/no-losses/no-trades/unavailable states; no infinity.

Do not use `setupPerformance.curve` as a browser payload. Time series is a separate bounded aggregation of verified individual net by recorded **closing trading day** (`tradingDay` for closed trades), never UTC close date or browser timezone.

## C. Complete filtered scope

The summary receives the same validated canonical `TradesListContext` used by the list after its existing safe account normalization. It calls the same `tradesViewQuery` and `filteredQuery`. View forces open/closed. Account, capital, market, inclusive from/to days intersect exactly as in the list. Archived owned accounts remain readable. Contradictory account/capital scopes are empty. Invalid date ranges do not run a summary. Log has no summary or summary query.

Summary financial membership ignores sort, size, after and before. Preserve the originating canonical list URL separately for links and Retry; changing paging may change the return link but cannot change any summary fact. No summary may be derived from list rows.

**A ready result always represents every matching trade at the summary query snapshot.** Reject the proposal to summarize the newest 1,000. A resource cap returns `unavailable` with no metrics, chart points, shares or partial-history totals. The existing Playbook precedent also refuses statistics over a capped history. This implementation is an on-demand complete-scope bounded reader, not a new persistent rollup system.

The summary and table are independent reads, as the count already is; concurrent mutation can change membership between those snapshots. Publish `asOf` from the latest admitted document read time in the completed summary query. It is not the terminal query metadata read time, which the public document stream does not expose. Do not claim transaction-wide consistency with the table or count. A single strongly consistent summary query, not independently paged reads, supplies all summary membership.

## D. Currency and capital

Group key is `${currency}:${capitalKind}`, using existing `CapitalKind` (`cash`, `funded`, `evaluation`) and validated currency. One group is shown directly. Multiple accounts may contribute together only when both currency and capital kind agree; group metadata includes the distinct account count. This is aggregate recorded performance, not an account balance, earnings, buying power or prop equity.

Never add currencies or capital kinds together. Mixed groups return separate groups. Global symbol/setup/side counts are allowed because they do not add money. No global monetary total, currency conversion, implicit default dollar, or combining funded and evaluation results. Group order is currency ascending then capital-kind string ascending using deterministic code-point ordering.

## E. Financial knowledge and arithmetic

`known`: all relevant individual facts are known and arithmetic is safe. `partial`: some individual facts are known and some unavailable; `amountMinor` is null, `knownSubtotalMinor` is the explicitly identified known-only subtotal. `unavailable`: no facts are known, arithmetic exceeds safe integers, or the metric denominator/coverage is unavailable. Unknown is never zero. Empty monetary populations use unavailable/no-trades; the empty summary itself has no groups.

Aggregate basis preserves counts by `historical`, `calculated`, `source-reported`, `user-confirmed`; it must not relabel reported results as calculated. Preserve unavailable reason counts from the domain (including group-only, unresolved, invalidated, partial, not-provided). A group-only amount remains unknown individual money even if all group members appear. This deliberately conservative slice does not read/allocate financial groups or add them into individual trade totals, outcomes, setup stats or time points.

All sums use checked safe-integer arithmetic (BigInt internally is permitted, never serialized). Unsafe sums yield metric unavailable/unsafe-total with null amounts, never wrap, Infinity or NaN. Ratios must be finite. Complete coverage does not imply safe arithmetic. Average and profit-factor metrics require complete individual coverage; they never report the known-subset statistic. For counts, `knownTrades + unknownTrades = totalTrades`.

## F. Exact presentation DTOs

Implement these named exports in `lib/trading/trades-summary.ts`. Import existing `CapitalKind`, `Market` and `ProfitFactor` types. No arbitrary raw-trade properties may be added to these outputs.

```ts
type SummaryKnowledge = "known" | "partial" | "unavailable";
type SummaryBasis = "historical" | "calculated" | "source-reported" | "user-confirmed";
interface SummaryCoverage {
  state: SummaryKnowledge;
  totalTrades: number;
  knownTrades: number;
  unknownTrades: number;
  reasons: { reason: string; trades: number }[];
  bases: { basis: SummaryBasis; trades: number }[];
}
interface SummaryMoney {
  state: SummaryKnowledge;
  amountMinor: number | null;
  knownSubtotalMinor: number | null;
  currency: string;
  basis: "recorded-individual";
  coverage: SummaryCoverage;
  reason: string | null;
}
interface SummaryRatio {
  state: "known" | "unavailable";
  value: number | null;
  numerator: number;
  denominator: number;
  reason: "unknown-outcomes" | "no-decided-trades" | null;
}
interface SummaryAverage {
  state: "known" | "unavailable";
  amountMinor: number | null;
  currency: string;
  denominator: number;
  reason: "unknown-outcomes" | "no-qualifying-trades" | "unsafe-total" | null;
}
interface TradesSummaryScope {
  view: "open" | "closed";
  account: string | null;
  capital: CapitalKind | null;
  market: Market | null;
  from: string | null;
  to: string | null;
  status: "open" | "closed";
  includedTrades: number;
  matchingTrades: number;
  complete: true;
  asOf: string | null; // latest admitted document readTime as ISO; null only for an empty stream
}
interface SummaryGroup {
  key: string;
  currency: string;
  capitalKind: CapitalKind;
  label: string;
  accountCount: number;
}
interface SetupDistributionItem {
  key: string; // setup ID + frozen revision, never display-name identity
  setupId: string;
  revision: number;
  name: string; // frozen name or explicit "Setup revision unavailable"
  labelState: "known" | "unavailable";
  trades: number;
  share: number;
}
interface SetupDistribution {
  items: SetupDistributionItem[];
  other: { revisions: number; trades: number; share: number };
  noSetup: { trades: number; share: number };
}
interface OpenPositionsSummaryView {
  kind: "open";
  scope: TradesSummaryScope;
  positions: number;
  long: number;
  short: number;
  partiallyClosed: number;
  fills: number;
  bySymbol: { symbol: string; market: Market; positions: number; share: number }[];
  otherSymbols: { symbols: number; positions: number; share: number };
  bySetup: SetupDistribution;
  groups: (SummaryGroup & {
    positions: number;
    long: number;
    short: number;
    partiallyClosed: number;
    fills: number;
    realizedGrossToDate: SummaryMoney;
    recordedCosts: SummaryMoney;
    oldestOpen: { openedAt: string; symbol: string; detailHref: string };
  })[];
}
interface SummarySeriesPoint {
  start: string; // inclusive account trading-day label
  end: string; // inclusive account trading-day label
  label: string;
  trades: number;
  knownTrades: number;
  unknownTrades: number;
  state: SummaryKnowledge;
  netMinor: number | null;
  knownSubtotalMinor: number | null;
  cumulativeMinor: number | null;
  cumulativeState: SummaryKnowledge;
  reason: string | null;
}
interface ClosedPositionsSummaryView {
  kind: "closed";
  scope: TradesSummaryScope;
  closedTrades: number;
  groups: (SummaryGroup & {
    closedTrades: number;
    wins: number;
    losses: number;
    breakeven: number;
    unknownOutcome: number;
    outcomeCoverage: SummaryCoverage;
    winRate: SummaryRatio;
    netPnl: SummaryMoney;
    averageWin: SummaryAverage;
    averageLoss: SummaryAverage;
    expectancy: SummaryAverage;
    profitFactor: ProfitFactor;
    series: {
      basis: "recorded-individual-net";
      currency: string;
      capitalKind: CapitalKind;
      bucket: "day" | "month" | "year" | "year-block";
      bucketYears: number;
      points: SummarySeriesPoint[];
    };
    bySetup: {
      items: (SetupDistributionItem & { winRate: SummaryRatio; net: SummaryMoney })[];
      other: { revisions: number; trades: number; share: number };
      noSetup: { trades: number; share: number };
    };
  })[];
}
type TradesSummaryResult =
  | { state: "ready"; summary: OpenPositionsSummaryView | ClosedPositionsSummaryView }
  | {
      state: "unavailable";
      reason: "scope-too-large" | "resource-limit" | "index-unavailable" | "read-unavailable" | "payload-limit";
      message: string;
      retryable: boolean;
      retryHref: string;
      maxTrades: 1000;
    };
```

All fields are required; null is explicit. `SummaryMoney.coverage.state` describes financial knowledge, while outer state also considers arithmetic; unsafe total can therefore have known coverage and unavailable money. For known money, both amount fields equal the full sum. For wholly unknown money both are null, never zero. For partial money only the known subtotal is numeric. `SummaryAverage.denominator` is the qualifying known count even when unknown coverage makes the result unavailable; client must not divide. Outcome coverage applies to every trade in that group. Basis/reason arrays are sorted by code-point key and contain positive counts only.

Symbol identity is `(market, symbol)`; take top six by count descending then market/symbol code-point ascending. `otherSymbols.symbols` counts omitted identities. Setup identity is `(setupId, revision)`; take top five by count descending then setup ID and numeric revision ascending. Never merge different revisions or setups with identical names. Shares always divide by the complete relevant scope (global open scope or closed group); no-setup trades participate in the denominator. Other/no-setup fields are always present, with zero counts/shares when empty. Zero-total empty scopes have no items/groups and zero shares.

Resolve frozen labels only for returned setup entries, deduplicated across groups (at most 40 distinct revision reads with eight groups). Missing revision uses the explicit unavailable label and preserves ID/revision; it is not “No setup”. Malformed revisions propagate as integrity errors. Do not fetch current setups for summary distributions.

Time series has at most **24 points per group**, chronologically ascending. Choose day if the inclusive day span is <=24; otherwise month if inclusive calendar month span <=24; otherwise year if inclusive year span <=24; otherwise year-block with `bucketYears = ceil(inclusiveYearSpan / 24)`, anchored at the minimum observed year. Day/month/year bucketYears is 1. Emit occupied buckets only, never synthetic zero days. Bucket boundaries cover complete calendar buckets (day is one day); the scope still defines the filtered contribution. Year-block final end is capped at year 9999. Labels are deterministic ISO day, YYYY-MM, YYYY, or YYYY–YYYY. Use calendar arithmetic on validated day strings, not locale time conversion.

Each point net is known only if every individual net in the bucket is known and safe; otherwise null with coverage and known subtotal. Cumulative is the sum from the first filtered bucket through this bucket, not account lifetime equity. It stays null after the first unknown bucket; later known buckets do not restore complete cumulative knowledge. Its state follows knowledge of the full prefix. Safe-integer overflow makes the affected amount unavailable, not partial. All point money uses the series currency/capital/basis; no per-point implicit currency. Series share no raw IDs or executions.

## G. Server aggregation/query strategy

Add server-only `lib/firestore/trades-summary.ts`, exporting `getTradesSummary(uid, context): Promise<TradesSummaryResult>`. UID is supplied only by authenticated route code. It validates the canonical scope and refuses a foreign/missing requested account rather than silently widening this repository operation; the route has already normalized its list account, so ordinary UI remains consistent. Ignore cursor IDs entirely for summary membership.

1. Log is not a valid repository request; return/throw a programmer error before any query. Validate range/context and owned account.
2. Use `filteredQuery(uid, tradesViewQuery(context))` with ascending tradingDay/document ID ordering. Run a **bounded count preflight with limit(1001)**. A result >1000 returns scope-too-large before reading any trade bodies. This is an admission probe, not a displayed matching count. Failure of this admission read must not cause a fallback unbounded body read.
3. Stream one query snapshot with `limit(1001)`; do not perform sequential paged queries or reset enrichment budgets per batch. Stop consuming and destroy the public result stream on overflow/byte/execution budget, release retained document references, and return unavailable. This cancels application consumption, not a guaranteed backend RPC cancellation (see below). Do not hydrate the sentinel or a rejected oversized scope. Count disagreement from concurrent mutation is resolved by the complete streamed snapshot, not the earlier admission probe; a stream <=1000 that completes is the scope truth. `includedTrades === matchingTrades === snapshot size`.
4. For an admitted complete snapshot, call the existing `hydrate(uid, docs)` **once**. This validates account/currency/capital/day and replays enrichment proofs with one request-wide join budget. Do not decode/project raw snapshots as a shortcut or change importer readers. Perform all aggregate work server-side, resolve only top setup labels, and enforce serialized budget before returning.
5. Never read screenshots, journals, import source/evidence displays, full setup histories, or unrelated accounts for summary presentation. No persistent cache, materialization or mutation hooks in this slice.

The stream reader must settle on end/error/premature close, destroy the public stream on budget exit, and preserve the latest admitted document readTime as `asOf` for nonempty streams. A premature close without successful end is not a complete snapshot. Empty successful streams expose no document readTime through the public stream API: their asOf is null and the empty band is hidden. The terminal `QuerySnapshot.readTime` available through `.get()` is not exposed by this public document stream and must not be claimed. Do not invent an as-of from the preflight count or local clock. Stopping application consumption is required, not merely dropping a returned array after an unrestricted read.

**Installed SDK qualification:** inspected `node_modules/@google-cloud/firestore/build/src/reference/query-util.js` and `query-options.js`. Public `Query.stream()` returns a Transform fed by a separate response stream; destroying that public Transform does not explicitly destroy its upstream response stream or backend RPC. Therefore this contract requires prompt application settlement, public stream destruction and release of collected documents, but makes **no guarantee of server-side cancellation, bounded wire bytes at 16 MiB, or immediate cessation of billing/SDK work**. The public query limit is the durable result-cardinality bound; preflight avoids the body query entirely for oversized scopes. Do not access private `_stream`, `_queryOptions`, backend handles, patched SDK code or process-wide `Firestore.terminate()` to emulate request cancellation.

**Independent audit correction SUM-P1-01:** the installed `RunQueryRequest` proto defaults to strong consistency. `RunQueryResponse` explicitly permits monotonically increasing document `read_time`, guaranteeing previous returned documents have not changed through the newer time (`build/protos/google/firestore/v1/firestore.proto`, lines 581–599 and 621–629). Therefore equality is not required. Compare public `Timestamp.seconds`, then `Timestamp.nanoseconds`, exactly: accept equal or increasing values; reject a decrease or missing timestamp. Do not compare millisecond-truncated `toDate()` values for this guard. Update `asOf` from each admitted document using its ISO conversion, so the final value identifies the latest admitted document time. Only successful stream end plus no overflow establishes complete membership; observing a valid timestamp does not establish completion or authorize raw projection.

The installed `QueryOptions` defaults `requireConsistency=true`; cursor retries in `QueryUtil._stream` use the last received document's readTime as the snapshot selector and retain the remaining limit. Keep this standard strongly consistent public-query path and its default consistency-preserving retries. A valid increase within the initial query does not invalidate this guarantee; no independent client-side paging, weaker consistency, private SDK mutation or reduction of hydration/proof validation is authorized. This correction supersedes the initial amendment's mistaken equality requirement; all other bounds remain unchanged.

Existing aggregation infrastructure was considered: `accountPerformanceTotals`/`accountTotalsFor` in the verified trade repository aggregate lifetime single-account results, with financial mutation-token guards and possible complete financial-group contributions; `accountGrossPnl` and `accountSetupPnl` aggregate account-scoped net fields, also with token checks. These do not implement this exact open/closed + market + day + capital intersection, frozen-revision distributions, proof replay or individual-only series knowledge. Reusing those query results would silently broaden scope or alter group attribution. Keep these sources read-only, reuse their pure stats helpers where specified, and leave any new persistent filtered rollup/proof-verification scheme to a separate architecture request. The list's independent complete matching count remains useful and unchanged when summary admission refuses a large scope.

## H. Performance and failure isolation

Hard limits: 1,000 admitted trade documents; 1,001 streamed documents including sentinel; 16 MiB accumulated JSON document bytes before hydration; 20,000 total execution entries before hydration; eight currency/capital groups; 24 points/group; six symbol items; five setup items/group; 40 deduplicated frozen revision reads; 64 KiB UTF-8 serialized result. Label text is limited to 160 Unicode code points with ellipsis for display only; IDs remain unchanged. More groups or excessive payload returns unavailable without dropping groups/trades.

The 16 MiB admission check can temporarily inspect one additional document before rejecting; the retained admitted document set stays bounded, while SDK buffering and network transfer are separate. The logical query returns at most 1,001 documents even if early public-stream destruction does not cancel upstream work. At Firestore's 1 MiB document ceiling that is about 1 GiB of possible document payload, excluding protocol/retry overhead, **not a guaranteed transport-byte maximum**. Thus normal preflight and prompt application budget exit are material, while neither may be advertised as an early backend read/billing cancellation. A scope with 8,000+ matching trades performs one capped aggregation probe and **zero summary trade-body/related reads**; a large overall account history narrowed to <=1000 matches can produce a complete summary. This limitation must be reported to the user and Claude; no claim that all 8,000-record financial summaries are available.

After hydration, distinct account reads are <=1000 with existing request-local deduplication. Enrichment stays at existing caps: 256 receipts, 2,000,000 proof bytes, ancestry 8, batches 16 and concurrency no greater than 2; at most 256 root plus 4 shard/sentinel documents each under the current reader. A typed enrichment-resource-limit becomes summary resource-limit; enrichment-proof-invalid, malformed trade/setup/account and unexpected errors propagate to the server error boundary. Do not broadly catch hydration exceptions. Typed query-index failure becomes index-unavailable; recognized transport unavailable/deadline-exceeded failures may become read-unavailable. Permission/authentication failures and all other failed-preconditions propagate.

Pure aggregate CPU/memory is O(N log N + E), bounded above by admitted trades/executions, plus existing proof-validation costs. Do not fan out 1000 setup/account promises or individual `getTrade` requests. Resolve revision labels with concurrency <=4.

Summary work must not be awaited by list rows, count or paging. Wire a separate Suspense result into a `summary?: ReactNode` slot passed through `TradeListController` and `TradesListView`. Preserve Claude's exact summary frames as the fallback/placeholder. Add a server `TradesSummaryData` wrapper that obtains the DTO and passes it to the existing band as an optional typed `result` prop. In this technical phase the band may render a concise server-supplied scope/availability line and Retry for unavailable; preserve panel hierarchy/classes/icons and reserve the actual figures/charts for Claude. Do not dump JSON into the page. A ready empty summary hides the band. A stale empty page must not erase a nonempty full-scope summary: slot visibility is controlled by summary result, not `rows.length`.

## I. Exact Firestore indexes

Inspected current `firestore.indexes.json`: **47 composite entries, 22 field overrides**. All **30** required Trades composites already exist. **No index-file changes are approved/needed in this amendment.** Local definitions do not prove deployment; required dev indexes remain reported undeployed and no deploy is authorized.

Let A=accountId, C=capitalKind, M=market, S=status. For each nonempty equality subset below, fields appear in A,C,M,S order, each ASCENDING; append `tradingDay` once ASCENDING and once DESCENDING:

| Size | Equality subsets (each needs both day directions) |
| --- | --- |
| 1 | A, C, M, S |
| 2 | AC, AM, AS, CM, CS, MS |
| 3 | ACM, ACS, AMS, CMS |
| 4 | ACMS |

The explicit document-ID order matches the day direction, satisfied by Firestore's implicit `__name__` suffix in that direction. The empty equality subset uses the ordinary day index in both directions. Inclusive day range doesn't introduce another field. Neighbours and backwards paging require both directions even if a screen is sorted newest. Open/Closed summary uses the same matrix with S always present, ascending only, no novel index. The capped count admission uses the same ordered filtered query.

Unrelated composites are trades symbol/day, importId/day, setup.setupId/day, accountId/market (without day), accountId/netPnlMinor, accountId/setup.setupId, accountId/setup.setupId/netPnlMinor; calendarEvents/accountId/date, calendarNotes/accountId/date; days/generation/tradingDay; imports/accountId/state/startedAt, imports/accountId/startedAt/__name__; importSessions/accountId/createdAt; _importWorkerQueue/runnable/dueAt/__name__; _importSourceCleanup/state/dueAt/__name__; importFinancialGroups/accountId/state and accountId/accountingDay/state. In particular preserve importer additions and every field override byte-for-byte. No default-project Firebase CLI operation, no dev deploy, no production deploy.

## J. Security and ownership

Only `getSessionUser()` determines UID at the route. No summary server action accepts UID, raw financial values, a client trade array, foreign account, or unvalidated query definition. Queries live under users/{uid}/trades; every returned admitted record goes through `hydrate`. Reject foreign/missing account requests without performing an all-account summary. Keep all existing account association, retained proof replay, financial knowledge and day validation. A missing/deleted setup revision is explicit label unavailability; corrupt setup data is an error. No raw trade bodies, executions, receipt graphs, group evidence, UID or private notes enter the summary DTO/browser.

## K. Detail-route fallback verdict: MODIFY

The current detail route already catches only `TradesQueryUnavailable`, which is the correct route boundary. Keep that narrow catch and current unavailable-neighbour presentation. Modify its producer: current `queryGet` treats **every** gRPC 9 / failed-precondition as an index failure, which is too broad.

Export a pure `isTradesIndexUnavailable(error)` classifier from `lib/firestore/trades-view.ts` (or a small colocated exported helper). Require both code 9 or `failed-precondition` and a message/details string matching Firestore's expected query-index-required or index-building/not-ready diagnostic. Permit the known forms “query requires an index”, “requires a composite index”, and “index … is [not ready / currently building / building]”. Matching must explicitly mention query/index, not merely “precondition”, “failed” or “unavailable”. Do not classify arbitrary code 9, missing code, permissions, corruption or integrity exceptions. Preserve the original error as cause on the typed wrapper.

Only the actual Firestore query await is inside this mapper; account validation, anchor/current/neighbor hydration and enriched proof validation stay outside. Expected index failure disables neighbours with explicit unavailability. Unexpected, security and integrity failures propagate. Do not turn them into matched endpoints or “no more trades”. Tests exercise the route catch as well as classifier and repository behavior.

## L. Setup navigation/revision verdict: RESTORE

The original contract preserves linked frozen revision and historical Playbook relationship; disappearing navigation is not an intended product removal. Add the minimal separate field to `TradeOverviewView` (do not alter every list-row DTO):

```ts
setupLink: null | {
  setupId: string;
  revision: number;
  frozenName: string | null;
  href: string | null;
  state: "active" | "archived" | "missing";
  currentRevision: number | null;
  editedSince: boolean | null;
};
```

No trade setup -> null. Resolve the existing frozen `getSetupRevision` under UID and one additional `getSetup(uid, setupId)` **only for Overview**. Existing current setup -> href `/app/playbook/${encodeURIComponent(setupId)}`, state from archived/active status, currentRevision, editedSince=`current.revision > frozen revision number`. Archived setup retains a working link because existing Playbook detail permits it. Current revision less than linked revision is an integrity error, not editedSince=false. Missing current setup -> missing, href=null, currentRevision=null, editedSince=null; preserve any frozen name/revision. Missing frozen revision -> frozenName=null; do not replace historical label with today's name. Malformed/ownership/storage failures propagate through existing readers; no catch-to-null. A frozen revision number still permits comparison with an existing current revision even if the snapshot label is missing.

Provide a pure projection function accepting verified linked data; route owns reads and passes `setupLink` into Overview. No new setup repositories, Playbook route changes, browser fetches or final link/notice styling. Claude later renders the link, archive state and edited-since notice from these exact fields.

## M. Exact SOL file allowlist

Only these production paths may change; no wildcard authorization:

1. **New** `lib/trading/trades-summary.ts`: pure DTO types and bounded aggregation using existing helpers.
2. **New** `lib/firestore/trades-summary.ts`: server scope reader, admission/stream budgets, verified hydration and bounded revision resolution.
3. `lib/firestore/trades-view.ts`: typed index-error classifier/cause mapping only; existing paging/filter semantics remain unchanged.
4. `lib/trading/trades-presentation.ts`: Overview `setupLink` type/pure projection integration only.
5. `app/app/trades/page.tsx`: independent summary Suspense/data wiring only, preserving Claude JSX.
6. `app/app/trades/[tradeId]/page.tsx`: owned current-setup read and projection wiring, and any strictly necessary narrow fallback integration only.
7. **New** `components/app/trades/TradesSummaryData.tsx`: server wrapper and local Suspense integration support.
8. `components/app/trades/TradesNavigation.tsx`: optional summary ReactNode prop forwarding only.
9. `components/app/trades/TradesList.tsx`: optional summary slot interface/placement replacing the old unconditional placeholder call only; retain all presentation classes, table, actions and layout.
10. `components/app/trades/TradesSummaryBand.tsx`: optional typed result prop and minimal honest state/Retry wiring preserving current frames; no charts/figures/redesign.

New tests allowed: `tests/trades-summary.test.ts`, `tests/trades-summary-repository.test.ts`, `tests/trades-summary-integration.test.ts`, `tests/trades-detail-context.test.ts`. Existing `tests/trades-view.test.ts` may gain classifier/neighbour tests. **No existing test pins or historical expectations may be changed.** New implementation/check notes may be saved as `docs/trades-summary-handoff.md`.

This amendment itself is Astra-owned. All other paths are read-only to SOL, including firestore indexes (already complete), importer boundary/evidence, financial domain/accounting helpers, setup repositories, package/lock files, Claude CSS and Overview component, unrelated products, global styles/layout and auth/security rules. A demonstrated necessary new path requires an Astra amendment before editing. Do not modify protected core sources to make a harness pass. No simultaneous ownership of these files; root dispatches sequential roles.

## N. Tests and independent verification

Meaningful tests must cover:

- Open long/short, partial close, fill counts, same symbol in different markets, complete symbol/setup/other/no-setup shares and deterministic ties; no quote/valuation/notional/R fields; known/partial/unknown gross/costs and nonzero known subtotal; empty results.
- Closed positive/negative/zero/unknown individual net; win-rate denominator excluding breakeven, no decided outcomes, no losses, average negative rounding and expectancy reuse; source-reported basis, mixed bases, partial/group-only/unresolved/invalidated knowledge; safe-integer overflow in net/winner/loss/cumulative accumulators.
- Same currency/capital across accounts combines legitimately; currency or capital difference never combines; >8 groups refuses complete result. Frozen setup name/revision identity, missing revision label and no current-name substitution.
- Series each granularity, same-day ties, leap/year boundaries, >24-year spans, sparse periods, bucket partial knowledge, cumulative unknown propagation, filtered-start reset, two account timezones retaining tradingDay labels, max24 points and byte cap.
- Account × capital × market × from/to × open/closed intersections; summary identical financial membership under sort/size/cursor changes and different from 10 visible rows; foreign/missing account refused without wide queries; all hydration failures and enrichment proof failures remain errors.
- Exact1000 admitted,1001 refused; 8000+ admission consumes zero raw trades/joins; bounded count, public stream destruction and prompt application settlement on sentinel/bytes/executions/error/premature close; late stream events cannot resume aggregation or hydrate; no test or report claims destruction canceled backend reads; accept equal/increasing readTimes including retried documents, reject seconds regression and same-millisecond nanoseconds regression, and verify latest admitted document asOf; no hydration before complete admission; one hydration call/request-wide proof budget; top revision read caps/concurrency; serialized64KiB cap; no full-history payload.
- Classifier only expected index messages/codes; expected neighbour query degrades; arbitrary failed-precondition, permission, unexpected server, malformed owned account/trade, foreign association, and invalid enrichment proof never swallowed.
- Setup target active/archived/missing, absent link, missing frozen revision, edited/unchanged current revision, impossible backward revision and foreign UID isolation; one extra setup read only for Overview.
- Structural integration verifies independent Suspense, optional slot propagation, Log no query, no metrics derived from `page.rows`, no raw-history client dependency and no summary suppressed solely by stale empty page.
- Programmatically enumerate all 15 equality subsets × both directions against the unchanged index file, including matching name suffix and importer definitions unchanged against fresh baseline.

SOL runs focused tests, TypeScript, ESLint, relevant financial/import regression tests, full repository tests and build where shared state permits. Report existing historical hash/harness failures against frozen baseline explicitly; do not weaken them. Root freezes the exact SOL output, then Astra independently inspects and runs additional targeted counterexamples. Green SOL tests are not approval. Only Astra can return PASS / GO AHEAD; validated issues go to SOL and a separate Astra 6.1 Medium re-audit. Stop after PASS; no Claude execution.

## O. Exact Claude handoff and limitations

Claude receives typed `TradesSummaryResult` through the band's `result` prop, with complete ready scope and its as-of; symbol/setup shares already calculated; group labels/account count; all money knowledge/basis/reason counts; closed outcome counts/ratio denominators; safe averages/profit-factor states; complete bounded series; server-built oldest detail links and Retry href. Claude only chooses group and formats/plots these values; no financial division, summation, classification, currency combination or date re-bucketing.

Overview receives `setupLink` exactly as in L. Existing `identity.neighboursUnavailable` remains the neighbour-unavailability indicator. Claude must distinguish unavailable index navigation from actual sequence endpoints.

Known limitations are explicit: no Open live valuation or entry notional; no raw quantities combined across instruments; no financial group allocation; >1000 matches or other resource limits unavailable until narrowed; no deployed rollup; no lifetime equity curve; no exact cross-query table/summary snapshot transaction; frozen setup revisions remain separate categories; indexes defined locally but not deployed/verified against dev; final visual work is deferred. Unavailable has a working Retry when retryable and explanatory scope-narrowing text for permanent admission limits. Scope-too-large/resource-limit/payload-limit is not cured by claiming a capped subset is complete.

### Inspection evidence for this decision

Read the complete attached request, original 351-line contract and Claude summary proposal. Inspected the current verified `hydrate`/`filteredQuery`, context/list/count/neighbour service, both Trades routes, current row/overview projections, Claude summary band/list/controller wiring, setup/current and frozen-revision readers, `performance.winRate`, `financial-coverage`, `playbook-stats.setupPerformance`/`boundSetupPerformance`, `account-analytics.profitFactor`, and enrichment proof budgets. The current setup helper refuses capped statistics; the current stats helper supports nullable results but groups only by currency; the current route catches a typed neighbour error while its producer over-classifies code9. A local exhaustive matrix check found all30 required composite definitions with no missing entries. No production code or index file was edited in architecture phase.
