# Vertsai Trades implementation contract

This contract governs the Trade Log, Open Positions, Closed Positions, and the Overview, Chart, Fills, and Journal detail tabs. Codex/Astra defines the boundaries; SOL implements domain, server, query, navigation, and integration behavior first; CLAUDE implements presentation after those contracts stabilize. No rebuilt UI is implemented in this architecture phase.

The governing decisions are: recorded fills remain the accounting authority; unavailable financial values remain unavailable; list pages contain 10 rows by default; navigation uses bounded server queries; the chart uses the official hosted TradingView widget; screenshots use one shared viewer; and the four-field trade journal has independent storage and revision control.

Repository root: `/Users/king/Documents/vertsai`. Paths below are relative to that root. Architecture was inspected in the current working tree on October 8–9, 2026, including uncommitted importer and financial-reader changes. HEAD was `ffa03c9c743e2684e603d157f5d20ebdfe94a7ad`; HEAD alone does not contain the entire inspected implementation. Future agents must capture a fresh baseline before editing.

## A. CURRENT ARCHITECTURE

### Routes and presentation

| Route | Existing responsibility |
| --- | --- |
| `/app/trades` | Authenticated list, account/capital/market/status/day filters, server paging, selection, import/add actions |
| `/app/trades/[tradeId]` | One server page eagerly loads trade, account, setup revision, review/coach context, screenshots and financial evidence/history |
| `/app/trades/[tradeId]/edit` | Existing fill and trade metadata editor |
| `/app/trades/new` | Manual entry with validated account context |
| `/app/trades/import` | Existing importer workflow; preserve this route and its actions |

The list uses `TradesChrome`, `TradeFilters`, `TradeListSelection`, `TradeTable`, and `TradesEntryLoading`. Detail uses `TradeScreenshots`, `TradeNoteCard`, `TradeReview`, `TradeReviewCta`, `TradeFinancialEvidence`, `TradeEnrichmentHistory`, and trade edit/delete controls. `TradeForm` is the established manual/edit form. Playbook uses `SetupScreenshotPreview`. These components are under `components/app`.

`app/app/trades/loading.tsx` and `new/loading.tsx` exist. Detail and edit have no dedicated loading file. `trades-loading.ts` carries existing loading-state infrastructure. Detail currently has no four-tab split, interactive TradingView chart, contextual previous/next navigation, or complete return URL. Its back link loses list state. The app uses document scrolling, which is relevant to native browser scroll restoration.

### Persistence and helpers

| Concern | Existing authority |
| --- | --- |
| Trade records and verified reads/writes | `lib/firestore/trades.ts`: `getTrade`, `decodeStoredTrade`, `listTradePage`, `createTrade`, `updateTrade`, `deleteTrade` |
| Trade shape and construction | `lib/trading/trades.ts`: `Trade`, `LegacyTrade`, `FinancialTrade`, `TradeInput`, `TradeUpdateInput`, `TradeSetupLink`, `buildTrade`, `buildFinancialTrade` |
| Accounting and position reconstruction | `lib/trading/trade-derivation.ts`: `deriveTrade`, `deriveFinancialTrade`, `splitExecutionsOnFlip`, `splitFinancialExecutionsOnFlip` |
| Execution validation/order | `lib/trading/executions.ts`: `Execution`, `FinancialExecution`, `parseExecutions`, `parseFinancialExecutions`, `compareExecutions` |
| Arithmetic, instruments, days | `lib/trading/decimal.ts`, `instruments.ts`, `trading-day.ts`, `accounts.ts`, `markets.ts` |
| Nullable financial knowledge | `lib/trading/financial-knowledge.ts`, `financial-coverage.ts`; importer financial-group and enrichment readers |
| Edit protections | `preserveFinancialBasis`, `financialEditChangesEconomics`, `rebuildFinancialTradeForEdit`; `lib/trading/trade-entry.ts`; `app/app/trades/actions.ts` |
| Import output | `lib/trading/import/reconstruct.ts`, `financial-reconstruction.ts`, financial groups/observations/enrichment contracts |
| Screenshots | `lib/trading/screenshots.ts`, `lib/firestore/screenshots.ts`; Playbook adapter `lib/firestore/setup-examples.ts` |
| Legacy note/review | `Trade.journal`, `lib/trading/trade-notes.ts`, `lib/trading/review.ts`, `lib/firestore/reviews.ts` |
| Row and account navigation | `lib/trade-row.ts`, `lib/trades-account.ts` |

Trades are stored beneath `users/{uid}/trades/{tradeId}`. Executions are embedded in the trade document. Screenshots are independent child documents and storage objects. Structured reviews are at `users/{uid}/reviews/{tradeId}`. The current embedded `TradeJournal` contains legacy planning/reflection/notes fields; it is not the requested four-field journal. Its old screenshots array is superseded and must remain unused.

Trade records include revision, owned account, account currency/capital kind, market/instrument, direction, status, opened/closed instants, trading days, decimal quantities/averages, minor-unit financial amounts, execution facts, setup revision link, source/import/grouping identity, timestamps, and financial knowledge where applicable. Importer v2/v3 financial records may have null compatibility amounts and retained group or enrichment evidence. Verified readers validate account association and enriched receipt chains as well as document shape. A new query must reuse these checks.

Current pagination is already server-side: `listTradePage` defaults to 25, allows up to 200, reads one lookahead row, orders by descending trading day, and accepts a document snapshot cursor. The route encodes a comma-separated cursor trail capped at 200 entries. That trail becomes insufficient for 8,000 trades at 10 rows per page. `listTrades` defaults to a capped 200-row read and is not an exhaustive list or pagination/total strategy.

All seven references were inspected: `Trade.png`, `open.png`, `Closed.png`, `overview.png`, `Charts.png`, `fill.png`, and `J.png`, under `/Users/king/Downloads/trading/trades`. They suggest grouping, hierarchy, tables, tabs and dark teal Vertsai styling. Their live values, totals, company identities, R metrics and daily journal links do not establish domain requirements. Current Vertsai's Trades shell was also visually inspected in a separate Chrome window. The local session subsequently redirected to login, so authenticated list/detail data states remain unverified in Chrome; the architecture findings come from the inspected source. CLAUDE must inspect the running authenticated implementation during its own handoff.

## B. DOMAIN BOUNDARIES

The server supplies validated presentation objects. CLAUDE may format amounts, dates and labels, but may not reconstruct trades, sum fees, infer status, allocate group money, calculate position valuation, or derive accounting in components.

| Display fact | Authoritative value and interpretation |
| --- | --- |
| Position status and side | Verified `trade.status` and `trade.direction`; first opening buy is long, first opening sell is short |
| Opened quantity | `trade.quantity`: total opening quantity across scales; label it accordingly |
| Current position size | `trade.remainingQuantity`; use this for Open Positions size |
| Entry average | `trade.avgEntry`: domain weighted position basis, which can differ from all-buy/all-entry fill average after partial exits and further entries |
| Exit average | `trade.avgExit`, nullable until exits exist; partial exits do not make a trade closed |
| Gross P&L | Derived realized P&L from recorded closing executions and instrument multiplier; on an open trade label it “Realized to date” |
| Net P&L and costs | Legacy verified amounts or financial knowledge with explicit basis/availability; never `null ?? 0` |
| Fill order | Validated chronological instant, then unique sequence tie-breaker |
| Account/currency/capital | Validated owned account and recorded account-derived fields; never a client assertion |
| Setup | `trade.setup` and its linked frozen revision through `getSetupRevision`; current setup archive state may be shown separately |
| Market/instrument | Validated market and instrument facts; do not manufacture venue, company name or logo |
| Trading day | Derived account timezone and day boundary; open uses opening day, closed uses closing day |
| Import/source | Stored `source`, `importId`, grouping version and verified financial evidence/history |

Financial amount presentation is a discriminated union: `known` contains safe integer `amountMinor`, currency and basis; `unavailable` contains the domain reason. Preserve reasons such as partial, unresolved, group-only, not-provided and invalidated. A retained group-level amount is evidence about a group, not an amount belonging to each trade. Independently reported net P&L must not be relabeled as gross minus known costs. Unknown commission, other costs and total costs remain distinguishable.

SOL creates `lib/trading/trades-presentation.ts` for serializable projections and `lib/trading/fill-summary.ts` for missing fill summaries. They reuse existing verified records and arithmetic. Client payloads contain decimal strings and safe minor-unit integers, never BigInt objects or raw importer receipt graphs. Reuse existing financial coverage formatters rather than teaching CLAUDE a second interpretation of coverage.

`TradeRowView` contains ID, server-built detail href, account ID/display name/currency/capital kind, symbol/market, direction/status, trading day, opened/closed instants, opened/remaining quantities, entry/exit basis, fill count, linked setup label/revision, source label and explicitly labeled financial amounts/coverage. `TradePageView` contains only these rows, canonical context, previous/next page hrefs or null, count state, and any cursor-reset notice. Neither object contains executions, notes, raw financial evidence or signed image URLs. Monetary values carry their own currency and availability rather than relying on a table-wide dollar label.

## C. OPEN/CLOSED CONTRACT

A trade is open while exact remaining quantity is greater than zero, and closed when it reaches exact zero. The derivation validates this; UI consumes the resulting status. No epsilon, date, average-exit, or broker screenshot rule is permitted.

A partial close remains open. Opening quantity, remaining quantity and realized-to-date P&L are different facts. Fees and realized partial results may exist while a position is open; they do not establish its final outcome. Show closed net results only with their actual knowledge/basis. There is no unrealized result without a separate price provider.

Flat-to-flat reconstruction creates separate trades when an execution stream closes and re-enters, including re-entry on the same side. A crossing fill is split by the existing splitter, including its fee apportionment convention. One trade cannot silently contain a close/reopen or position flip that its builder rejects. Do not merge stored records by symbol, direction, date, or account in the browser, or append imported fills to an existing open trade by UI inference.

Importer reconstruction and identity remain authoritative. The inspected canonical financial import persistence supports stocks; the wider six-market trade domain does not mean every importer adapter supports all markets. Group-only reported amounts remain group-only when reconstruction cannot allocate them legitimately.

## D. LIVE DATA BOUNDARY

The inspected application has no legitimate quote-provider integration for current price, unrealized P&L, unrealized percentage, market value or day change. These five values from `open.png` must be omitted or explicitly unavailable. Neither last fill price nor a TradingView candle is a current quote API.

Open Positions safely shows symbol, market, long/short, owned account, currency/capital kind, opening date/day, total opened quantity, remaining quantity, recorded entry basis, partial exit facts, fill count, setup, source, and known recorded realized-to-date results/costs with appropriate coverage. It may show an unavailable-state explanation instead of empty fake valuation cards. Portfolio totals across currencies or capital categories are not introduced here.

A future quote dependency must separately define provider credentials/licensing, exact venue/instrument mapping, quote currency, as-of timestamp, freshness/session state, delayed-data labels, account conversion, multiplier-aware valuation and provider failure. SOL/domain owns any resulting calculations. This rebuild does not authorize that provider implementation.

## E. TRADINGVIEW DECISION

Use the **official hosted Advanced Chart widget** for a real interactive chart. It provides TradingView-hosted market data and chart controls without application credentials or a custom datafeed. This is sufficient for the requested visual, read-only chart; its symbol, interval and theme are constructor configuration. [Official Advanced Chart widget](https://www.tradingview.com/widget-docs/widgets/charts/advanced-chart/)

TradingView explicitly offers free widgets for website/business embedding. Preserve its original branding and attribution. The implementation is the standard hosted widget, with no broker connection, data export, custom feed, or redistribution of prices into Vertsai calculations. This is the architectural fit for read-only embedding, not a claim of an unrestricted market-data license. Removing branding, extracting data, or a commercial use outside the expressly offered embed requires a separate TradingView agreement before that extension ships. [Widget offering](https://www.tradingview.com/widget/), [terms and attribution requirements](https://www.tradingview.com/policies/), [branding FAQ](https://www.tradingview.com/widget-docs/faq/general/)

Widget coverage and delay vary by market. A paid personal TradingView subscription does not upgrade widget data access. The widget is not a general export/API source and cannot accept Vertsai's own datafeed. [Widget data FAQ](https://www.tradingview.com/widget-docs/faq/data/)

Do not confuse this product with self-hosted **Advanced Charts**, **Lightweight Charts**, or **Trading Platform**. The libraries require an application's own datafeed; Advanced Charts has a separate company licensing/application path. Trading Platform adds broker functionality outside this slice. If requirements later demand programmatic historical date-range control, execution overlays, proprietary quotes or custom indicators beyond the widget's documented settings, stop that extension and identify the required library license and provider/feed. Do not borrow library APIs and claim they work on a hosted iframe. [Official library options](https://www.tradingview.com/free-charting-libraries/), [product comparison](https://www.tradingview.com/charting-library-docs/latest/product-comparison/)

## F. PAGINATION CONTRACT

All three list views share one parser, one filtered query builder and one pagination service. Default page size is **10**; valid choices are exactly **10, 20, 50**. These are compatible with bounded Firestore paging, but require a new 50-row maximum for this UI rather than exposing the repository's existing 200-row cap. Existing unrelated callers retain their contracts.

Canonical list URL parameters are:

| Parameter | Values/default |
| --- | --- |
| `view` | `log` default, `open`, `closed` |
| `account` | One owned account ID; absent means all owned accounts |
| `capital` | Existing capital-kind enum; absent means all |
| `market` | Existing market enum; absent means all |
| `status` | `open` or `closed`, optional on Log; derived from view on Open/Closed |
| `from`, `to` | Inclusive valid trading-day dates; either may be absent |
| `sort` | `newest` default or `oldest` |
| `size` | `10` default, `20`, `50` |
| `after`, `before` | At most one validated trade document ID; absent means first page |

SOL replaces the cursor trail with a single anchor. The total order is `(tradingDay, documentId)`, both descending for newest or both ascending for oldest. Equal-day ordering is deterministic by ID, not an inferred exact execution timestamp. Use a document snapshot cursor under the session UID. `after` returns the next rows in display order. `before` queries in the reverse order and reverses the resulting page for display. Read at most `size + 1`, plus one bounded opposite-side existence probe where needed. The first and last displayed rows supply outgoing before/after anchors. No offsets or stored arrays of 800 cursors. [Firestore cursor guidance](https://firebase.google.com/docs/firestore/query-data/query-cursors)

Validate anchor ownership, shape, account association, enrichment proofs and membership in the requested filters before using it. A deleted or no-longer-matching anchor resets to the first page with a visible “List changed” notice. An invalid/foreign ID receives the same safe reset; it must not expose record existence. Malformed stored financial data remains an integrity error, not a fabricated row or silent skip.

Changing view, filter, sort or size resets cursors and page selection. Pagination and committed filter changes use browser history entries; browser Back/Forward reads the URL as the source of truth. Normalize invalid/ambiguous parameters once with replace navigation. Do not maintain a competing client page number or filter store. Repeated ambiguous account values preserve the current safe “all accounts” behavior; never pick an arbitrary first value.

Use a separate server Firestore `count()` over the same filters, without cursor/limit, for total matching records. Stream it independently; the table and pager must work when count is pending or fails. Show “10 shown” while unknown and an exact matching-record total when available. No absolute “101–110” range or arbitrary numbered-page jump, because this cursor contract does not establish offsets. Counts do not supply P&L statistics. Avoid long-lived count caching in this slice; any later cache must include UID, all filters and the relevant mutation generation. [Firestore aggregation queries](https://firebase.google.com/docs/firestore/query-data/aggregation-queries)

## G. FILTER CONTRACT

| View | Allowed filters | Status semantics |
| --- | --- | --- |
| Trade Log | Owned account, capital kind, market, inclusive trading-day range, optional status | All unless explicitly open/closed |
| Open Positions | Owned account, capital kind, market, inclusive trading-day range | Always `open` |
| Closed Positions | Owned account, capital kind, market, inclusive trading-day range | Always `closed` |

Account list includes owned archived accounts for historical inspection, as today. New/edit destinations retain their current active-account constraints. Account and capital filters intersect; a contradictory combination legitimately yields no rows. Market values are the existing six-domain enum, not screenshot-specific market categories.

Dates filter `trade.tradingDay`, not browser-local dates or UTC midnight. Open trades use their account's opening trading day; closed trades use their account's closing trading day. With all accounts selected, each record retains its account-derived day; do not invent a global timezone. Reject inverted ranges with field feedback instead of silently swapping dates.

Do not introduce setup, side, win/loss, free-text search, arbitrary symbol search, or P&L sorting in this slice. The repository's optional setup/symbol query support does not establish a requirement to expose it. Screenshot filters and summary statistics do not override existing product decisions. One account control drives both data and account-aware Add Trade navigation; avoid independent header/table account selectors.

## H. LIST → DETAIL NAVIGATION

The real trade link is `/app/trades/{tradeId}?tab=overview&returnTo={encodedCanonicalListURL}`. Account, view, filters, sort and cursor/page size travel in `returnTo`, not as trusted identity. SOL constructs this href once for both row navigation and the actual accessible symbol/detail link.

Reuse `shouldOpenRow` and `ROW_INTERACTIVE_SELECTOR` from `lib/trade-row.ts`. A primary unmodified click on noninteractive row content opens detail. Checkbox, menu, button, input, nested link, modified click and active text selection do not trigger the row handler. Real anchors provide keyboard navigation and native open-in-new-tab behavior; do not wrap interactive rows in an anchor.

`returnTo` is at most 2,048 characters after decoding, same-origin, exact `/app/trades` pathname, with only the parameters in F. Reject schemes, protocol-relative paths, encoded path tricks, hashes, unknown keys and nested return URLs. Parse and reconstruct rather than redirecting raw input. Revalidate referenced account/anchor under the current session. Invalid context falls back to canonical `/app/trades`.

The detail tab is URL state: `overview` default, `chart`, `fills`, `journal`. Tab navigation preserves return context and uses `scroll: false`. Returning via browser Back restores history normally. The explicit Back to Trades link returns to the original canonical page even after several previous/next steps. SOL records document scroll position and row ID in session storage keyed by exact canonical list URL before leaving; explicit return restores after rows mount, clamps to current content, and focuses the originating row when available. Never serialize trade bodies into session storage. Missing/deleted rows fall back to the list heading. Browser history restoration takes precedence over custom restoration.

Edit/cancel/save paths preserve this same validated context and selected detail tab. Import and Add Trade preserve their existing account behavior; this slice does not rebuild importer navigation.

## I. PREVIOUS/NEXT CONTRACT

“Previous Trade” means the immediate predecessor in the displayed order; “Next Trade” means the immediate successor. With newest-first, Previous is newer and Next is older. They use the same view, account, capital, market, status, day filters and sort that opened detail. Page size and list cursors do not restrict the sequence.

SOL performs two bounded `limit(1)` queries on either side of the current validated `(tradingDay, id)` anchor, reversing query order for the predecessor. They cross list page boundaries and do not wrap. Missing neighbours disable the corresponding control. Keep the selected detail tab and original `returnTo` on each link; returning does not silently move to the page containing the last visited neighbour.

A detail URL opened directly without valid list context uses the predictable sequence: Trade Log, the trade's owned account, all statuses/dates, newest first. Its return link goes to that default list. If a valid origin context exists but an edit means the current trade no longer matches it, disable both neighbours and show “Trade no longer matches this list”; retain the original return destination. Never silently expand account scope or discard filters.

Concurrency can change neighbouring records. Fetch the current sequence on navigation; this is not a frozen portfolio snapshot. Never fetch all IDs, walk every preceding page, or download 8,000 trades to determine a neighbour.

## J. OVERVIEW CONTRACT

Overview contains recorded trade facts: known closed P&L and coverage/basis; or clearly labeled open realized-to-date results; opened/remaining quantities; entry/exit basis; direction/status; market/instrument; opened/closed times and account day context; owned account/currency/capital; linked setup revision; source/import/grouping and created/updated timestamps. Unavailable facts receive a concise reason. Overview contains no chart, unrelated Insights cards, live valuation, or R-multiple. A legacy planned stop does not establish a current authoritative R calculation.

SOL initially loads the verified trade and owned account once, resolves the linked setup revision, produces a small header/overview projection, and supplies bounded neighbour links. Full source financial-group evidence and enriched history stay behind a lazy disclosure using the existing verified readers. Preserve access to meaningful audit information without dumping receipts into the initial page.

The detail payload boundaries are fixed:

| Payload | Contents | Load/invalidation |
| --- | --- | --- |
| Base header | Trade ID/revision, symbol, status/direction, owned account label/currency, safe return/tab/edit hrefs, neighbour hrefs/state | Verified server read for each detail navigation; reuse within the request |
| Overview | Facts specified above, financial basis/coverage, setup revision, timestamps, source/import/grouping labels | Initial selected Overview; financial evidence/history fetched only on disclosure |
| Chart | Initial trade-symbol request with K’s approved qualification/refusal, widget settings/date context, ready attachment IDs/dimensions/order/preview URLs and expiry | Only selected Chart; original image URL requested on enlargement; invalidate attachments after upload/delete |
| Fills | Ordered 100-row window with side/quantity/price/instant/sequence/nullable fee and optional broker ID, complete server summary, edit href and window navigation | Only selected Fills; keyed to trade revision; never expose fingerprints as browser-editable identities |
| Journal | Four nullable text fields, expected revision or null for absence, created/updated timestamps, server action result state | Only selected Journal; independent journal revision; empty defaults are presentation, not a persisted save |

All tab reads authenticate and validate the parent; selecting a tab cannot bypass base ownership. Screenshot object paths stay on the server. SOL passes these projections into CLAUDE's components, not the whole `Trade` plus permission to derive arbitrary tab facts.

King’s 2026-10-09 decision supersedes legacy prose access in the product: remove the TradeForm Notes field, separate save-note action, and Overview’s Earlier notes and review disclosure/CTA. The four-field Trade Journal is the only active trade prose editor. AI Coach’s single-trade fact sheet reads that independent Journal through an owned, bounded caller-supplied lookup; it never falls back to embedded notes/reflection. N-1a also resolves an open typed question naming one owned account, symbol and trading day to its actual trade and Journal, using the existing deterministic account/date parser. A day search reads at most 21 candidates: more than 20, multiple matching trades, incomplete identity or uncertain ownership yields an explicit not-resolved/not-loaded gap rather than a guessed match. At most three verified, deduplicated owned parents may supply batched Journal reads. Aggregate questions without a selected or specifically requested trade add no Journal reads. Subsequent replies and explicit retries read selected Journal evidence fresh after reservation in a separate bounded prompt block; Journal writes do not invalidate accounting tokens, so this prose is never cached under financial memory keys. Opening snapshots remain unchanged. Fresh Journal evidence cannot resurrect finance-invalidated facts or cross a conversation's account scope. Lookup membership distinguishes a successful empty Journal read from not-loaded evidence; only the former supports a no-entry statement. Prompt omissions remain explicit. Existing aggregate/review evidence and stored conversation snapshots retain their established semantics.

Persisted `Trade.journal.notes`, `reflection`, planning fields, tags and other legacy journal values remain storage-only and are carried unchanged through public trade edits. The retired fields are neither read from form submissions nor recovered/resaved from old session drafts. There is no deletion, backfill or migration. Retain legacy server decoding/internal repository contracts and existing structured review data used by Coach/Insights; add no fifth Journal field.

## K. CHART CONTRACT

SOL owns `lib/trading/tradingview-symbols.ts` and the functional widget adapter. The initial request uses the trade’s own recorded symbol across markets and currencies, with **King F08**’s narrow continuous-futures identity rule: a bare ASCII display ROOT (letters, digits, dot, dash, slash or underscore, beginning with a letter or digit) followed by one or more rank digits and `!` must never let the embed choose an exchange. ES → CME_MINI, NQ → CME_MINI, CL → NYMEX and GC → COMEX qualify the recorded rank (ES1! → CME_MINI:ES1!, NQ1! → CME_MINI:NQ1!, CL1! → NYMEX:CL1!, GC1! → COMEX:GC1!; ES2! remains rank 2). Recognition is case-insensitive defensively; saved labels are uppercase. Other bare continuous futures, including numeric-leading roots such as 6E and M6E, receive a local “Chart unavailable” state explaining that an exchange is required. Mount no widget, assets, iframe or Retry for that local refusal; keep the external action on the raw recorded symbol so the user can choose its instrument on TradingView. Exchange-qualified symbols (including unknown or different exchanges) and all other stock/market symbols pass through exactly as before. Market/account labels never infer an exchange. The DTO carries only the resolved initial symbol and optional `exchange-required` refusal; the widget receives symbol/settings only. This approved identity rule is not a verified-listing catalog. No demo ticker, replacement contract/rank, underlying substitution or venue guess is permitted. TradingView handles unresolved qualified symbols and its own availability messages; actual loading failure receives Vertsai’s Retry state. Neither qualification nor chart data changes the saved trade or financial accounting.

Use the official embedding script and documented configuration with `allow_symbol_change: true`. Traders may freely search any symbol or market and change intervals in the official toolbar; these changes do not mutate the trade. Default interval is `D`. Keep the existing strict official generated-URL origin, initial configuration/symbol, message source/token and sandbox validation; arbitrary page URL `tvwidgetsymbol` input cannot override the initial trade request. Label any external-link/context text as the initial requested trade symbol, since toolbar search can display a different chart. Preserve the iframe across semantically identical server refreshes, while actual constructor configuration changes and explicit Retry dispose and recreate it. Cross-origin iframe load indicates shell embedding only, not valid market data delivery. [Official widget integration configuration](https://www.tradingview.com/widget-docs/tutorials/build-page/widget-integration/), [official React integration example](https://www.tradingview.com/widget-docs/widgets/charts/advanced-chart/demos/analytics-platform/)

Set workspace-resolved light/dark theme, candle style, `allow_symbol_change: true`, and responsive autosizing. Reserve explicit height—initial targets 520px desktop and 420px mobile—so the iframe cannot collapse. Keep required attribution visible. Read account timezone where supported by the documented configuration; otherwise explicitly label the chart's own timezone. Trade entry/exit dates appear in Vertsai text beside the chart. Do not promise automatic historical centering or trade markers unsupported by the hosted widget. [Responsive integration guidance](https://www.tradingview.com/widget-docs/tutorials/build-page/widget-integration/)

Load widget assets only when Chart is selected. Clean up its container and effect on unmount/symbol/theme changes, including React Strict Mode. Show local loading and failure/retry states. **King F1-a:** place exactly one persistent “Open in TradingView” action directly under the chart on `/app/trades/[tradeId]` → Chart. It remains visible during loading, successful shell embedding, provider-only/unrenderable or unrecognized-symbol messages, actual load failure, and Retry. Its destination is `https://www.tradingview.com/chart/?symbol=<encoded symbol>` using the same exact `resolution.symbol` as the initial widget configuration for permitted requests; for F08’s refused unqualified continuous futures it keeps that raw recorded symbol. Encode the query with `encodeURIComponent`, `target="_blank"` and `rel="noopener noreferrer"`; its accessible name communicates TradingView and opening a new tab. Do not gate this action on local catalog/market knowledge, widget state or any attempt to detect TradingView’s cross-origin “only available on TradingView” message. Do not introspect the rendered iframe. The link remains tied to the initial recorded-symbol request: later toolbar searches belong to TradingView and do not change it. For a missing blank/whitespace-only `resolution.symbol`, hide the action; never substitute a ticker or link to a different display symbol. Do not claim an iframe load event proves valid market-data delivery; cross-origin content cannot be inspected as an application quote service. The widget handles unrecognized symbols; Vertsai never substitutes a demo ticker.

Chart tab receives only the initial symbol request and K’s local refusal flag, chart settings, recorded date context and screenshot metadata/previews. Screenshots appear in a separate evidence section with separate upload/view actions. No screen capture of the widget is required or represented as original trade evidence. Do not pass account identifiers, journal text or other private trade metadata in widget configuration; use symbol/settings only.

## L. SCREENSHOT CONTRACT

**Extract one generic viewer from Playbook's behavior.** `SetupScreenshotPreview` already uses a native modal dialog with Escape/focus-return behavior and contained aspect ratio. `TradeScreenshots` has a separate custom overlay with fit/actual-size and delete features, but lacks an equivalent native focus lifecycle. SOL extracts `components/app/media/ScreenshotViewer.tsx`, migrates both wrappers, and preserves their parent-specific actions. CLAUDE composes this primitive; it does not build another modal or uploader.

Shared behavior: native modal focus containment; labeled dialog; visible close; Escape; focus return to opener or a safe parent fallback if removed; scroll locking; contained original aspect ratio; mobile safe areas and at least 44px controls; immediate preview followed by original on demand; fit view by default; bounded image-navigation controls. Preserve Playbook's existing navigation behavior through an adapter option if needed. Deletion remains a parent action with existing confirmation/error behavior, not generic storage logic in the viewer.

Reuse the `AttachmentScope` pipeline and trade wrapper actions: reserve signed upload → direct upload → server finalize → ready metadata; abandon/refusal and deletion use existing helpers. Trade metadata remains at `users/{uid}/trades/{tradeId}/screenshots/{screenshotId}` with UID/parent-scoped private object paths. Screenshots do not change trade revision, financial amounts, execution facts or account mutation tokens.

Preserve current trade limits: **20 ready screenshots**, **15 MiB each**, **PNG/JPEG/WebP**. Finalization verifies actual bytes/type and decodes dimensions; generated previews use maximum edge **720px**, WebP quality **78**. Pending reservations expire after **15 minutes**; signed reads expire after **10 minutes**. Keep originals private, unchanged and requested only when enlarged.

Two existing implementation details need a narrow SOL fix: `listAttachments` currently reads the child collection without a query bound, and `signPreviews` falls back to the original when `previewPath` is absent. Add a bounded ready-metadata reader with one overflow sentinel and a preview-only signing option. Missing previews show a placeholder, never auto-download a 15 MiB original as a thumbnail. Preserve Playbook's independent attachment cap and existing adapter API. Do not introduce a second storage service or public URL field.

Signing, finalizing, deleting and refreshing an expired URL all recheck the session's owned parent. Failed uploads preserve usable existing thumbnails; failed originals have retry and close. Lazy-load thumbnail images; do not sign originals for all attachments at page load.

## M. FILLS CONTRACT

Fills are `Execution` or `FinancialExecution` facts: side, canonical decimal quantity/price, exact ISO instant, unique sequence, minor-unit fee, optional broker external ID and fingerprint. Fee is nullable for financial executions. Null means unavailable, not free. Preserve existing validators, including valid legacy rebate amounts; presentation must not clamp negatives.

Authoritative order is `compareExecutions`: instant in milliseconds, then sequence. Never sort by buy/sell, external ID, current array order, or locale-rendered time. Label timestamps with the account timezone while retaining exact instants for validation. Imported IDs/fingerprints are audit identities, not editable UI grouping rules.

SOL adds a server-used `summarizeFills` helper:

| Summary | Definition |
| --- | --- |
| Total bought / sold | Exact sums of positive quantities for each side, returned as decimal strings |
| Average buy / sell | Sum of `quantity × price` divided by that side's quantity using existing rational arithmetic; null when there are no fills for that side |
| Display rounding | Half-even conversion at supported domain precision; retain decimal strings and never round inputs or intermediate sums |
| Fill fee subtotal | Known only when every included fee is known; otherwise unavailable with known subtotal/counts clearly labeled if presented |
| Trade costs / result | Existing financial knowledge, separately labeled; other fees and independently reported totals need not equal the fill fee subtotal |

Average buy/sell summarizes sides, not entry/exit: for a short, sell opens and buy closes. Even on a long, all-buy average need not equal running remaining-position entry basis. Gross P&L must still come from trade derivation with contract multipliers and partial-close logic. CLAUDE displays both sets with distinct labels and never reconciles them by subtraction.

The Fills tab is read-only in this slice, with **Edit fills** opening the established trade editor. SOL preserves context and its optimistic trade revision checks. Metadata-only edits preserve financial basis and receipt history. Economic changes use `rebuildFinancialTradeForEdit`, require existing financial acknowledgment, preserve unavailable costs, invalidate incompatible reported/source-group knowledge and update existing account/day mutation generations through `updateTrade`. Do not replace unknown fees with zero, rewrite import identities, delete history, or silently reimport after editing. Original retained group evidence becomes historical where the current edit invalidates it. Account reassignment retains active-account, currency, market and capital-kind acknowledgment constraints.

Use a server-produced fill projection and complete server summary. If one trade has many executions, render bounded windows/pages of 100 fill rows; do not truncate the financial summary. Executions are embedded, so a trade document read still reads its complete stored execution array. UI virtualization is not a claim of separate Firestore fill pagination.

## N. JOURNAL CONTRACT

The new Journal form has exactly four fields: **Pre-Trade**, **During Trade**, **Post-Trade**, **Key Takeaway**. No global Journal, Linked to Daily Journal or View Daily Journal controls.

SOL creates a new independent document at `users/{uid}/trades/{tradeId}/journal/content`:

| Field | Contract |
| --- | --- |
| `schemaVersion` | `1` |
| `preTrade`, `duringTrade`, `postTrade`, `keyTakeaway` | String or null, each at most 1,000 UTF-16 code units |
| `revision` | Positive safe integer, beginning at 1 |
| `createdAt`, `updatedAt` | Server-generated timestamps, serialized as ISO instants |

The 1,000-character limit is an explicit new product decision; it does not change the legacy note's 5,000-character contract. Validate raw input length server-side before trimming; normalize blank content to null. Require exactly the four expected text fields plus revision metadata; reject client UID, timestamps, account changes and extra fields. UI counters use the same length definition.

Use explicit **Save journal**, one atomic update of all four fields, with no autosave. Creation requires `expectedRevision: null` and absence of the document; updates require the matching current revision. A transaction reads the owned parent trade and journal before writing. Concurrent changes return a conflict with the current revision; keep the local draft and offer reload/review before a deliberate retry. Failed saves retain drafts; success updates revision/timestamps and saved state. SOL supplies navigation protection for unsaved drafts; CLAUDE presents it.

Journal save does not rebuild the trade, change its revision, or bump account performance/cache mutation tokens. Journal ownership follows the parent trade's session owner. Include journal deletion in the existing trade deletion transaction so a concurrent save cannot recreate a journal for a deleted parent. Storage-object cleanup remains a separate existing screenshot concern.

Legacy `Trade.journal.notes` and `reviews/{tradeId}` are preserved. No automatic mapping from reflection/review prose into the four phases is reliable enough to authorize a migration. Their storage remains intact; the product access and single-trade Coach prose source follow King’s decision in J.

## O. PERFORMANCE LIMITS

| Operation | Required bound |
| --- | --- |
| List page | At most `size + 1` trade documents, maximum 51; at most one anchor and one opposite-side existence record |
| List related facts | Bounded distinct account/setup-revision resolution for displayed rows; no full setup-history read per row and no per-row screenshot signing |
| Total count | One filtered server aggregation; no trade bodies delivered to browser |
| Detail base | One verified trade, owned account, linked setup revision and bounded neighbour lookups; reuse within the request |
| Previous/Next | Two one-result queries; reuse current anchor; no full sequence fetch |
| Fills | Reuse the embedded executions already read server-side; serialize only current 100-row window and complete summary |
| Screenshots | Bounded ready metadata up to 20 plus overflow sentinel; previews only; one original on enlargement |
| Journal | One small journal document only when Journal is requested, or for explicitly resolved owned-trade Coach evidence (structured or typed; capped, fresh after reply reservation); caller batches/deduplicates subject lookups, with no reads inside fact builders and no aggregate/memory fanout; one parent check on writes |
| Import evidence | Lazy disclosure through existing bounded receipt/group readers |

Targets for normal client serialization are at most 128 KiB for a 50-row list and 64 KiB for the base detail projection, excluding explicitly lazy tab payloads and embedded image bytes. These are projection budgets, not permission to truncate financial facts or reject otherwise valid stored trades. Fail or paginate an oversized presentation payload honestly. Server verification must preserve existing enrichment limits and checks, including 256 joined receipts, 2,000,000 join bytes, ancestry depth 8, join batches of 16 and join concurrency 2 from `ENRICHMENT_LIMITS`; do not bypass expensive validation or fan out 50 unconstrained joins to meet a cosmetic latency target.

SOL must share the filtered query builder between list, count, anchor membership and neighbours. Add explicit document-ID tie ordering and both date directions. Audit `firestore.indexes.json` for supported equality combinations and sort directions, including merged equality behavior. Current indexes cover individual filters and several combinations, not proof that every new query is deployed. Verify the exact matrix in Firestore/staging, supply required composite indexes, and surface safe retryable missing-index errors. Do not silently load unfiltered trades and filter them in JavaScript. [Firestore index guidance](https://firebase.google.com/docs/firestore/query-data/index-overview)

Loading contract: preserve the app shell and bounded content geometry. SOL adds detail/edit loading coverage and local Suspense/pending boundaries for list results/count, Overview disclosure, Chart, Fills and Journal. A URL search-param change under the same route also needs explicit result-boundary pending feedback; `loading.tsx` alone is insufficient. Keep committed rows visibly stale and non-navigable while replacement results are pending, then replace atomically. Avoid showing stale rows under newly labeled filters without a pending indicator. Use stable-height widget/screenshot placeholders and only local action progress for uploads/saves. Announce completion/error accessibly, respect reduced motion, and preserve unsaved journal drafts during transitions.

Cache verified base reads only within a request, keyed by session UID and trade ID. Tab payloads may be reused in memory against trade/journal revision and screenshot freshness, with explicit invalidation after mutations. Never reuse private data across UIDs or cache signed URLs beyond expiry. Next's `router.refresh()` does not alone invalidate server caches; SOL owns revalidation after successful writes. Read the installed Next 16.3.4 guides under `node_modules/next/dist/docs` before code; params/searchParams and relevant server APIs are asynchronous in this checkout.

## P. SECURITY REQUIREMENTS

Every route, server action and tab-data endpoint derives UID from `getSessionUser()`. No client-supplied UID controls a collection path. Validate safe IDs before repository access; resolve account, trade, setup, journal parent and screenshot parent under that UID. Account filter IDs are filters, not authorization. Neighbour and count queries remain under the same user collection.

Keep `getTrade`/verified hydration checks for account/currency/capital/day integrity and enriched proofs. Do not project raw snapshots directly to the browser or use count/index-only shortcuts as authorization for reading a record. Fill facts are edited only through the validated parent trade transaction; there is no independently trusted fill endpoint.

Retain current deny-by-default client Firestore/Storage rules and Admin server access pattern. Upload/download signing is performed only after owned-parent checks, with actual file validation on finalize and finite expiry. Client filenames never become object paths. Journal actions require the parent in the transaction; trade deletion and journal deletion coordinate atomically. Screenshot cleanup failures must report partial cleanup honestly rather than claim atomic deletion across Firestore and object storage.

Financial and journal writes require revision conflict handling. Do not accept derived P&L, status, direction, currency or capital fields as writable facts. Server-render plain journal/audit text safely; do not treat imported text as HTML. Allowlist return URLs and widget configuration; do not propagate private account/journal fields to the external widget.

## Q. SOL TASKS

SOL implements these in order, supplying functional scaffolds and typed interfaces rather than visual polish:

1. Capture the current source baseline and reviewed importer prerequisites; preserve existing financial contracts and immutable checkpoint evidence.
2. Implement one strict list/context parser and href builder; add the bounded before/after query service, count and neighbour queries with shared filters/order/validation and required indexes.
3. Create serializable list, base-detail and tab projections plus `summarizeFills`; preserve existing accounting and financial knowledge helpers. Test precise partial/short/multiplier/null behavior.
4. Wire canonical list/detail/tab/edit URLs, row links, scroll return, pending boundaries and neighbour links. Preserve import/create/delete/review behavior. Keep existing page selection; because bulk delete currently caps at 25, reject selection of more than 25 with explicit feedback even on a 50-row page. Do not silently drop selected rows or expand deletion batch semantics.
5. Implement independent journal schema, validation, repository/action, revision conflicts, draft protection and deletion coordination.
6. Extract and migrate the shared screenshot viewer; add narrowly scoped bounded metadata and preview-only signing; preserve Playbook actions and upload pipeline.
7. Implement own-symbol requests with K’s approved continuous-futures qualification/refusal and official TradingView lazy adapter with unrestricted toolbar symbol search, cleanup, theme, loading/failure states and attribution. No quote provider or trading terminal.
8. Preserve stored legacy notes/reflection/reviews, remove retired product prose controls, and retain lazy financial audit access; verify that economics edits still invalidate/group/cache data correctly.
9. Publish finalized prop/action/DTO contracts, example fixtures and check results. Hand the stabilized files to CLAUDE only after correctness verification.

Suggested new public interfaces are `TradesListContext`, `TradeRowView`, `TradeDetailBaseView`, `TradeOverviewView`, `TradeChartView`, `TradeFillsView`, `TradeJournalView`, `TradePageView`, `TradeNeighbours`, and `JournalSaveResult`. The server page receives only the selected tab payload. The UI receives server-built detail, return and neighbour hrefs plus explicit known/unavailable values and mutation errors. Names can be adjusted during SOL's implementation, but behavior and ownership cannot change implicitly.

## R. CLAUDE TASKS

CLAUDE owns the three list compositions, four tab layouts, filter/pager presentation, status/coverage labels, journal form presentation, screenshots/chart composition, responsive hierarchy, accessibility and visual polish. It uses SOL's primitives and actions. It cannot rewrite domain/importer/server/query/cache architecture, calculate money, invent quotes, change sequence semantics, create a competing viewer, or alter DTO/action contracts without a documented contract update first.

Before implementation, visually inspect all seven references and current Vertsai in Chrome. Use Taste heavily through the installed `design-taste-frontend` skill, preserving Vertsai brand, existing theme tokens, rail, typography and accent language. References guide hierarchy rather than authorize unsupported controls or numbers. Default to 10 rows. Design mobile intentionally, including narrow tables/cards, tab overflow, journal keyboard behavior and image controls. Keep large screens grouped rather than stretching small facts across the entire viewport.

Every clickable control has a working result or explicit disabled/unavailable reason. Previous/Next must communicate its actual sequence. Charts and screenshot evidence remain visibly separate. Loading/empty/error/conflict/unavailable states are designed with the same care as populated states. Use smooth, interruptible navigation and reduced-motion alternatives without masking pending/error states.

After implementation, run the deepest applicable Impeccable critique and polish using the installed `impeccable` skill, then verify the real application in an isolated Chrome tab/window: 390px mobile, 768px tablet, 1440px desktop and 1920px wide screen; light/dark themes; long symbols/account names; partial open trades; unavailable/group-only money; empty/error states; all controls and browser Back/Forward. Maintain isolation from the user's other browser review. No unrelated global redesign in this slice.

## S. FILE OWNERSHIP

These are explicit allowlists, not permission to rewrite whole directories. New files listed here are proposed implementation locations; they do not yet exist. SOL first stabilizes and hands off presentation files. No simultaneous edits of the same file.

| Owner | Allowed paths and limits |
| --- | --- |
| Codex/Astra architecture | `docs/trades-rebuild-contract.md`; contract changes and review only in this phase |
| SOL new domain/query/view modules | `lib/trading/trades-presentation.ts`, `fill-summary.ts`, `trade-journal.ts`, `tradingview-symbols.ts`; `lib/trades-navigation.ts`; `lib/firestore/trades-view.ts`, `trade-journals.ts` |
| SOL existing core, narrow integration | `lib/firestore/trades.ts` for shared verified paging hooks and journal deletion; `lib/firestore/screenshots.ts` for bounded ready reads/preview-only signing; `lib/firestore/setup-examples.ts` only if adapter wiring requires it; `lib/trades-account.ts`, `lib/trade-row.ts` only for context/interaction compatibility; `firestore.indexes.json` for this query matrix |
| SOL routes/actions | `app/app/trades/page.tsx`, `[tradeId]/page.tsx`, `[tradeId]/edit/page.tsx`, `actions.ts`, `trades-loading.ts`, `loading.tsx`; new `[tradeId]/loading.tsx`, `[tradeId]/edit/loading.tsx`, `[tradeId]/journal-actions.ts`, `[tradeId]/tab-actions.ts` if needed |
| SOL functional primitives | New `components/app/media/ScreenshotViewer.tsx`, `components/app/trades/TradingViewChart.tsx`, `TradesNavigation.tsx`, `JournalController.tsx`; existing `TradeScreenshots.tsx`, `SetupScreenshotPreview.tsx` for migrations; `TradeForm.tsx` only for preserving edit return context |
| SOL tests | New `tests/trades-view.test.ts`, `trades-navigation.test.ts`, `trade-fill-summary.test.ts`, `trade-journal.test.ts`, `trade-journal-repository.test.ts`, `tradingview-symbols.test.ts`, `screenshot-viewer.test.ts`; existing `trade-paging.test.ts`, `trade-row.test.ts`, `trade-list-actions.test.ts`, `trades-ux.test.ts`, `trade-volume.test.ts`, `screenshots.test.ts`, `playbook-screenshots.test.ts`, `setup-examples.test.ts` only when assertions legitimately change |
| CLAUDE after handoff | New presentation files `components/app/trades/TradesWorkspace.tsx`, `TradesList.tsx`, `TradesFilters.tsx`, `TradesPager.tsx`, `TradeDetail.tsx`, `TradeOverview.tsx`, `TradeChartPanel.tsx`, `TradeFills.tsx`, `TradeJournalForm.tsx`, `TradesStates.tsx`, `trades.css`; after explicit SOL handoff, presentation-only parts of `TradesChrome.tsx`, `TradeFilters.tsx`, `TradeTable.tsx`, `TradeListSelection.tsx`, `TradesEntryLoading.tsx` and route/loading JSX |
| Read-only to CLAUDE | All `lib/**`, `firestore.indexes.json`, server actions, functional chart/navigation/journal/viewer primitives, upload pipeline and `TradeForm` validation |

For multi-file rows under one directory, each abbreviated filename belongs to the directory explicitly stated in that row. CLAUDE may add UI tests under `tests/trades-ui.test.ts`; SOL retains correctness tests. No wildcard authorization for importer or other product modules.

Out of scope for both implementation agents: `app/app/trades/import/**`, `components/app/import/**`, `lib/trading/import/**`, importer session/enrichment/group repositories, `.agent/importer/**`, historical checkpoint manifests/hash guards, Insights/Calendar/Development/Finance/Coach implementations, global auth/account rules, `firestore.rules`, `storage.rules`, `app/globals.css`, shared app/sidebar layouts, environment files, dependency/lock files and unrelated dirty work. Domain `trades.ts`, `trade-derivation.ts`, `executions.ts` and financial-knowledge helpers are reused read-only; a demonstrated missing domain primitive requires a narrow contract amendment, not a presentation rewrite.

The existing importer boundary freezes historical evidence and source hashes. Do not repair a failing historical hash test by replacing its pins or weakening financial assertions. If a necessary future core edit changes a currently pinned source, register a new follow-on baseline/supersession with the boundary owner while preserving the historical artifact. Prefer wrappers until that prerequisite is settled.

Before implementation, record staged, unstaged and untracked baseline separately. Preserve all unrelated changes. Do not reset, clean, stash, stage, commit or deploy them as part of this slice. Reuse the current reviewed state or create an isolated worktree from a baseline that explicitly includes required dirty prerequisites; an origin-default checkout would omit them. Agent order is **SOL → correctness and contract review → CLAUDE → visual verification → final integration review**. SOL owns imports/data wiring in shared route files; CLAUDE receives JSX slots only. Any overlap is transferred sequentially and reported, never edited concurrently.

## T. ACCEPTANCE CRITERIA

The implementation is complete only when all these are demonstrated:

1. Trade Log/Open/Closed use one validated query contract, default 10 and only 10/20/50 sizes. An 8,000-record fixture traverses beyond the old 200-cursor limit without loading the collection into the browser. Equal-day ties, both sorts, backward paging, empty pages and stale anchors behave as defined.
2. Filters intersect exactly as G specifies. Status is forced by Open/Closed, account ownership is checked, archived history remains readable, dates use recorded account days, and no unsupported screenshot filters appear.
3. Row, checkbox/menu/link, modified click and keyboard behavior work. Detail and edit preserve canonical return URL; explicit return and browser Back/Forward restore context and practical scroll. Neighbours cross page boundaries in the same sequence, disable at ends, and remain bounded queries.
4. Long, short, partial, flat/re-entry, crossing-fill, same-instant sequence and multiplier cases match existing builders. Known/unavailable/group-only/source-reported amounts preserve basis; no client financial calculation or fabricated live valuation exists. Mixed currency/capital money is never blended.
5. Fills show authoritative order, nullable fees and precise server summaries; side averages remain distinct from position basis. Existing metadata/economic edit protections, revision conflict, group invalidation and mutation generations pass relevant financial/import regression checks.
6. Overview contains facts and lazy audit access, with no chart, R invention or unrelated Insights cards. Chart/Fills/Journal payloads and widget assets do not all load on initial Overview. Persisted legacy notes/reflection/reviews remain unchanged; retired prose access is absent and Coach uses the independent Journal.
7. Every trade Chart uses its own symbol across all markets and currencies, with K’s exact approved continuous-futures exchange qualification. Unknown bare continuous futures are not embedded, honestly explain the missing exchange and retain the raw-symbol external link; explicit exchange-qualified symbols and stocks preserve their current behavior. Permitted official widgets allow unrestricted symbol/market search, interval controls, theme and responsive height. Branding remains visible. No verified-listing catalog, guessed exchange, replacement contract or demo symbol is introduced; provider messages and actual load failures remain honest. Equivalent refreshes preserve the iframe; actual configuration changes and Retry recreate it. No broker action, extracted quote API, unsupported historic centering or screenshot/chart conflation exists.
8. Trades and Playbook use one viewer primitive. Upload/finalize/refusal/delete, preview-only thumbnails, expired links, Escape, focus containment/return, fit/aspect ratio, mobile controls and failed-original retry pass. No original image is fetched just because a thumbnail is visible.
9. Journal has exactly four 1,000-character fields and independent timestamps/revision. Save, blank clearing, validation, conflict/draft preservation, unsaved-leave behavior and save-versus-parent-delete races pass. No global/daily journal feature appears and journal writes do not change trade/account accounting generations.
10. Foreign trade/account/cursor/journal/screenshot IDs cannot be read, signed, mutated or used for neighbours. Forged derived fields and unsafe return URLs are rejected. Enriched financial validation remains in every relevant reader.
11. Query read bounds, serialized payload budgets, required indexes and lazy loading are verified. Pending filter/pager/tab states preserve shell geometry and communicate stale content; count failure does not disable valid paging. Private caches and signed URLs remain correctly scoped and invalidated.
12. SOL runs meaningful focused tests and required repository checks (`npm test`, `npm run lint`, `npm run build`) against the final integrated state, documenting pre-existing failures separately without weakening tests. Historical importer gates follow their frozen contract and any registered successor baseline. CLAUDE completes Taste-driven design, deepest applicable Impeccable critique/polish and isolated Chrome verification at all specified sizes/themes.
13. Final diff contains only allowed changes. Unrelated staged/unstaged work is preserved. No full UI, migration, provider, deployment or data mutation is claimed complete by this architecture document.
