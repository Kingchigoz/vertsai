# Accepted importer invariants

PERMANENT IMPORTER INVARIANTS
==================================================

Preserve all accepted Phase 1 and Phase 2 behavior.

The generic CSV importer is the primary architecture.

Provider adapters/presets are optional accelerators only.

Pipeline:

CSV upload
→ safe parse
→ inspect headers/sample rows
→ suggest mapping
→ user confirms/edits mapping/context
→ provider-neutral canonical events
→ validation
→ trade reconstruction
→ financial observations/completeness
→ preview/correction
→ identity/duplicate resolution
→ durable/resumable import
→ account-scoped persistence

Unknown legitimate mappable formats must go to mapping UX, not "unsupported broker."

UPLOAD ONCE invariant:

After accepted upload + durable job, never require the user to reselect/reupload the file.

UNKNOWN != ZERO.

Never silently convert unknown/missing financial data into zero.

No implicit FX.

Preserve source currency unless explicitly confirmed.

No implicit fee summation.

Commission, execution fee, and other fee components must never automatically create authoritative total cost.

Explicit total-cost authority is required.

Provider recognition does not create financial authority.

Arithmetic equality does not create financial authority.

Zero does not create authority.

Preserve:

- provenance
- explicit confirmation binding
- completeness semantics
- exact decomposition semantics
- no double counting
- conservative instrument identity
- execution identity separate from financial facts
- bounded parsing
- bounded resources
- durable sessions
- indexed claims
- overlap/retry protection
- account ownership
- authenticated boundaries
- browser Firestore denial
- tradingDay semantics
- legacy bridge compatibility
- Calendar 8,000-trade protection

Do not weaken any accepted security, identity, persistence, financial, or resource invariant.

==================================================
