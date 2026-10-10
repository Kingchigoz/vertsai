# Whole Phase 4 independent audit — consolidated corrections

Disposition: **PHASE4 NOT ACCEPTED — CORRECTIONS REQUIRED**. This is the first independent whole-phase audit of the final candidate, not acceptance of the earlier self-review candidate. All three findings below are required. Sol owns the complete correction/test loop; return for one final independent phase acceptance only after the entire packet and gates are complete. No Phase5 definition or work.

## Exact reviewed candidate

- HEAD: `ffa03c9c743e2684e603d157f5d20ebdfe94a7ad`; staging empty as recorded and independently verified by root.
- Contract `.agent/importer/PHASE_4_CONTRACT.md`: `d78d0c35fd22f488f1f1205cd64e21ece91ad885ce4461f368e870ef38cdaa5d`.
- Audit request: `622eb4a96f34c10f52711c6fc9e330fd19440bcd95fd955c9a176a33e973f364`.
- Candidate manifest `tests/fixtures/import-phase-4-hashes.json`: `b57a6cee526402397f6d6b777e4ccec6451b60fccb9e0c81ae825d933b171b1b`.
- Verification `.agent/importer/PHASE_4_VERIFICATION.json`: `ae35e0dbdd9a6d92c3d23972cfdecfe2a0342262ad4b12939efdd4f6a815c91c`.
- Exact 47-file candidate diff: `3ad4455058921e34d58cb44c0699af88c1a88543da29ed79e286ba2f6d556550`.
- Independent checks and actual-log/screenshot/source bindings: `PHASE_4_AUDIT_EVIDENCE.json`.
- Independent executable reproductions: `PHASE_4_AUDIT_CONTROLS.mts`; actual output `PHASE_4_AUDIT_CONTROLS.log`. Run from repository root with `node --experimental-strip-types .agent/importer/PHASE_4_AUDIT_CONTROLS.mts`. This historical control intentionally asserts the defective candidate and is not the corrected regression suite.

The auditor inspected the actual queue/control/engine/progress/archive/retention/action/UI code and tests, scoped diff and operational configuration. All47 submitted review-file hashes match. Independently executed existing controls W3.06, W3.07, W3.09, W4.05 and both authoritative hash guards:6/6 pass. Actual recorded logs independently parse to the supplied44/46/65/120/196/211/179/270/258/9 passing gates and full3267/3268, with the sole unchanged Account harness leaf. No redundant full run was performed. All20 screenshot byte hashes match; representative actual desktop/mobile queued, running, paused/consent, retry-blocked, completed/history and archived captures were visually inspected. They support the recorded layout/keyboard/consent results but do not cover the restored-context/coverage states identified below.

No new defect was found in immutable financial authority/denomination/provenance, accepted mapping/confirmation/approval, owner-scoped action authentication, bounded history projection, shared lease mutation fencing, atomic source archive/quota release, old-URL archive recovery, unknown-zero/FX/cost semantics, TTP or Calendar protection within this audit. Their accepted hash/regression evidence remains required. Passing evidence is not whole-phase acceptance while the findings below remain.

## P4-F1 — P1: valid-shape corrupt queue bindings permanently occupy the worker candidate window

**Location/root cause:** `lib/server/import-worker.ts::drainImportWorker` catches `WorkerControlRefusal` and increments aggregate blocked/errors but leaves the queue unchanged. `lib/firestore/import-worker-queue.ts::queueMatchesJob` raises that refusal when a syntactically valid queue's `planDigest` or expected count disagrees with its owned immutable job. It is therefore neither the decoder quarantine path nor the `JobHandoffRefusal` blocking path.

**Reproduction:** Independently create one approved real fixture, change only its queue `planDigest` to another valid64hex string and run three drains. Each reports one error and no claimed job; queue remains runnable with the same expired due time/revision. The stronger control copies20 valid owned job/account/plan records to20 synthetic owners, corrupts only their queue plan binding, and places them before one healthy approved job. Three successive drains each return `claimed:0, blocked:20, errors:20`; the healthy job remains processed0. No financial write occurs, but every future bounded scan sees the same20 poison candidates.

**Violated contract:** Phase4 section5/line69: malformed candidate content must be removed from runnable selection with exact-read CAS quarantine; “Bad queue cannot block all later valid candidates forever.” Bounded candidate work is a fairness/liveness requirement, not permission to repeatedly discard errors without a durable disposition.

**Required behavior:** Distinguish candidate-local immutable queue/job binding corruption from ordinary contention, context refusal, storage failure and shared-lock corruption. For the former, quarantine only the originally read global candidate key, transactionally compare its complete read bytes/digest before setting nonrunnable, and retain the bounded quarantine evidence. Never execute it or rewrite its job/plan/source/claims. Continue within the20-candidate/one-engine limit; once20 bad heads are quarantined, a later invocation must reach the healthy21st candidate. Preserve CAS behavior when the candidate is concurrently changed/repaired/acquired. Do not quarantine a healthy candidate merely because a global slot/account lock is corrupt or storage is unavailable. An internal typed refusal discriminator or equivalent narrow internal result is allowed; no new public API/financial meaning. Existing malformed-plan `JobHandoffRefusal` treatment remains fail-closed.

**Exact implementation boundary:** `lib/server/import-worker.ts`, `lib/firestore/import-worker-queue.ts`, and if necessary the classification propagation in `lib/firestore/import-worker-control.ts`. Reuse original-key quarantine; no new collection, scan, key format, index or production repair tool.

**Required tests:** Real in-memory repository cases for planDigest and expected-count mismatches;20 poison candidates followed by a healthy21st; subsequent drain reaches and completes healthy work; no owner/job/plan/claim writes for poisoned candidates; original-data preservation and bounded quarantine record; compare-before-write race preserves a changed valid queue; valid queue plus corrupt shared lock is refused without misclassifying that queue as corrupt; existing busy/context/decoder/missing-plan/deadline controls still pass.

**Must not change:** Candidate20/engine1/cleanup2 limits, original UID/key validation, authentication before DB, default-disabled flags, global4/account1, financial engine or accepted source approval.

**Acceptance:** Poison candidates cannot indefinitely starve later valid work; immutable binding validation and corruption refusal remain at least as strict; exact-key CAS and all existing resource/security controls demonstrated behaviorally.

## P4-F2 — P2: restored original context cannot be explicitly continued from the actual UI

**Location/root cause:** `components/app/import/ImportSessionRecovery.tsx::ImportSessionRecovery` defines recoverability only for retry-exhausted/unavailable/storage-unavailable. Both Continue once and Enable background are disabled for `worker-account-context-changed`. The backend P4-SR1 correction allows explicit revalidation after restoration, but no actual interface path reaches that corrected behavior. Polling/Refresh correctly do not clear the blocked marker, so reloading does not help.

**Reproduction:** Approve USD fixture, change account currency to CAD, attempt execution (blocks queue), restore the byte-exact original USD account, initialize the real controller and render the actual GenericTradeImport component. Independent output `RESTORED_CONTEXT_UI` shows both buttons carry `disabled=""` while the account is active and original context is restored. W3.09 proves the server would accept the same direct explicit request. The current UI only offers an unrelated Pause detour; that is not the contracted direct recovery control.

**Violated contract:** Sections4/6/8: explicit Continue/Enable must be available for revalidation of restored prerequisites, immutable account context must not be rebound, and production progress UX must offer meaningful attention/recovery instructions. P4-SR1 is incomplete end-to-end.

**Required behavior:** Make explicit Continue once and Enable background reachable for the context-blocked nonterminal job on an active destination account. State clearly that the account must match its original approved settings and the server checks that condition; do not claim a read has proved restoration. Backend current ownership, active status, original digest/full-plan validation, revision and lease checks stay authoritative. During actual drift the explicit attempt still refuses without engine/financial mutation; after restoration it succeeds without an extra Pause. Read/poll/reload never automatically unblock or execute. Extend the same recoverable-attention presentation for repaired coverage under P4-F3. Keep failed jobs and structural safety corruption unavailable for execution, archived accounts nonexecuting and busy controls guarded.

**Exact implementation boundary:** `components/app/import/ImportSessionRecovery.tsx`; narrowly necessary explanatory labels in `lib/trading/import/import-ui-labels.ts` allowed. Do not add a public recovery capability/digest to the DTO or a new API: the existing explicit controls already revalidate server-side.

**Required tests:** Actual component rendering and real-controller→repository flow for drift, restored-original-context and archived accounts. Assert explicit recovery buttons are reachable for an active context-blocked job, server refuses while drift persists, refresh/poll writes nothing, restored context continues/enables using current observed revision, corrupt/missing plan and stale revision still refuse. Include keyboard desktop/mobile checks of the recovered-attention state using the isolated synthetic fixture; verify explicit operation is logged only after activation, no horizontal overflow or disabled-control dead end. One bounded combined browser verification, not a new polish loop.

**Must not change:** Original approval/denomination authority, queue context digest, server P4-SR1 safeguards, job/counter identity, source upload-once, terminal UI semantics and existing design.

**Acceptance:** User can directly request the already-safe P4-SR1 recovery from the actual UI. No automatic unblocking, optimistic restoration claim or plan replacement.

## P4-F3 — P2: repaired execution-index coverage remains latched blocked by manual and background controls

**Location/root cause:** `lib/firestore/import-worker-control.ts::acquireImportLease` manual blocked-code allowlist and `lib/firestore/import-job-progress.ts::controlImportJob` enable allowlist refuse `identity-coverage-required` before checking whether explicit maintenance has repaired coverage. The preserved engine treats this as retryable, but the new queue layer prevents reaching it.

**Reproduction:** Independently complete one real legacy immutable job, prepare a second two-item job, change the account tradeMutationToken as a non-import mutation would, then explicitly resume. The unchanged engine raises identity-coverage-required and queue blocks. Run the real explicit `backfillImportCoveragePage(..., true)`: state is now complete with the current token. Direct Continue once and Enable background still return `{ok:false,code:"identity-coverage-required"}`. The independent control additionally exercises Pause then Continue to demonstrate the latch workaround succeeds from the same repaired approved plan; the defect is the blocked-state gate, not unresolved financial/identity evidence.

**Violated contract:** Sections4/6/8, W4/W8: coverage requires attention and never automatic backfill, but explicit continuation may test restored prerequisites and preserve accepted legacy resumability. A repaired prerequisite must not require deleting/reuploading/reapproving or a misleading Pause transition.

**Required behavior/architectural clarification:** Only on an explicit owner Continue/Enable request for a nonterminal queue blocked by identity-coverage-required, after current ownership/active/original-context/full-plan/revision checks, verify coverage through the existing bounded `readCoverage` semantics inside the relevant transaction before admitting recovery. Import and call that existing read helper; do not change its implementation or call backfill. Map its typed coverage-required refusal to the existing safe code. Missing/stale coverage with historical trades continues to refuse and leaves queue/job/financial state unchanged. If current coverage is valid, Continue can acquire the shared lease and make one bounded pass; Enable can publish queued automatic intent. Actual engine item transactions continue checking coverage, so a concurrent history mutation remains safe. No automatic worker/poll/read path performs this recovery or maintenance. Existing empty-account coverage semantics remain intact. Do not clear arbitrary blocked safety codes or reset failed jobs.

**Exact implementation boundary:** `lib/firestore/import-worker-control.ts`, `lib/firestore/import-job-progress.ts`, using unchanged `lib/firestore/execution-claims.ts::readCoverage` and existing ImportSafetyError. UI attention controls/copy use P4-F2's boundary. No coverage writer, trade, account or claim implementation changes.

**Required tests:** Real failed coverage→real explicit backfill→direct Continue and Enable cases (separate fixtures). Before repair both refuse without queue/job/claim/trade mutation; after repair original plan/context unchanged and exact new/duplicate outcome completes once. Automatic drains remain blocked until the explicit request. Coverage-token change racing admission/engine commit still prevents unsafe writes. Preserve stale revision, account ownership/inactivity/context and missing/corrupt-plan refusals; no backfill invoked by controls or workers. Test actual recovery UI behavior for this attention code.

**Must not change:** Accepted readCoverage/backfill/claim/identity/financial semantics, no implicit history scan or claims manufacture, immutable approved job/plan, lease fencing and no-double-count behavior.

**Acceptance:** Repaired coverage permits a direct, explicit, server-revalidated recovery; unrepaired coverage remains blocked with no financial writes or automatic repair.

## Correction allowlist and validation/hashes

Production changes limited to:

1. `lib/server/import-worker.ts` — F1 candidate-local disposition.
2. `lib/firestore/import-worker-queue.ts` — F1 internal binding-refusal classification if needed.
3. `lib/firestore/import-worker-control.ts` — F1 narrow classification propagation/F3 explicit coverage gate.
4. `lib/firestore/import-job-progress.ts` — F3 explicit coverage gate.
5. `components/app/import/ImportSessionRecovery.tsx` — F2/F3 reachable explicit controls and accurate attention copy.
6. `lib/trading/import/import-ui-labels.ts` — only if necessary for the same attention messages.

Tests/fixture changes limited to `tests/import-phase-4-worker-repository.test.ts`, `tests/import-phase-4-ui.test.ts`, `tests/import-phase-4-progress.test.ts` if needed for direct control cases, and `tests/fixtures/import-phase-4-ui-preview.tsx` for the two attention states and keyboard activation evidence. Existing fixture harness is sufficient; no helper/test baseline widening is authorized. `docs/import-phase-4.md` and `docs/import-phase-4-operations.md` may clarify these corrected recovery/disposition semantics only. Update the current Phase4 candidate manifest and coordination/evidence under `.agent/importer/**`; no new production/test file is necessary. Every other candidate/protected path stays byte-identical to this audited submission unless a genuine architecture blocker is returned before expansion.

Preserve the original audited candidate listing/diff/manifest/verification/browser/log bindings immutably under a clearly named pre-correction evidence directory before replacing current candidate artifacts. Keep the128-file accepted Phase3 union, initial Phase4 baseline, all historical Slice10/11/12 inventories, their accepted hashes and ten retired records unchanged. Current Phase4 manifest may update only the allowed current hashes and the already-authorized supersession new hashes; old hashes/reasons remain exact (append correction-specific reason rather than replacing history). The contract file remains immutable; this packet is its narrow correction/clarification authority. Neither hash guard needs relaxation or new supersession path permission.

Run all new reproductions against the corrected production code with meaningful failure-before/success-after assertions. Then the entire existing Phase4 focused gate, preserved Phase3 gates, engine/security and UI/Calendar gates, actual unchanged working-tree typecheck, zero-warning scoped lint, whitespace and exact hash checks. Run one complete full repository suite after corrections settle; classify only the same proven unrelated Account harness failure. Preserve unrelated concurrent files and distinguish any external baseline drift in evidence. Include the bounded isolated desktop/mobile attention recovery check; no live credentials/services/worker scheduling. No stage/commit/push/deploy/production operations. Root owns actor transition after receiving this complete packet; final independent acceptance remains required.
