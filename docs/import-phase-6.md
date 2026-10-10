# Provider starting points and financial enrichment

This release adds three optional mapping starting points and an explicit financial enrichment workflow for existing imported stock executions. It preserves ordinary import identity, claim, worker, quota, approval, and financial authority behavior. Deployment and flag activation require a separate operator decision.

## Configured exports

- Trade The Pool desktop: the supported semicolon header profile, currency-tagged reported net, declared 12-hour timestamp and explicit timezone. Choose the visible currency-tagged amount transform parameters. Unknown fees remain unknown unless the export independently supplies complete authoritative execution cost.
- Trade The Pool web: the supported comma header profile, including the explicitly declared two-ASCII-space date/time separator. Source values are retained exactly. Review action, time, currency, fees, precision and split interpretation.
- IBKR Flex stock execution detail: one comma-separated header row, required `Symbol`, `Buy/Sell`, `Quantity`, `Price`, `Date/Time`, `CurrencyPrimary`; optional `Commission` requires `CommissionCurrency`. Configure `yyyy-MM-dd HH:mm:ss` with one ASCII space. Only STOCKS execution detail is supported; summaries, footers, cancellation/correction records and other asset profiles are refused. Commission is a component, never an inferred total cost. Proceeds and tax-lot realized amounts are not treated as reported net.

Starting points bind exact structural column ordinals and are advisory. Applying one copies a review draft, clears every current meaning/context/financial confirmation and saved-template marker, and increments the mapping revision atomically. It does not create financial authority, select a timezone, confirm an interpretation or import a row. The default generic mapping editor remains available. Extra ID columns and unsupported profiles require manual review rather than silent preprocessing.

For mapped commission, the optional denomination binding is part of the mapping digest and current confirmations. Every relevant source row must supply an explicit valid denomination equal to the effective source and destination currency, even if the financial amount is partial, advisory, malformed or unavailable. No currency conversion is performed.

## Explicit enrichment

Upload a richer export once into an owned generic review session. Review the mapping and current confirmations. Compare with existing trades to obtain bounded pages of complete units and global classifications. Matching uses existing canonical economic identities and execution claims; it never scans account history, creates trades, repairs claims or changes import IDs. Missing, partial, ambiguous, moved, manually edited, context-incompatible or conflicting units cannot be applied.

Open a current unit preview to compare existing and proposed financial knowledge in an explicit ISO currency. Known report, cost, net, precision, execution economics and numeric legacy values remain exact; unavailable facts may improve only from complete authoritative evidence. Unknown is distinct from explicit zero. Commission and other components are not summed into a total. A known contradictory amount blocks the unit instead of repairing it.

A source combined result remains combined unless the current explicit `realised-net-of-row-fee` rule is selected and separately acknowledged for the complete unit. The canonical allocation validator conserves every original reported amount and row fee with exact integer remainders. It does not allocate other components, invent individual outcomes, or reuse a combined amount as two individual amounts. Pending, incomplete or invalidated groups refuse enrichment.

Both acknowledgments begin unchecked. Listing, rule changes, refresh, account/session/unit changes, source mutations and ordinary-preview operations reset client authority. Apply performs one explicit request. A lost response triggers a read-only immutable receipt lookup, never an automatic mutation replay. Recovering a receipt needs neither the file nor a live session.

## Atomic storage and reads

The apply transaction revalidates owned active account, current context, source and interpretation, coverage/claims, complete targets, general revisions, economic projections, prior proof, groups, financial token and day generation. An active worker account lease fences publication; malformed locks fail closed and an expired valid lock is preserved. All reads precede writes and SDK retries remain bounded to five attempts.

Publication updates only authorized financial fields, execution fees, revision and timestamp. Arbitrary unrelated stored metadata, journal, setup, tags, claim documents and the ordinary trade mutation token remain exact. Full merged stored trade bytes count toward the transaction limit. Day changes subtract the old combined authority once and add new individual/combined authority once. The financial mutation token changes atomically even when lifetime net stays equal.

Financial version 3 retains the version 2 metric semantics plus an immutable receipt pointer. Source closures live once in bounded receipt shards, with exact old financial projections, original interpretation and current richer source evidence. Public decoded trade reads, pages, import indexes, rebuild and decoded-trade consumer paths validate the proof before exposing financial values. Index count/sum aggregates remain transaction-trusted nullable aliases; they do not scan receipts or independently detect corruption introduced directly outside supported writers. Corrupt or missing proofs refuse safely without falling back to legacy numbers. Existing v1/v2 jobs and constructors keep their accepted semantics.

History is evidence, not permission or current authority. An owned original account must still exist; archived accounts are permitted. Missing/inaccessible original accounts yield an unavailable historical projection without other member links. Same-currency moves and acknowledged economic edits retain the pointer as historical and invalidate source authority; cross-currency moves refuse. Metadata edits preserve the pointer exactly. Source/session/trade deletion does not independently delete the receipt.

## Resource and operational boundaries

Units: 2,000 maximum, 50 per page, 40 pages, response 256KB. Complete unit: 128 members, 100 identities, 32 affected days. Proof: 1.8MB, 30,000 nodes, at most three 600KB shards; root 16KB and trade financial body 48KB. Joins: 256 distinct receipts including ancestors, 2MB combined serialized proof bytes, batches16/concurrency2, ancestry8. At depth8 a further mutation refuses; current history remains readable. Transaction: 250 writes, 8MB total preflight payload. Existing envelope160KB, observation512 and Calendar40×200/8000 cap remain unchanged.

The reader schema is 3. `IMPORT_FINANCIAL_V2_WRITES_ENABLED` and `IMPORT_FINANCIAL_ENRICHMENT_ENABLED` must both be exactly `1` to publish enrichment; absent, empty, `0`, `true` and other values remain disabled. Existing fm2 and Insights key protocols remain unchanged: schema advancement plus the atomic financial token invalidates old response bases. Exact committed receipt retry and read-only receipt recovery remain available with flags disabled; retry does not invalidate caches again. Workers retain their separate default-disabled operational prerequisites.

No automatic enrichment, source rewriting, FX, arbitrary allocation, cost summation, live migration, independent receipt deletion, scheduler activation or Phase7 work is included. The verification packet records real in-memory source→approval→durable engine→enrichment→repository/consumer flows, bounded synthetic native Chrome desktop/mobile evidence, exact source hashes and all preserved gate commands. It does not claim production or physical-device execution.


## Audit corrections and authority boundaries

Known combined net is compared with the actual proposed active result: the new complete combined report, or the safe exact sum of every known proposed individual outcome after allocation. Historical invalidated descriptors cannot authorize a changed result. Every previously complete authoritative source metric and row fact remains exact under canonical execution identity; compensating changes in another row are conflicts.

A combined-only receipt can expose a read-only **allocation available** option for the same retained source when the fully validated explicit rule improves individual knowledge. **Review allocation option** requests a fresh current preview. Financial and allocation acknowledgments start unchecked; listing never creates authority or applies a change. Identical repeated authority is no-change, and both old and new receipt retries remain read-only.

Approval and receipt views expose all eight member metrics, plus source combined facts once. Changed commission, execution-fee and other-fee components are visible before acknowledgment, separately from an authoritative total. Reported versus computed gross and reported versus effective net stay distinct. Zero is explicit, missing/partial/group-only facts retain their unavailable reason, and components never imply a total. The complete comparison remains bounded; oversized output refuses rather than truncating changed facts.

Edited v3 records retain only validated historical receipt membership. Manual outcomes must match the existing current execution and explicit cost arithmetic; invalidated outcomes remain unavailable. Re-signed synthetic source reports, adjustments, precision bounds, group references, component contradictions and false aliases refuse every decoded public read and financial mutation. Actual day rebuild refuses before publishing a new generation, and decoded-trade Coach/Insights computations refuse a corrupt current projection under a changed token. Existing index aggregates and consumers based solely on transaction-trusted aggregate/rollup aliases share that trust boundary; a synthetic direct-database write without supported admission or token rotation is not an independent aggregate-proof or cache freshness event.
