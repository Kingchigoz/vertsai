# Phase 3 Slice 11 — saved mapping snapshots and atomic durable handoff

Status: ARCHITECTURE DEFINED; authorized for Sol implementation after `SLICE_10_ACCEPTANCE.md` (SLICE 10 ACCEPTED). Architect: GPT-6 Astra Medium, 2026-10-07. Actual base HEAD b9b5ba2bf2952983e29457bf59d3ac1655d05c56 plus the accepted Slice 10 working tree. No prior complete implementable Slice 11 contract was present in the inspected repo/immutable baseline artifact. This document is the complete superseding Slice 11 contract, not a proposal requiring another human approval.

## 1. Milestone scope and fixed decisions

Implement owner-scoped immutable saved mapping snapshots, explicit application to retained-source sessions, authenticated APIs, explicit preview approval, atomic publication of a Phase 1 durable job/plan together with the session link, and read/reload/lost-response recovery. No UI implementation in this slice; Slice 12 consumes these APIs. No scheduler, automatic worker, job pagination, financial-reader redesign, new market compatibility, or automatic execution in this slice.

Permanent invariants in INVARIANTS.md, all accepted Phases 1–2 and Slices 1–10, and the accepted generic evaluator/approval helper remain authoritative. UNKNOWN != ZERO; no implicit FX, fee summation, invented authority, financial identity pollution, claim weakening, history scan, or browser Firestore access.

Two deliberate decisions avoid ambiguous architecture:

1. A saved mapping is an immutable reusable **draft snapshot**, copied into a fresh generic interpretation. It carries no accepted confirmations. Canonical origin remains `generic` because the current review/confirmation pipeline creates the operative interpretation. `selectedTemplate` retains the saved snapshot ID/revision as an advisory historical association. Existing Phase 2 `SavedMappingDefinition` and saved-mapping origin support stay unchanged; this slice does not falsely manufacture that origin or treat an accelerator as authority. Editing/deleting a saved snapshot never mutates a copied session.
2. Approval publishes the complete job root and immutable plan shards **in the same Firestore transaction** as the session's `job-linked` pointer, approval acknowledgment, and handoff record. There is no persisted `confirming` gap and no separate post-approval job-creation request. `confirming` remains reserved/unsupported and must fail closed. Atomicity is the handoff/recovery design; do not implement a second saga or invent a worker.

Job IDs use the existing `jobIdentity(accountId, work)`: `job-` followed by 64 lowercase hex characters. The reserved raw-hash approvedJobId check in the session envelope must be narrowly corrected for confirming/job-linked states to this real Phase 1 identifier. Reviewing and preview-ready continue to require approvedJobId=null, including all Slice 10 malformed-root refusal tests.

## 2. Shared runtime/API rules

Every new request/DTO/persisted record has version 1, exact required keys, explicit nulls for absent values, descriptor-safe bounded-JSON inspection before property use, rejection of unsupported versions/exotic prototypes/getters/sparse arrays/cycles/non-finite numbers, and detached results. No unknown browser keys, ownerUid override, normalized work, evidence, or financial facts are accepted from the client.

Reuse existing account/session/path/hash/revision/timestamp validation semantics. Positive revisions are safe integers; increment overflow refuses. UIDs derive exclusively from getSessionUser in each server action and are checked again at the server-private repository boundary. Map IDs must match `mapping-[a-f0-9]{64}`; job IDs must match `job-[a-f0-9]{64}`. Requests with slash-bearing IDs fail before reads. Return small typed failure codes, never raw exception/storage text.

All reads precede all writes in a transaction. Account ownership is checked from users/{uid}/accounts/{accountId}; do not rely on input account IDs or browser state. Mutations against a session require an active account. Authenticated reads/recovery and removal of an unlinked session continue to work for archived accounts. No cross-user lookup or collection-group query.

New APIs return the existing `{ok:true,value}` / `{ok:false,code,...}` pattern. Reuse existing failure codes where applicable, plus exact mapping codes `mapping-request-invalid`, `mapping-version-unsupported`, `mapping-record-invalid`, `mapping-not-found`, `mapping-schema-mismatch`, `mapping-quota-exceeded`, `mapping-not-executable`; handoff codes `handoff-request-invalid`, `handoff-version-unsupported`, `handoff-record-invalid`, `handoff-incomplete`, `preview-approval-blocked`, `job-plan-conflict`. Existing `stale-revision` carries currentRevision. Existing preview staleness/account-context/resource/storage/unauthenticated failures retain their meaning. Decoder resource overflow maps to session-resource-limit. No failed read or rejected operation repairs or partially writes anything.

## 3. Immutable saved mapping storage and identity

Collection: users/{uid}/importMappings/{mappingId}. No child collections. Exact record fields:

- version:1, ownerUid, mappingId, revision:1
- label: nonempty trimmed well-formed string, at most L.mappingLabelChars (80), no control characters
- schema: accepted SourceSchema containing only delimiter and ordered headers/ordinals
- structuralSchemaFingerprint: exact fingerprintSourceSchema(schema).structural
- draft: accepted ImportMappingDraft
- createdAt: canonical server ISO timestamp

No account ID, CSV rows, source filename, artifact digest, source lexemes, confirmations, observation/evidence/preview/work/plan, or account facts are saved. Mapping column-header strings and user-confirmed constant *values in the draft* are permitted template content; their old confirmation-ref names are inert without confirmations.

Identity is content-addressed and user-scoped:
`mappingId = 'mapping-' + digest(['vertsai.import.saved-draft', 1, {ownerUid, label, schema, structuralSchemaFingerprint, draft}])`.
Creation time is excluded. Validate identity on every full-record read. Revision is exactly 1 for this immutable version. Saving the same snapshot/label is idempotent and keeps createdAt. Renaming or editing a saved mapping means saving a new snapshot then optionally deleting the old one; no in-place update API or revision reuse is authorized. Deletion/recreation of the same ID can only recreate identical semantic content, so stale-reference ABA cannot substitute a different template.

Full mapping document (including all fields) must be <=200,000 encoded JSON bytes; refuse excess without clipping. Existing draft/spec/JSON structural limits also apply. Maximum live saved mappings per UID remains L.savedMappingsPerUid=100 and is tracked by the existing shared quota.savedMappingCount.

Mapping inventory reads must be bounded `.limit(101)` and project summary fields using Firestore `.select(...)` (version, ownerUid, mappingId, revision, label, structuralSchemaFingerprint, createdAt). This avoids reading up to 100 full drafts simply to count/list. Validate projected ownership/ID/version/revision/labels/digests/timestamps and path-ID match. Over 100 or malformed summary refuses. Compare inventory size to quota.savedMappingCount before any mapping create/remove; absent quota is allowed only with zero sessions and zero mappings. Preserve sessionCount/sessionCountsByAccount exactly; validate quota using the accepted decoder. Do not reset or recompute unrelated counters incorrectly. Concurrent mapping create/delete and session reservation/removal contend on the same quota document. Inventory queries are transaction reads so phantoms cause retries. No index change is required for this unfiltered owner collection query; sort summaries deterministically by label then ID after the bounded read.

## 4. Saved mapping operations (five, exact public exports)

Repository module lib/firestore/import-mappings.ts exports exactly:

- saveImportMapping(uid, input)
- readImportMapping(uid, input)
- listImportMappings(uid, input)
- removeImportMapping(uid, input)
- applyImportMapping(uid, input)

Service module lib/server/import-mappings.ts exports the same five names suffixed `ForUser`; action module app/app/trades/import/mapping-actions.ts exports the same five names suffixed `Action`. Every action authenticates before delegation. Keep private helpers private.

### Save

Exact request `{version:1, accountId, sessionId, expectedRevision, label}`. In one transaction, require owned active account, retained generic session in reviewing or preview-ready, current positive expectedRevision, valid source/draft and selected-template state, and current mapping evaluation readiness `executable-mapping`. Saving a reusable mapping does not require a financially confirmable preview (component-only interpretation may be saved but will still fail future financial evaluation). Validate current confirmations during evaluation, then omit them from the saved object. Persist a detached copy of the draft, source schema, structural fingerprint and label. No session/preview/confirmation/source mutation. If the content-addressed full record already exists, validate exact content and return its summary without writes or counter change. Otherwise read/validate quota/inventory, enforce 100 limit, atomically create record and increment savedMappingCount. Never overwrite corrupt existing content.

### Read/list

Read exact request `{version:1,mappingId}` returns `{version:1,mappingId,revision:1,label,schema,structuralSchemaFingerprint,draft,createdAt}` with ownerUid stripped. Read requires no account because the template belongs to the user and may be reused across their accounts. List exact request `{version:1}` returns a detached array of summaries `{version:1,mappingId,revision:1,label,structuralSchemaFingerprint,createdAt}`. List does not expose drafts. Full response bounds: one read <=200,000 bytes; list <=256,000 bytes. No retained source data is returned.

### Remove

Exact request `{version:1,mappingId,expectedMappingRevision:1}`. If absent, return `{version:1,mappingId,removed:false}` without writes. If present, validate full record, expected revision, projected inventory and quota; atomically delete only that record and decrement savedMappingCount. Return removed:true. Never inspect/delete/mutate sessions that previously copied it. Deleting while application runs is serialized through the record read; if application wins, its detached draft stays valid; if deletion wins first, apply returns mapping-not-found.

### Apply

Exact request `{version:1,accountId,sessionId,expectedRevision,mappingId,expectedMappingRevision:1}`. One transaction requires owned active account, generic reviewing session only, current revision, valid retained source/draft, exact full saved-record identity and current saved revision. Source structural fingerprint must equal the saved one; matching-only or reordered/changed schemas return mapping-schema-mismatch, with no mutation. Do not match/fuzzily move columns.

Copy the draft. For each column/composition input, retain ordinal and replace its header string with the current retained-source header at that ordinal only after exact structural fingerprint equality is established; normalization-equivalent whitespace/header spelling may otherwise fail the existing mapping validator. This is header binding, not inference or semantic modification. Validate the copied draft against current retained source with *zero* confirmations using the unchanged mapping/review helpers. Structural/semantic malformed input refuses; expected confirmation-required status is normal.

Advance root and draft revisions together by one. Set confirmations=[] unconditionally, assembledSpecification=null, workflowAcknowledgment=null; set selectedTemplate to `{kind:'saved-mapping',mappingId,mappingRevision:1}`. Root remains reviewing with previewDigest=null/approvedJobId=null. Do not create preview or accept any confirmation automatically. Return a bounded existing-style review action view plus selectedTemplate (see below), enabling callers to explicitly confirm current date/action/currency/total-cost/constants/context. Stale retry refuses with current revision; read/reload recovers the applied state without uploading again.

## 5. Session integration for template associations

`ImportDraftRecord.selectedTemplate` may be null or the exact saved reference above. Do not enable provider presets via this change. Existing assembledSpecification remains null. workflowAcknowledgment stays null until successful approval. Loading a copied session validates the reference shape but does not require the saved mapping to still exist. The copied draft is the immutable source of the new interpretation, and its current mapping/confirmation digests own authority.

A semantic draft edit with changed=true clears selectedTemplate as well as the already-required confirmations through the accepted helper; a no-op edit leaves it unchanged. Confirmation accept/revoke does not clear selectedTemplate. Returning from preview to review retains selectedTemplate and unchanged confirmations (existing Slice 10 rule). Save itself does not change the association. Apply deliberately clears *all* confirmations even if the copied draft has equal values.

Extend browser review action DTOs with selectedTemplate only via an explicitly documented optional-to-v1 extension or new mapping-operation DTO; prefer a new mapping-operation result `{version:1, session:<existing view>, report:<existing report>, selectedTemplate:<reference|null>}` so accepted review action exact keys stay unchanged. Existing review read does not need to expose the advisory association for correctness. Do not mutate canonical origin, evaluator meaning, mapping revision authority, or direct provenance counts.

Because mapping operations need session/quota internals, a server-private support module may share existing transaction loaders/ref/validation helpers with import-sessions, without adding public operation exports to that repository. Refactoring must preserve all old helper behavior and export tests. Alternatively implement the five operations in an internal module and re-export only from import-mappings; do not duplicate weaker validation.

## 6. Explicit approval and acknowledgment

Add exactly two public repository operations to lib/firestore/import-sessions.ts:

- approveImportSessionPreview(uid,input)
- readImportSessionHandoff(uid,input)

Services in lib/server/import-handoff.ts add `approveImportSessionPreviewForUser` and `readImportSessionHandoffForUser`; authenticated actions in app/app/trades/import/handoff-actions.ts add corresponding `...Action` names. Thus import-sessions has its accepted eleven operation exports plus these two, no extra helpers. Existing preview actions remain unchanged in meaning and still never execute jobs.

Approve request exact keys `{version:1,accountId,sessionId,expectedRevision,previewDigest,acknowledgeSourceCharacteristics:true}`. False/missing acknowledgment is invalid. No browser work/selection/exclusion/UID/context/currency/plan fields. Whole confirmable new-work plan only, after exclusion of already-imported trades by the accepted evaluator. No-work/blocked preview cannot create a job.

For an unlinked preview-ready session, one transaction reads owned active account, exact session revision, retained source/draft/confirmations, stored preview/pages, current relevant account context, coverage/claim snapshot, and replays the accepted current interpretation exactly as Slice 10 does (using receipt builtAt). Compare current receipt/evidence/result/source/draft/duplicate/context bindings. Call unchanged `checkGenericPreviewApproval` with the genuinely current replay and bindings. No asserted browser approval can bypass that helper. Fresh overlap, stale confirmations/edits, account change, altered source/page/receipt or unavailable coverage refuses before writes. Preserve 400-family and 1,000,000 claim snapshot byte bounds.

Construct ImportWorkflowAcknowledgment from authenticated UID/current context/receipt and server timestamp. Use its accepted exact fields: version:1,kind:'source-characteristics',sessionId,ownerUid,accountId,draftRevision,artifactDigest,structuralSchemaFingerprint,mappingDigest,mappingRevision,accountContextDigest,context,confirmedAt. Browser true is consent to this exact current preview; all binding values derive server-side. This acknowledgment is additional to, never a replacement for, dedicated mapping and total-cost confirmations.

## 7. Atomic handoff representation and publication

Session child path: users/{uid}/importSessions/{sessionId}/handoff/record. Exact persisted envelope `{version:1,payload:<handoff>}`. Exact handoff payload:

- version:1
- candidate: complete GenericImportHandoffCandidate from accepted pure approval, with `work` omitted (all other exact fields retained)
- receipt: full accepted GenericImportPreviewReceipt
- duplicateSnapshotDigest
- jobId (actual Phase 1 job identity)
- phase1PlanDigest (digest(work), distinct from namespaced normalizedPlanDigest)
- workCount, planShardCount
- acknowledgment: exact ImportWorkflowAcknowledgment
- selectedTemplate: null or exact saved reference at approval
- approvedAt: canonical server timestamp, equals acknowledgment.confirmedAt
- handoffDigest

`handoffDigest = digest(['vertsai.import.session-handoff',1,<all above fields except handoffDigest>])`. Validate every duplicated binding across candidate, receipt, acknowledgment, root, draft and preview, not just the hash. candidate.normalizedPlanDigest equals receipt normalizedPlanDigest; root preview/revision/session/source must match. Acknowledgment context digest must match receipt workflowContextDigest through existing helper, and accountContextDigest must match. Exactly one handoff child is permitted for linked sessions; none for earlier states. Complete envelope <=600,000 bytes; reject extra/missing children or fields without cleanup.

Use a new server-private adapter `lib/firestore/import-job-handoff.ts` to prepare/read the unchanged Phase 1 job representation. Do not change accepted lib/firestore/import-jobs.ts, jobs.ts, jobIdentity, prepare/resume/apply engines or legacy import callers. The adapter may import jobIdentity and unchanged pure validateWork/shardImportPlan/digest. Its operations are internal support functions, not server actions. It must separate its transaction read/validation phase from queued writes so every session/account/source/preview/job/shard read finishes before any write.

For new job, create users/{uid}/imports/{jobId} with the exact Phase 1 ImportJob core: version1,accountId,planDigest=digest(work),planShards,expected=work.length,prepared=0,processed=0,committed=0,duplicates=0,state='preparing',attempts=0,failureCode=null,startedAt=now,updatedAt=now,completedAt=null. Metadata, if added for legacy import lists, is server-derived bounded ImportRecord-compatible metadata (generic provider/parser version1, current timezone, retained filename/bytes/artifact hash, source counts and preview counts, bounded warning code/line summaries). No raw rows, financial evidence or browser data goes into metadata. Core fields always override metadata. Do not invent a generic-specific job ID or schema.

Create exact existing ImportPlanShard documents under plan/0000... using shardImportPlan. No item documents are created or executed in this slice; existing resumeImportJob prepares bounded items from the durable plan. Total work <=2,000, manifest<=4,000,000 bytes, each shard<=700,000, maximum16 shards, plus all unchanged validateWork identity/item limits. Enforce the complete new handoff transaction write envelope (paths plus documents, job/shards/handoff/root/draft) <=8,000,000 bytes and <=32 document writes. No silent truncation.

If jobId already exists, read/validate its complete persisted plan and core fields transactionally. The plan must have exact contiguous shard IDs/starts, no missing/extra shards, valid bounded work, exact expected count, account, both expected work digest and jobIdentity, and exact equality to the approved work. Detect extra shards with a bounded limit17 query. Validate base job state/count conservation (safe nonnegative counts; processed<=prepared<=expected; committed+duplicates=processed; prepared complete for ready/applying/retryable-failure/completed; completed requires processed=expected and completedAt; preparing has processed=0; supported state/timestamps). Existing arbitrary metadata grants no authority and must be bounded JSON. Do not reset or overwrite an existing matching job, item, plan or its metadata/progress. Conflicting/missing/corrupt plan returns job-plan-conflict/handoff-record-invalid, with no writes.

In the same successful transaction, create handoff record, set draft.workflowAcknowledgment, set session.state='job-linked', approvedJobId=jobId, safeFailureCode=null, updatedAt=now. Keep draftRevision unchanged (approval is not a mapping edit), update draft timestamp consistently, preserve source shards, draft content/current confirmations/selectedTemplate and preview docs/digest. Job and immutable plan plus session link appear atomically or not at all. No calls to prepareImportJob, runImportJob, resumeImportJob, createTrade, commitImport, claim writers or rollup writers from any new approval/mapping/recovery operation.

Concurrent identical approvals retry and converge on the same job and link with one write set. Competing return-to-review/edit wins or loses transactionally: never link work approved against an old revision. Cross-session identical approved work converges on existing jobIdentity and never overwrites progress; the sessions retain distinct approval records. Transactional claim snapshot changes cause replay/retry/refusal; subsequent execution still uses unchanged claim/financial conflict protections.

## 8. Recovery, reads, and lifecycle

`readImportSessionHandoff` request `{version:1,accountId,sessionId}`. It is read-only, authenticated, supports owned archived accounts, and requires job-linked state with a valid root, retained-source integrity, draft/acknowledgment, stored preview and handoff bindings, and matching durable Phase 1 job/plan. Reconstruct work only from immutable job plan to validate candidate.normalizedPlanDigest and phase1PlanDigest; never parse an uploaded file, regenerate work from source, rerun mutable duplicate classification, or execute a job. Do not reject a valid approved job because it has since created its own claims or account configuration later changed. Read returns current existing job state/progress; normal execution safety remains in the Phase 1 engine.

Public handoff DTO exact fields: `{version:1,accountId,sessionId,state:'job-linked',draftRevision,previewDigest,jobId,jobState,expected,prepared,processed,committed,duplicates,approvedAt}`. Bound to <=8,192 bytes; no owner UID, source rows/lexemes, confirmations/evidence, candidate/receipt, normalized work or arbitrary job metadata. Failed/complete jobs are valid readable progress states. Missing job/shards/handoff returns handoff-incomplete; inconsistent bindings return handoff-record-invalid/job-plan-conflict. Never recreate a linked missing job automatically: it may already have applied some work. Retain source and return actionable code without asking for upload.

Approval retry when session is already job-linked must first require the same expectedRevision and previewDigest and valid acknowledgment request, then perform the same durable validation/read and return the existing DTO with no writes, even if the response to the original approval was lost. No current duplicate replay after a link. A different old/new preview token or revision is stale, never a second approval. A crash before commit leaves preview-ready and retry revalidates; a crash after commit leaves a recoverable linked job with complete plan. Inject and test both boundaries.

Read/list session APIs and their browser view state union must support valid job-linked state so reload discovers it (caller then reads handoff DTO); never put job work in the session list. Retained source/draft are private. Existing preview build/read/page/return and review/edit/apply/remove operations continue to refuse job-linked state. `confirming` remains unsupported. Do not let the envelope shape change accidentally enable those mutations. Unlinked session removal must reject unexpected handoff children; valid linked source/approval records are retained.

Linked-session deletion/retention cleanup is deliberately deferred to Phase 4, where durable review retention can be defined together with worker lifecycle. The accepted 10/account and 20/UID session caps remain conservative hard limits; do not silently free a linked slot or delete provenance to evade them. Document this limitation in Slice 11 docs and Phase 4 roadmap. No Account deletion guard/harness change is authorized. Users can remove unlinked sessions and saved snapshots through existing/new explicit removal actions.

Slice 12 may connect the resulting jobId to the already-existing authenticated resume-import flow (which already owns trade execution). Slice 11 only proves that such a resume needs no original CSV. An integration test may invoke the unchanged resume engine explicitly against the in-memory harness after approval; that verifies compatibility and is not a new production auto-run feature.

## 9. Required implementation files / exact allowlist

New files:
- lib/trading/import/saved-mapping-contract.ts
- lib/trading/import/session-handoff-contract.ts
- lib/firestore/import-mappings.ts
- lib/firestore/import-job-handoff.ts
- lib/firestore/import-session-internals.ts (optional narrow shared support extraction described above)
- lib/server/import-mappings.ts
- lib/server/import-handoff.ts
- app/app/trades/import/mapping-actions.ts
- app/app/trades/import/handoff-actions.ts
- tests/import-phase-3-saved-mapping-contract.test.ts
- tests/import-phase-3-saved-mapping-repository.test.ts
- tests/import-phase-3-saved-mapping-actions.test.ts
- tests/import-phase-3-handoff-contract.test.ts
- tests/import-phase-3-handoff-repository.test.ts
- tests/import-phase-3-handoff-actions.test.ts
- tests/helpers/import-phase-3-slice-11.ts
- tests/fixtures/import-phase-3-slice-11-hashes.json
- docs/import-phase-3-slice-11.md

Existing files, only for this contract's explicit integration:
- lib/firestore/import-sessions.ts (shared helper extraction/template association/job-linked validation/two operations)
- lib/trading/import/session-contract.ts (browser session state expansion only; existing requests/quotas unchanged)
- lib/trading/import/workflow-contract.ts (comments/type refinements documenting actual job ID and new bounded constants only; financial types untouched)
- lib/server/import-workflow.ts (safe existing view projection for job-linked state only)
- tests/helpers/import-firestore.ts (load new modules, projected select support, failure/transaction test support; do not repair unrelated Account harness)
- tests/import-phase-3-session-review.test.ts (exact export expectation + additive association assertions)
- tests/import-phase-3-session-repository.test.ts (additive linked-state/children/quota checks and authorized static-hash bookkeeping only)
- tests/import-phase-3-session-actions.test.ts (additive safe linked-state view test only)
- .agent/importer/**

No changes to evaluator, generic provenance, approval helper, mapping semantic/confirmation helpers, financial validators, identity, claims, source/parser, reconstruction/legacy bridge, import-jobs/jobs engines, existing actions.ts/TTP UI, Account code/tests, calendar, rules, package/tsconfig or unrelated coach/QA files. No index needed. If a mechanical helper extraction would otherwise touch an unlisted module, resolve via listed internals/new module; escalate only a genuinely new architecture problem, not routine tests/types/lint.

Do not rewrite the accepted Slice 10 hash inventory. New Slice 11 inventory records the full accepted Slice 10 baseline and distinguishes unchanged from explicitly superseded paths with reasons and old hashes. Freeze new hashes only after behavior passes; exclude manifest's own hash. Exact-export tests may change only by the two authorized session operations/five mapping operations/new services/actions. Preserve all older behavioral assertions.

## 10. Complete acceptance test matrix

Implement all of these before one independent Slice 11 persistence/security acceptance audit:

- Contracts: exact shape/version/hostile runtime/detachment/IDs/labels/revisions/timestamps, content identity and fingerprint binding, correct job- ID versus raw hash, full mapping/handoff/DTO byte boundaries (exact and one over), no browser private fields, plan digest namespaces distinct.
- Templates: save current executable mapping; no automatic financial authority; duplicate save idempotent; altered source revision refuses; no CSV/confirmations saved; cross-user/account spoof refused; same owner's second account may apply only exact schema; matching-only/reordered schema refuses; normalization-equivalent headers safely rebind ordinals; empty confirmations after apply; fresh dedicated total/file-currency/etc confirmations required; old confirmation replay fails; semantic edits clear association, confirmation edits retain it; save leaves source/session/preview unchanged; deletion after copy preserves working session; delete-versus-apply race; 100/101 boundary and quota preservation/races with session operations; malformed projection/record/quota refuses; list does not load full templates; no forbidden writes.
- Approval: real positive server replay; all current bindings checked; required true acknowledgment; financial blocked/no-work/incomplete/zero-authority/stale confirm/refused denomination and overlap cannot publish; partial/new work uses only new approved plan; stale account context and archived initial approval refuse; forged browser work/UID rejected; deterministic actual Phase1 ID; complete exact atomic job/shards/handoff/root/draft; all reads before writes; zero trade/item/claim/rollup writes.
- Concurrency/recovery: identical approval simultaneous and lost response; before-commit failure publishes nothing; after-commit response loss resolves by read and same-token retry; approval versus return/edit/account/claim change; two sessions same work share one job without resetting it; preexisting matching ready/progressed job remains unchanged; conflicting job/shards/plan counters refuse; missing/extra/malformed handoff/plan documents refuse; no automatic rebuild of missing linked jobs; owner/account isolation on all entry points; archived/readable linked progress; malformed preview-ready approvedJobId still refused by all old operations.
- Resources: 2,000 work limit, unchanged per-item/claim constraints, 16 shards,4MBmanifest,700KBshard,600KBhandoff,8MB/32writes publication envelope, bounded projected101mapping query, 8KB progress/200KBmapping/256KBlist responses. Boundary tests may use contract helpers/synthetic work where earlier 400-family preview bound prevents reaching a later ceiling. Do not weaken earlier limits to reach tests.
- Integration: retained source unchanged through apply/approve/reload; source/draft/approval provenance preserved; explicit unchanged resumeImportJob against harness consumes the new `preparing` plan and completes without any file/parser call; overlap/retry/financial-conflict behavior unchanged; standard session read/list discovers linked state while all edits/removal/preview-return refuse; all Slice 10 four-correction and diagnostic-suppression regressions remain.
- Authentication/action tests: every new action unauthenticated refusal without repository calls, server UID only, exact request forwarding, sanitized detached result/failures, no incidental job execution/production network.

Run the six new test files first; then all eight accepted Slice 10 focused files; exact accepted and foundations command arrays from immutable artifact; existing legacy duplicate/trade-import/action/UX/P&L regression command. Run unchanged actual `npx tsc --noEmit`, targeted ESLint with --max-warnings 0 for all changed/new TS, tracked/staged/new-file whitespace, new static hash verification, and unchanged full `npm test`. Run heavy suites sequentially to avoid the already-proven child-timeout contention. Classify the known unchanged Account harness separately, never repair/waive as pass. Preserve concurrently changing unrelated work and record its effect on test totals. No stage/commit/push/deploy/production write.

Sol owns complete implement/fix/test/retest loops within this contract; no Astra handoff for mechanical corrections. After all gates, Astra audits the complete milestone once, accepting or issuing one consolidated packet. Slice 12 starts only after that acceptance; Phase 3 still requires whole-phase final audit/HUMAN_CHECKPOINT.
