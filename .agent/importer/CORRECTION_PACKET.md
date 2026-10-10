> Historical packet CLOSED by SLICE_10_ACCEPTANCE.md on 2026-10-07. The prior NOT ACCEPTED disposition below documents the pre-correction audit and is no longer current.

# Slice 10 final re-audit — consolidated correction packet

Disposition: NOT ACCEPTED. One P2 correction remains. Slice 11/12 must not start. This is a complete packet for the current independent audit, not an invitation for repeated mechanical review.

Audit used actual production code and named tests at HEAD b9b5ba2bf2952983e29457bf59d3ac1655d05c56, including generic evaluation/provenance, explicit-total mapping/confirmation changes, preview contracts, pure approval, session persistence, services/actions, and P/E/F/C/R/A/L/G tests. The four previously corrected issues hold: mapped price denomination remains authoritative evidence, file-currency confirmation remains attached to mapped currency provenance, contradictory receipt/view conditions tested are refused, and job-linked preview roots are refused before writes. No additional financial-authority, identity, account-isolation, approval, job-write, or resource/concurrency defect was identified.

## S10-FINAL-01 — retain wrapper diagnostics when replaying bounded validators

- **Severity:** P2 (acceptance blocker under the exact-diagnostics contract; import still fails closed).
- **Root cause:** The `diagnostic-limit` branch discards the entire `validateGenericImportEvidence` diagnostics array, then replays only provenance, canonical, and financial validators per row. `validateGenericImportEvidence` also appends `denominationConflicts(value)`, which is a separate exhaustive wrapper check. Those conflicts disappear from counts and suppression accounting whenever any underlying validator saturates its bounded diagnostic list.
- **Exact location:** `lib/trading/import/generic-evaluation.ts`, `evaluateGenericImport`, `if (checked.diagnostics.some(item => item.code === "diagnostic-limit"))`; related producer is `lib/trading/import/generic-provenance.ts`, `denominationConflicts` and `validateGenericImportEvidence`.
- **Reproduction:** Use `slice10Fixture` and `slice10MappedPriceDenomination`. CSV header is `Timestamp,Symbol,Action,Quantity,Price,Currency,Commission,Execution fee,Other fee,Total,Price denomination`. Every data row is `bad,AAPL,Buy,2,100,USD,1,1.5,0.5,3,CAD`. One row independently reproduced 7 blocking diagnostics: 1 provenance-invalid, 1 timestamp-malformed, 4 financial-scope-invalid, and 1 denomination-conflict. Repeat for 300 rows to cross the validator limit. The 300-row runtime reproduction completed successfully (exec session 37975, Node process 3662): current evaluation reports 1,800 blocking reasons and 1,544 suppressed, with zero returned denomination-conflict entries; raw evidence validation retains all 300 denomination conflicts. Thus the correct total is 2,100 actual reasons and 1,844 suppressed at the 256 returned limit. Both one-row and 300-row current results are independently observed. No work may be produced in either case.
- **Violated invariant:** Slice 10 contract's exhaustive evidence, explicit denomination conflict diagnostics, and accurate actual-reason/suppression counts: only the returned diagnostic list may be clipped, not the underlying counted reasons.
- **Exact required behavior:** Preserve every wrapper-level denomination conflict exactly once when bounded validators are replayed. Count all actual reasons before applying the existing 256 returned-diagnostic limit. Never count `diagnostic-limit` sentinel markers as actual reasons. Preserve deterministic ordering, returned-list bound, result-digest binding, rejected counts, blocked state, and null normalized plan. Do not double-count conflicts in the ordinary non-suppressed path.
- **Implementation boundaries:** Prefer a narrow change in `generic-evaluation.ts` carrying the independent wrapper diagnostics through the replay branch. A small internal helper refactor in `generic-provenance.ts` is allowed only if necessary to avoid divergent checks; do not expand authenticated or repository public surfaces. Do not modify accepted Phase 1/2 validators or financial policy.
- **Tests required:** Extend E15 with the above mixed invalid-timestamp/denomination fixture. Verify one-row control = 7, 300-row total = 2,100, 256 returned, 1,844 suppressed, canonical blocked, no financial-complete state, null work/plan. Include a denomination-only non-saturating control to prove no double counting. Exercise durable publication/read of a suppressed blocked receipt (may use a smaller fixture just beyond the canonical diagnostic threshold) and verify counts survive receipt/browser projection, no pages/work, and no trade/job/claim/rollup writes. Retain all existing E15 timestamp-only assertions (1,800 / 1,544), all earlier four correction regressions, and the original named test inventory; expand subcases instead of deleting coverage.
- **What must not change:** Existing total-cost authority/decomposition, currency/provenance/confirmation semantics, all seven/eight direct provenance anchors, identities, reconstruction, legacy bridge, claims, source retention, account authentication/isolation, resource limits, pure approval, transaction boundaries, no job handoff in Slice 10, browser Firestore denial, TTP and Calendar protection, unrelated Account/coach/QA work.
- **Acceptance criteria:** Above controls pass; all existing Slice 10 named tests and accepted/foundation/legacy commands pass; unchanged TypeScript command passes; targeted ESLint has zero errors/warnings; whitespace and historical/accepted hash checks pass. Full-suite failures are classified with evidence, including the known Account harness mismatch and any execution-timeout rerun. Refresh only authorized candidate hashes after validation. Final independent milestone acceptance follows the complete correction/gate, not intermediate fix steps.

## Exact correction allowlist

- `lib/trading/import/generic-evaluation.ts`
- `lib/trading/import/generic-provenance.ts` (only if the small shared diagnostic helper is necessary)
- `tests/import-phase-3-generic-evaluation.test.ts`
- `tests/import-phase-3-session-preview-repository.test.ts`
- `tests/helpers/import-phase-3-slice-10.ts` (only a narrowly reusable regression fixture if needed)
- `tests/fixtures/import-phase-3-slice-10-hashes.json` (only hashes of authorized changed candidate files)
- `docs/import-phase-3-slice-10.md` (record correction/evidence)
- `.agent/importer/**`

No staging, commit, push, deploy, production write, or historical artifact alteration. The exact pre-existing focused command arrays and historical hashes remain authoritative.

## Continuation

After this correction and complete validation, request final milestone acceptance once. The authoritative baseline artifact and repo roadmap do not contain an implementable Slice 11 saved-mapping/handoff contract in the inspected files; architecture must be reconstructed/defined after Slice 10 acceptance before Sol begins Slice 11. This packet authorizes no Slice 11 implementation.

Current active packet: `PHASE_3_CORRECTION_PACKET.md`, SHA256 7264b885163d45bcda40a5db78d0206910818640ff89ca991a8ffbeef626749c. WholePhase3 not yet accepted. P3-F1/P1 verified preview currency and P3-F2/P2 ordered transform controls; prior Slice10 corrections remain closed historical evidence.


## Current whole-Phase4 consolidated audit packet

Authoritative packet: `PHASE_4_CORRECTION_PACKET.md`, SHA256 `5f9ead51739b6518195c0c0d52274afe982abf2db4a588b3740878f8200b166d`. P4-F1/F2/F3 are required together; no Phase4 acceptance yet. Exact narrow scope, independent reproductions, invariants and complete correction gates are in that packet. Historical findings above remain preserved. Sol owns all implementation/tests/mechanical loops; Astra final acceptance follows the complete corrected gate.


Whole Phase4 final disposition: P4-F1/P4-F2/P4-F3 CLOSED by PHASE_4_ACCEPTANCE.md. Historical packet/reproductions preserved. No pending corrections; HUMAN_CHECKPOINT.
