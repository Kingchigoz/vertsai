# Import Phase 2: provider-neutral semantic contracts

Phase 2 defines the boundary after a CSV mapping is confirmed and before reconstruction.
It is deliberately independent of broker recognition. A provider preset, a providerless
generic mapping, and a saved mapping all produce the same `CanonicalSourceEventCandidate`.
Origin and provenance explain an interpretation but do not distinguish executions.

This phase contains pure, versioned domain contracts. It adds no Firestore collections,
indexes, rules, production writes, mapping screens, workers, or new provider support. The
Phase 1 normalized plan is unchanged. Current TTP imports continue through their legacy
path; future mapping orchestration can use the strict legacy bridge only when a canonical
result is losslessly representable by that path.

## Evidence and execution contract

`Evidence<T>` has five explicit states: known, missing, unknown, unresolved, and malformed.
Known zero is a known value. Missing means the source has no value; unknown means the
source says it cannot provide one; unresolved needs configuration or user input; malformed
is invalid source data. No reducer may convert the latter four states to zero.

An execution candidate carries a source event reference, total accepted ordering,
timestamp evidence, a market-specific instrument identity, action, positive quantity and
unit, price and denomination, issuer-scoped external identifiers, financial observation
references, bounded provenance references, and bounded scalar extensions. Fields needed
for a valid execution are blocking when unresolved. Venue/security identifiers and source
IDs are optional evidence. Currency is conditionally required by the financial or legacy
projection being attempted.

Action has a buy/sell side plus an explicit `open`, `close`, or `unspecified` position
effect. SELL SHORT maps to sell/open and BUY TO COVER to buy/close only when the mapping
or provider semantics establish that meaning. Signed quantities are interpreted only by
an explicit mapping policy; a sign contradicting the mapped action blocks the row.

## Time and trading day

Canonical time is an exact UTC epoch-nanosecond string plus an ISO instant and precision.
Inputs may contain an explicit offset, an explicitly confirmed IANA source timezone, or an
explicit epoch unit. Local wall clocks never silently inherit account/browser/server time.
DST gaps are refused rather than shifted. DST folds require an earlier/later decision and
non-hour transitions are handled. Up to nanosecond source precision survives the contract.
The single supported range is `0001-01-01T00:00:00.000000000Z` through
`9999-12-31T23:59:59.999999999Z`, inclusive. Canonical values retain the original
offset/local/epoch evidence and validation re-resolves that evidence, including the DST
fold. Historical sub-minute zone offsets fail explicitly until representable losslessly.
Financial groups use this same strict parser rather than `Date.parse`.
The current execution store supports milliseconds, so the legacy bridge refuses meaningful
sub-millisecond precision. Canonical `tradingDay` remains an account-policy derivation after
instant resolution; Phase 2 does not change it.

## Currency and financial evidence

Prices and financial amounts carry explicit denominations. Currency may come from a row,
confirmed file configuration, or a versioned preset; account currency is not an implicit
source fact. Mixed-currency evidence remains separated. Phase 2 never performs FX.

Financial observations are scoped to an execution, reconstructed trade, financial group,
or source file. They distinguish commission, execution fee, other fee, total cost, reported
gross/net, and calculated gross/net. Each observation records availability, denomination,
basis, authority, completeness, provenance, and included component references. An observation
identifier names a report, while a separate fact identifier names the charge, measurement, or
total being reported. Repeated reports of one fact therefore converge without collapsing
separate equal-valued charges. Known totals suppress
their declared components for addition, preventing component/total double counting.
Conflicting complete authoritative observations fail independent of input order. Equal
component charges remain distinct; component presence alone does not prove total-cost completeness.

Financial groups preserve provider-neutral group-level evidence that cannot be attributed
to one trade. They have account scope, bounded members, canonical member trading days,
observations, membership completeness, and an attribution state. Exact allocations must
conserve each known group amount, but arithmetic alone never proves attribution. Allocated
groups require complete resolved membership plus source provenance or a semantically bound
user confirmation. Target account, instant, and trading day must match resolved context.
Allocation authority is bound to the complete group semantics: membership, referenced
observations and their financial evidence, temporal/day evidence, and the allocation rows.
Changing any of those inputs makes prior authority stale. A covered component and its total
are one additive result and cannot both be allocated.
Execution members are revalidated as canonical events, and their trading days are derived
again from the explicit account timezone and day-boundary policy; a merely nearby or
caller-supplied date is not attribution evidence. Reconstructed-trade members additionally
require an explicitly validated trade reference.
A cross-day group remains unattributed unless authoritative allocations establish its day
contributions. Phase 2 does not persist groups or enable the
fee-less TTP desktop format; that is Phase 5.

## Instruments

The discriminated instrument union separates stocks, options, futures, forex, CFDs, and
crypto. Contract-defining attributes (for example option expiry/strike/right and futures
contract month) are identity data, not nullable stock fields. Phase 2 validates and retains
these shapes but does not add reconstruction support. The legacy bridge gates non-stock
events before the current engine so distinct contracts cannot collapse to a display symbol.

## Mapping, schema, and provenance

The mapping specification is declarative and bounded. It maps a source column, an explicit
confirmed constant, or a bounded composition to a canonical target. Its closed transform
set contains only string/decimal normalization operations; executable code, arbitrary
regular expressions, and recursive transforms are not accepted. It includes explicit time,
currency, action/sign, and fee semantics. Phase 3 will infer and edit specifications; Phase
2 only validates them.
An executable execution mapping must establish market and quantity-unit semantics as well
as action, quantity, price, time, and the market-specific instrument identity fields. A
mapping marked optional or unavailable does not satisfy a required target. File currency
cannot simultaneously claim mixed row currencies.
Confirmation does not make an impossible constant executable: constant values are checked
against the same canonical target semantics before readiness is granted. Action tokens use
one NFKC/case/whitespace normalization rule for digesting, duplicate detection, and runtime
interpretation.

Schema fingerprints use delimiter plus ordered NFKC/whitespace-normalized headers for safe
reuse. A looser matching fingerprint is suggestion-only. Reordering, adding, removing, or
renaming a column requires reconfirmation, and collisions after loose header normalization
are reported. Saved mapping ownership/persistence and UI are Phase 3.

Provenance can bind a canonical value to a source artifact digest, source ordinal/line,
bounded column ordinals/lexemes, mapping digest/version, preset version, and current user
confirmation. Confirmations bind exact kind, target, context, accepted value, structural
schema, mapping digest, and positive revision. A confirmation for one currency or timezone
cannot authorize another field. Mapping digests cover canonical semantic configuration,
not confirmation-reference names, origin labels, or irrelevant collection ordering.
The Phase 2 provenance validator also receives the declarative mapping specification and
checks its semantic digest, target, exact input-column ordinals, closed transforms, and
derived canonical value before accepting a provenance record. File-level constants carry
no invented row-column evidence. Direct currency evidence must agree with the normalized
currency after harmless spelling normalization. A matching currency confirmation does not
correct explicit contradictory source currency or authorize FX. This Phase 2 contract has
no source-correction override representation; contradictory source evidence is refused.
Missing source currency can be resolved only with an exact current currency confirmation.
Source-reported financial allocations additionally bind provenance to the exact group and
allocation digest, including resolved member identity, time, day policy, and financial facts.
Entire raw rows are neither required nor persisted by this contract.
For confirmations whose accepted value is itself the canonical value (such as currency or a
confirmed constant), provenance must retain that same normalized value; caller-supplied
expectations cannot authorize a contradictory result.

## Validation and identity

Diagnostics have stable codes, blocking/warning severity, file/mapping/row/capability
scope, and categories for needs-input, insufficient data, invalid data, unsupported current
capability, and resource exhaustion. Unrecognized provider is not an error category.

The legacy bridge projects only losslessly compatible stock executions with millisecond
timestamps, share quantities, confirmed account currency, known execution costs, and
no external identifiers that would lose issuer/scope. Unknown fees are refused, while explicit zero remains zero.
Only an authoritative execution-scoped reported net can populate the old reported-P&L
field. Unsupported group evidence, non-stock instruments, sub-millisecond instants,
currency mismatches, issuer-scoped IDs that the legacy source shape cannot retain, and
unrepresentable money fail closed.

The bridge deliberately excludes filename, fees, P&L, mapping origin, preset recognition,
and provenance from Phase 1 execution identity. Equivalent evidence from generic, preset,
and saved-mapping interpretations therefore converges before reconstruction and claims.

## Provisional resource ceilings

Untrusted contracts first pass an iterative JSON-shape guard that rejects exotic prototypes,
accessors, sparse arrays, cycles, non-finite numbers, and unsupported runtime values. The
guard counts the exact encoded JSON bytes, including escapes. The aggregate validated JSON
budget is 16 MiB; all reference/member/transform/composition edges
are limited to 256,000; observation edges to 128,000; graph depth to 64; confirmations to
1,024; transforms and per-value confirmation references to 8; decimal lexemes to 128
characters; epoch integers to 32 characters; and diagnostics to 256 plus a limit marker.
Financial dependency depth is computed iteratively and is independent of input order.
Exceeding a ceiling blocks dependent semantic work rather than truncating evidence. These are hard safety boundaries, not
final launch-size commitments; load testing will inform documented launch limits.

## Deferred work

- Phase 3: parser inspection orchestration, mapping inference/confirmation/editing,
  preview workflow, saved mapping persistence, and upload retention.
- Phase 4: automatic workers, scheduling, production progress UX, and job pagination.
- Phase 5: versioned persisted financial completeness, unknown fees, group-level results,
  completeness-aware readers/aggregates, and fee-less TTP desktop support.
- Phase 6: provider accelerators, additional providers, and conflict-checked enrichment.
