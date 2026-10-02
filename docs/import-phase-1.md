# Import Phase 1: correctness and processing foundations

Generic CSV import is the primary architecture. This phase supplies provider-neutral
parsing, source-event identity evidence, indexed claims and durable job accounting.
It does not implement mapping, unknown financial values, enrichment, or a worker queue.
TTP uses the same foundation while retaining its existing adapter and financial policy.

## Identity contract

SourceEventIdentity version 1 records an instrument namespace, symbol/instant/side family
as a digest, an event-evidence digest (including canonical quantity/price and external ID),
an ordered normalized stream digest, occurrence within the family, family multiplicity,
and the reconstructed trade IDs allowed to consume the source event. The instrument
namespace parameter is an extension boundary; the current execution-only importer passes
its existing market. A full per-event Instrument contract belongs to Phase 2.

Financial values, filenames and provider names do not distinguish executions. Richer
IDs/prices remain evidence requiring matching within the same family, not a way around
an existing claim. No financial enrichment is performed.

The old collision occurred because fingerprint occurrence numbering restarted in each
trade. Two identical round trips inside one timestamp produced identical trade hashes.
Stored execution fingerprints remain unchanged for backward compatibility. Reconstruction
now assigns distinct deterministic occurrence suffixes to repeated trade hash material
across the source. Ordinary historical IDs, including reversals, remain unchanged.

Repeated observations in the same stream retain distinct occurrences. Across different
streams, only unambiguous singleton evidence can match automatically. Ambiguous repeated
observations, changed source IDs/prices, partial overlaps, or incompatible reconstruction
are blocked with identity-ambiguous. There is no guessed match and no conflict UI in
Phase 1. Identical evidence cannot prove which of indistinguishable observations a shorter
file contains. A future confirmed identity-resolution record will address those cases.

## Persistence and concurrency

All paths are beneath the authenticated UID:

- users/{uid}/imports/{jobId}: immutable plan digest, expected/prepared/processed work,
  committed and duplicate counts, state, attempts, timestamps, safe failure code.
- .../imports/{jobId}/plan/{shard}: complete immutable normalized work, stored in
  bounded shards atomically with the job so continuation never needs the CSV again.
- .../imports/{jobId}/items/{ordinal}: immutable normalized work and its digest,
  pending/committed/duplicate outcome and resolved trade ID.
- .../accounts/{accountId}/importIdentity/coverage: published claim generation and
  matching account tradeMutationToken, backfill cursor and count.
- .../accounts/{accountId}/executionClaims/{digest(generation,family)}: bounded source
  observation bindings and consuming trade IDs. No raw CSV rows are stored here.

Job identity hashes the destination and approved normalized work, not the filename or
request. Financially changed work creates a separate review/job attempt but retains
execution/trade identity; conflicting money is refused. Existing records are not repaired.

State transitions: preparing -> ready -> applying -> completed. Storage interruption
sets retryable-failure; a retry continues applying. An identity/financial conflict sets
failed, a terminal state for that immutable plan. Preparing and applying also survive
process death without a catch handler: durable item outcomes remain authoritative.

Completed means processed == expected and processed == committed + duplicates, with
every outcome committed atomically alongside its claims and any Trade/day/account writes.
The final item publishes completion in that same transaction. Manifest preparation also
uses transactions; an incomplete manifest cannot apply any trades. Items apply in order.

Phase 1 runs bounded synchronous passes. A larger job explicitly reports progress and
resumes by job ID from its durable plan; the source file is uploaded once and is never
needed to advance accepted work. Phase 4 will schedule these same durable units with
workers. Owner-scoped discovery makes a lost HTTP response recoverable after reload. A
preference-save failure after completion cannot change the financial/job outcome.

Claim reads and writes share the Trade transaction. Concurrent imports conflict/retry
on the same family and account coverage token; exact retries read item outcomes without
incrementing counts. Independent accounts/users have independent claim/job namespaces.
No request-local lock is used. A distributed worker lease is deferred to Phase 4; database
transactions already prevent duplicate committed ownership in Phase 1.

## Legacy coverage (no production migration executed)

Normal preview/commit performs direct indexed claim lookups. An account without coverage
is automatically usable only if a transaction proves its trade query empty (limit 1).
Otherwise imports refuse with identity-coverage-required.

backfillImportCoveragePage is an explicit server maintenance function, never an import
fallback. Each invocation validates/indexes one historical trade and uses a limit-2
account-scoped document-ID query to establish whether another page exists. It does not
rewrite Trades, P&L, IDs, setup links, or trading days. It publishes complete coverage only
after reaching the end under the unchanged account mutation token. A concurrent mutation
requires an explicit restart into a fresh generation; stale generations are never read.
Historical records that exceed the per-position budget or contain ambiguous multiplicity
require review. Lost original reversal provenance is not invented from stored split fills.

Manual create/delete and identity-affecting edits change tradeMutationToken. Identity is
account, market, symbol and execution membership/order/timestamp/side/quantity/price/
external ID. Setup, journal, tags, screenshots, fees and financial provenance do not
invalidate coverage. Modern imports rebuild from immutable job-item evidence; an edited
execution whose original evidence no longer describes it requires explicit claim review
rather than publishing guessed coverage.
Old generation cleanup is separate maintenance and is not performed by this patch.

## Provisional engineering circuit breakers and instrumentation

These are hard safety boundaries for Phase 1, NOT measured final launch limits:

- CSV: 2 MiB UTF-8, 20,000 data records, 128 columns, 32,768 characters/cell,
  500,000 cells. Decoder replacement characters and NUL are refused.
- Strict quoted-record scanner supports escaped quotes, embedded newlines and BOM;
  rejects malformed quotes, inconsistent widths and duplicate named headers.
- At most four bounded header probes plus one full scan per readCsv call. Returned
  metrics include bytes, records/cells, maximum widths and scanned characters. Initial
  structural-pass metrics are carried into the job (not raw rows). Adapter calls may
  perform additional bounded parses; these metrics describe the structural pass only.
- Import: 2,000 work items, 100 execution identities/item, 100 bindings/claim,
  200,000 serialized bytes/item, 4,000,000 bytes/manifest, 1,000,000 serialized claim-write bytes/transaction,
  2,000,000 serialized preview bytes.
- Durable plan shards are at most 700,000 serialized bytes. Manifest/application passes
  each stop after 50 items or 15 seconds between items.
  An in-flight SDK transaction has its own timeout; it is never declared rolled back
  merely because the HTTP request expired.
- Server Action transport: 2200kb to accommodate the CSV ceiling plus multipart overhead.

Normal lookup cost is proportional to incoming items and their distinct families: two
coverage/account reads plus at most 100 claim reads/item; an unindexed account adds one
limit-1 existence query. New item application adds job/item, owned account, existing Trade
and day reads. Writes are at most 100 claim documents plus the Trade, applicable day/account
updates, coverage, item and job. Byte ceilings also apply. Manifest preparation writes an
item and updates its job in each transaction. Shared account/day writes can contend and
must be measured before launch; there is no claim of 600-user load certification here.

Single-field indexing exemptions cover executionClaims.bindings and items.work because
those payloads are accessed by document ID, not queried. Existing Calendar indexes and
200 x 40 protection are unchanged. Browser Firestore remains deny-all.

Tests use real repositories against an optimistic transactional in-memory Firestore
boundary with conflict retries and failure injection. No live database credentials are
loaded. This validates application invariants, not real-service latency or throughput.
Production workload/rate limits and durable scheduling remain later launch validation.
