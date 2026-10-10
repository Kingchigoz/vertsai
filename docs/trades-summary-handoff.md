# Trades summary implementation candidate

Status: **SOL implementation candidate, awaiting independent Astra audit.** SOL does not approve this slice. The exact `docs/trades-summary-contract.md` amendment governs the implementation; final figures, charts, setup-link presentation and Claude polish remain deferred.

Baseline: `/private/tmp/vertsai-trades-summary-baseline-596mmqjc/baseline.json`, HEAD `ffa03c9c743e2684e603d157f5d20ebdfe94a7ad`. The fresh shared dirty baseline and Claude's presentation were preserved. No Git mutation, Firebase CLI operation, deployment, package/index change, importer/accounting helper change or historical test-pin change was made.

## Implementation

`lib/trading/trades-summary.ts` exports the exact named DTOs, `aggregateTradesSummary`, bounded top-revision selection and resource constants. Open summaries contain recorded counts, exact decimal partial-close classification, per-market symbol shares, frozen setup revision shares and separate recorded gross/cost knowledge. Closed summaries keep currency AND capital groups separate, retain individual knowledge/basis/reason counts, reuse `tradeOutcomeCoverage`, `winRate` and `setupPerformance`, and produce at most 24 occupied closing-trading-day buckets. Fully known complete net, averages and profit factor use the authoritative stats helper after safe chronological/winner/loss subtotal checks; top-setup net uses the same authority. Unknown money never becomes zero; group-only evidence never becomes individual money. BigInt is internal only, and unsafe totals become unavailable.

`lib/firestore/trades-summary.ts` exports authenticated-route-owned `getTradesSummary(uid, context)`. It rejects Log, invalid date ranges and missing/foreign requested accounts, then shares the list's filter builder. A count query is capped at 1,001; oversized preflight admission performs no summary body or enrichment/setup reads. One ascending `(tradingDay, documentId)` public query stream is capped at 1,001 documents. The application destroys and settles its public consumer on sentinel/byte/execution rejection and releases collected documents. Only a completed admitted snapshot is hydrated, once, retaining the existing request-wide ownership/account/day/enrichment proof checks. Exact public Timestamp seconds/nanoseconds comparison accepts equal or increasing document read times and rejects regressions, including sub-millisecond decreases. `asOf` is the latest admitted document read time converted to ISO; it does not claim the terminal query metadata time, which the public document stream does not expose. Count/snapshot disagreement uses the completed snapshot's membership. Missing frozen labels stay explicitly unavailable; top labels are deduplicated with concurrency at most four and at most 40 reads.

Hard limits are 1,000 admitted trades, 16 MiB accumulated document JSON, 20,000 executions, eight currency/capital groups, six symbol entries, five setup entries per applicable population, 40 frozen labels, 24 series points per group and 64 KiB serialized result. Labels are at most 160 Unicode code points. No summary raw trade bodies, fills, receipt graphs or current setup reads reach the browser.

The installed Firestore public stream destruction does **not** guarantee cancellation of the upstream SDK response stream/RPC, bounded network bytes at 16 MiB or immediate cessation of billing. The application retention/cancellation contract and durable query limit are distinct. Standard SDK consistency remains enabled; no private SDK fields, patched SDK or global termination is used. A 1,001-document logical result at Firestore's document ceiling can imply about 1 GiB of document payload before protocol/retry overhead. The bounded admission probe avoids that body query for oversized scopes.

The list/controller accepts a separate optional summary ReactNode. Summary runs behind its own Suspense without blocking list rows/count/paging. Empty full scope hides the band; an empty stale page cannot suppress a nonempty summary. Existing panels, headings, icons and classes remain intact, with only a minimal readiness/unavailability line and a server-built Retry link when retryable.

`isTradesIndexUnavailable` requires gRPC 9/failed-precondition plus the approved query-index-required or index-building/not-ready diagnostic. Only the actual query await maps it into `TradesQueryUnavailable`, retaining the original cause. The existing detail-route typed catch remains narrow; arbitrary failed-preconditions, permission, ownership, integrity and proof errors propagate.

Overview now exposes exact `setupLink` fields via `projectTradeSetupLink`, resolving one extra owned current setup only for Overview. Active and archived setups retain Playbook links. Missing current setup yields no link/current revision/edited flag; missing frozen revision never substitutes today's name. A backwards current revision or linked identity mismatch throws. Claude's Overview component is unchanged.

## Checks

- Focused and selected financial/query/navigation regressions: **92 tests, 92 passed**, `/private/tmp/vertsai-summary-regressions-final.log`.
- Final sequential TypeScript: **passed**, `/private/tmp/vertsai-summary-tsc-final.log`.
- ESLint over every changed production/test path: **passed**, `/private/tmp/vertsai-summary-lint-final.log`.
- Full repository ESLint: six errors/two warnings in unchanged `.agent/importer` debug files, `/private/tmp/vertsai-summary-repository-lint.log`.
- `npx next build --webpack`: **passed**, `/private/tmp/vertsai-summary-build-webpack.log`.
- Default `npm run build` (Turbopack): sandbox PostCSS worker port-binding denial, `/private/tmp/vertsai-summary-build.log`. A concurrent intermediate TypeScript invocation saw build-replaced `.next/types`; the final sequential TypeScript passed. No source workaround or package configuration change was made.
- Full `npm test`: **3,592 tests, 3,570 passed, 22 failed**. The 42 added tests pass; every candidate failure assertion/suite name matches the reconciled frozen baseline. Existing failing historical expectations were preserved. `/private/tmp/vertsai-summary-full-tests.log`, with comparison inventory in `/private/tmp/vertsai-summary-sol-check-report.json`.
- Root's frozen baseline comparison: reconciled 3,550 tests, 3,528 passed, 22 pre-existing failures. Exact baseline assertions/provenance are in `/private/tmp/vertsai-summary-baseline-test-report.json`; preserve all historical expectations.
- Every required equality subset × both trading-day directions is checked by integration tests. Root separately verified all 30 exact Trades composites, 47 total composites/22 field overrides, unchanged baseline index bytes in `/private/tmp/vertsai-summary-index-check.json`. Definitions are local only; deployment to dev remains unverified/undeployed and no deployment was attempted.

Focused tests cover complete-vs-page scope, account/capital/market/from/to/view intersections, unknown financial bases/reasons, same-currency different-capital separation, frozen revisions and ties, empty scope, each series granularity/leap/early-year/year9999 boundary, unknown cumulative propagation and unsafe totals; exactly 1,000 versus 1,001/8,000 admission; stream bytes/executions/close/error/exact readTime handling; one hydration and proof failure propagation; top-label concurrency/caps; precise index classification, neighbour cause preservation, real detail route error boundaries and Overview-only owned current-setup reads; and independent optional slot/frame preservation. SDK transport/billing bounds are not asserted by the mocks.

## Phase 4: SUM-P1-01 repair candidate

Astra's independent verdict `/private/tmp/vertsai-summary-astra-verdict-v1.json` identified the initial contract's incorrect equality requirement: Firestore permits monotonically increasing document read times. The corrected C/F/G/N amendment now governs this repair. SOL changed only `lib/firestore/trades-summary.ts`, `tests/trades-summary-repository.test.ts` and this handoff. No other production/test source differs from the independently audited v1 candidate.

The reader compares public `seconds` then `nanoseconds` exactly, accepts equal/increasing timestamps, and throws on regressions. The latest admitted document's ISO time remains `asOf`; empty successful scopes remain null. Standard strongly consistent public query/SDK retry behavior, successful-end admission, resource budgets, cancellation settlement, one verified hydration, ownership and all monetary logic remain unchanged.

Fresh repair checks:

- Focused plus relevant query/navigation/financial regressions: **93/93 passed**, `/private/tmp/vertsai-summary-sol-fix-v2-regressions.log`. Timestamp tests cover equal and nanosecond-increasing values, millisecond and seconds boundaries, latest ISO as-of, same-millisecond regression and seconds regressions.
- Scoped ESLint: **passed**, `/private/tmp/vertsai-summary-sol-fix-v2-lint.log`.
- Sequential `npx next build --webpack`: **passed**, `/private/tmp/vertsai-summary-sol-fix-v2-build.log`.
- Strict full-project `npx tsc --noEmit --incremental false` after that build: **passed**, `/private/tmp/vertsai-summary-sol-fix-v2-tsc.log`. Next naturally regenerated its outputs; SOL did not manually delete or clean any shared generated file.
- No full-suite repeat: this repair changes only timestamp admission, and fresh focused/relevant checks have no failure. The earlier full-suite baseline comparison above remains historical v1 evidence.
- Repair scope/check evidence: `/private/tmp/vertsai-summary-sol-fix-v2-report.json`.

**READY FOR INDEPENDENT ASTRA 6.1 MEDIUM RE-AUDIT.** SOL has not approved the candidate or started Claude work.

## Exact SOL changed paths

Production:

- `lib/trading/trades-summary.ts` (new)
- `lib/firestore/trades-summary.ts` (new)
- `lib/firestore/trades-view.ts`
- `lib/trading/trades-presentation.ts`
- `app/app/trades/page.tsx`
- `app/app/trades/[tradeId]/page.tsx`
- `components/app/trades/TradesSummaryData.tsx` (new)
- `components/app/trades/TradesNavigation.tsx`
- `components/app/trades/TradesList.tsx`
- `components/app/trades/TradesSummaryBand.tsx`

Tests/notes:

- `tests/trades-summary.test.ts` (new)
- `tests/trades-summary-repository.test.ts` (new)
- `tests/trades-summary-integration.test.ts` (new)
- `tests/trades-detail-context.test.ts` (new)
- `tests/trades-view.test.ts` (additive cases/mock failure injection; old assertions unchanged)
- `docs/trades-summary-handoff.md` (this file)

The Astra-owned amendment is separate from SOL's changes. The baseline-relative integration diff is available at `/private/tmp/vertsai-summary-integration-review.diff`.

## Claude handoff after independent approval

`TradesSummaryBand.result: TradesSummaryResult` carries either a complete ready scope and snapshot as-of or a no-metrics unavailable result with reason/message/retryability/Retry href. Open DTO fields provide total/side/partial-close/fill counts, already calculated symbol/setup shares, other/no-setup counts and shares, separate group metadata/account counts, recorded gross-to-date/cost money and server-built oldest-opening detail links. Closed groups provide outcome counts/coverage/rate numerator+denominator, knowledge-safe net/averages/expectancy/profit-factor states, complete bounded calendar series and frozen top-setup shares/rates/net. Claude may select groups and format or plot the supplied values; it must not derive financial truth, divide outcomes, combine currencies/capital or re-bucket dates.

`TradeOverviewView.setupLink` supplies `setupId`, linked `revision`, `frozenName`, nullable `href`, active/archived/missing `state`, nullable `currentRevision` and nullable `editedSince`. `identity.neighboursUnavailable` continues distinguishing index-unavailable navigation from actual sequence endpoints.

Known limitations: no live Open valuation, entry notional, cross-instrument quantity sums, financial-group allocation, persistent rollup or lifetime equity curve; complete scopes above 1,000 matches/resource limits require narrower filters; table/count/summary are independent snapshots; frozen revision categories remain separate; dev indexes have not been deployed or verified; final figures/charts and visual polish remain Claude's later phase. This candidate requires **independent Astra approval** before that handoff.
