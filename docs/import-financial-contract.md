# Import financial contract and next phase

## Phase 2 provider-neutral domain contract

Phase 2 now represents the future requirements below as pure domain contracts in
`financial-observations.ts` and `financial-groups.ts`. A known amount (including explicit
zero), missing source value, source-declared unknown, unresolved interpretation, and
malformed value are distinct. Observations carry separate report and financial-fact identities,
denomination, scope, relationship (charge, measurement, or total), authority, basis,
completeness, components and provenance. Repeated reports of one fact cannot double count,
and separate charges cannot collapse merely because their values match. Group evidence can remain group-only; exact
allocations must conserve the authoritative amount, resolve every member against its
account/time/day context, and carry source or user-confirmed attribution evidence. Exact
arithmetic alone cannot authorize an allocation or invent cross-day attribution.
Allocation authority covers the complete group and observation evidence, not only the
numeric allocation rows, and therefore becomes stale when membership or financial evidence
changes. Totals and the components they cover cannot both contribute or be allocated.

These types are not new production financial writes. The strict legacy bridge still
requires known execution costs and refuses unknown fees, group evidence, currency mismatch,
and other states the current schema cannot retain. Existing numeric fees remain known
historical values. Phase 5 still owns readers-before-writers, persisted completeness,
aggregation behavior, and fee-less desktop enablement.

## Current supported contract

TTP parser version 3 accepts the existing labelled-money web exports and the verified
numeric-money web variant. Numeric money requires an explicit confirmation of the
destination account's currency on both preview and commit. Labelled currencies must
still agree. Confirmation is recorded among import warnings; it is not inferred from
the account alone. Detection signatures are unchanged.

Every persisted execution still has a known numeric fee. Explicit zero is accepted;
missing or malformed fees are refused. The desktop export without Execution fee is
recognized but not enabled. No nullable-fee or financial-group schema is introduced.

Any unreadable source row blocks the import before reconstruction: skipping a fill
can change position boundaries. An incomplete reported-P&L total is withheld, with a
warning; complete executions and fees can still support derived net. Unsupported
split-report semantics likewise withhold the affected reported totals. No partial
reported result is adopted as a rounding correction.

Non-economic edits preserve the already validated persisted net result and its basis,
bound and adjustment. Financial inputs that actually change are rebuilt under the
existing derivation policy. Historical records are not automatically recalculated.

Phase 1 replaces account-history scans with transactional execution claims and durable
jobs. Historical coverage must be explicitly prepared before imports use the index.
Ambiguous overlaps are refused, not merged. Existing execution fingerprints and ordinary
trade IDs remain unchanged; additional identical same-second positions receive distinct
occurrence identities. See import-phase-1.md for coverage, concurrency and recovery.
Calendar's 200 x 40 limit remains independent and unchanged.

## Fee-unknown records: requirements before enabling writes

Use a versioned financial-observation contract, not an unqualified nullable fee:

- distinguish known amount (including zero), not supplied, incomplete, and unresolved
  allocation; invalid data is a refusal, not an unknown value;
- record currency, source, granularity, report completeness, price precision and the
  financial allocation policy; preserve per-source-row reported amounts durably;
- permit authoritative reported net independently of fee availability. Do not invent a
  gross-minus-fees identity or call a missing-fee difference a rounding adjustment;
- keep gross computed from rounded export prices distinct from exact broker gross;
- version readers before writers. Old numeric fees remain known historical numeric
  values; do not reinterpret historical zero or silently repair old P&L;
- preserve source basis through note edits, account moves and economic edits, with an
  explicit invalidation/reverification rule for the latter;
- audit Firestore validation, trade forms/drafts, trade details, account/day rollups,
  Calendar, equity, evaluation, outcomes, profit factor and setup/weekday metrics.
  Unknowns must never become zero or complete aggregates.

The verified desktop pair contains a reversal whose single reported net belongs to
two reconstructed positions. Without the fee allocation their combined net is known,
but their individual results are underdetermined. Preserve one linked financial group
and its source observations; never duplicate the amount or assign it arbitrarily to
one trade. Individual outcomes stay unavailable. Cross-day groups require an explicit
canonical trading-day attribution contract before contributing to daily totals.

UI: display "Fees: Not provided by broker" separately from "Net P&L: Reported by broker".
For groups, show the combined known result and unavailable individual allocation.
Outcome statistics need coverage counts; financial and pagination completeness are
separate. Future AI features and exports must carry these states, not impute fees.

## Enrichment contract

A richer web export must not overwrite an existing desktop import automatically.
Match stable source/execution identities and account/currency, verify compatible
membership and figures, retain both evidence sources, and use optimistic transactional
revision checks. Conflicting evidence requires review. Apply any accepted change and
its day-rollup delta atomically. Do not change trade IDs because financial knowledge or
parser/schema version changed. Existing deterministic retries currently skip records;
they do not repair earlier split-P&L errors.

Implement this in phases: observation model and backward-compatible readers; complete
non-reversal reported-net records; linked-group accounting and metric completeness;
UI and edit round trips; conflict-checked enrichment and separately authorized repairs.
Require old/new schema, ownership, currency, unknown/zero, reversals, cross-day groups,
deduplication, edits and aggregation tests before enabling fee-unknown writes.
