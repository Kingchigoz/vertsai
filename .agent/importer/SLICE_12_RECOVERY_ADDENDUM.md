# Slice 12 addendum A — stored preview recovery projection

Architectural definition by GPT-6 Astra Medium, 2026-10-07. This is one consolidated amendment to SLICE_12_CONTRACT.md, not a new acceptance audit. It resolves three confirmed public-API gaps: session views omit the preview token; public receipts omit global trade classifications; reviewing-only reports cannot supply acknowledgment context after a preview reload. The original inspection exposure remains unchanged. All accepted financial, preview, approval, session and execution engines remain frozen.

## Exact additional capability

Add a separate read-only stored-preview recovery projection. It supplies a persisted snapshot, explicitly without claiming that current account/claims still permit approval. Do not widen InspectionView, ImportSessionView, existing preview receipts, persisted records or existing action exports.

New action export: getImportSessionPreviewRecoveryAction(input: unknown).
New service export: getImportSessionPreviewRecoveryForUser(uid: string,input: unknown).
New repository export: readImportSessionPreviewRecovery(uid: string,input: unknown).
New pure contract exports: decoder for request, projection/validation helpers and ImportSessionPreviewRecoveryView type, using existing strict runtime conventions.

Request is exactly {version:1,accountId,sessionId}. Version must be1; IDs use accepted decodeImportSessionRequest semantics. No expected revision, digest, uid, context, source, plan or caller counts. At most8192 encoded JSON bytes. Exotic/accessor/prototype/unknown/missing-key/invalid ID requests fail session-request-invalid; over budget fails session-resource-limit. Authentication is the exact existing action convention: getSessionUser supplies UID, otherwise {ok:false,code:"unauthenticated"}. No caller UID accepted.

Result type is ImportSessionPreviewResult<ImportSessionPreviewRecoveryView>. Successful value has EXACT fields:

- version:1.
- freshness:"stored-snapshot" (literal; never "current", "approved" or a freshness Boolean).
- preview: the unchanged ImportSessionPreviewView produced by accepted previewView(stored.record), including owner-free receipt, account/session IDs, draftRevision, previewDigest, pageCount and bounded diagnostics.
- workflowContext: the exact accepted ImportWorkflowContext from the integrity-checked persisted draft, including version1,rowGranularity,sourcePrecision{pricesAreExact,priceScale},reportedPnlSplit. No confirmations, acknowledgment or other draft contents.
- classificationCounts:{new:number,alreadyImported:number,overlapping:number}. These are counts of persisted display-trade classification values across ALL verified stored pages, never reconstructedTrades reused as new-work count. Integer range0..2000; sum equals receipt.counts.reconstructedTrades. They describe that preview, including blocked/no-work previews, and do not themselves establish eligible work.

Bound the ENTIRE successful wrapper {ok:true,value} to600*1024 bytes and return session-resource-limit if exceeded. Detached plain JSON output only. No account metadata, UID, source rows, preview pages, claims, work plan, raw draft, financial observation graph or acknowledgment in this result. Existing receipt/display limits stay unchanged. This endpoint is one bounded server read, not permission for browser all-pages prefetch.

## Repository read and integrity semantics

Use one read-only Firestore transaction through existing Admin boundary; reuse accepted import-session-internals exports without editing them. Validate UID/request first. Read owned account with active=false (archived owned accounts may recover read-only), owner-scoped session root through refs/owned. Missing/cross-account result is session-not-found as existing behavior; cross-user namespace yields no disclosure. Require generic preview-ready state before projection; awaiting-upload, reviewing and job-linked return session-state-conflict. Linked recovery continues through existing handoff API, never this endpoint.

Within the SAME transaction, reuse load(tx,ref,session) and children(tx,ref), and storedPreview(children.preview.docs,session). Existing bounded reads (source≤16, state≤1, preview≤21, handoff≤1) and integrity checks apply unchanged. Repeated bounded reads caused by helper composition are permissible; no collection scan outside that session, no quota/claim/history reads, no writes. Do not call currentPreview, previewReplay, buildImportSessionPreview, approve, duplicate discovery or engine execution. No account-current/claim-current check is intended in this recovery read.

Require retained source, draft and nonnull accepted workflowContext. Validate workflowContext using decodeImportWorkflowContext. Add explicit binding verification using EXACT existing digest recipes from previewReplay:

1. sourceSnapshotDigest equals digest(["vertsai.import.source-snapshot",1,{manifest:session.source,shards:children.source.docs.map(doc=>doc.data())}]). The accepted load verifies shard IDs/order/content.
2. draftSnapshotDigest equals digest(["vertsai.import.draft-snapshot",1,children.state.docs[0].data()]). This is the persisted raw draft document, not a reconstructed projection.
3. Receipt artifactDigest,retainedDigest,structuralSchemaFingerprint match session.source, and draftRevision matches session/draft. Owner/account/session/previewDigest/pages/receipt-counts are already verified by storedPreview; preserve those checks.
4. genericWorkflowContextDigest(workflowContext) equals receipt.workflowContextDigest. genericConfirmationDigest(loaded.draft.confirmations) equals receipt.confirmationDigest. These are integrity bindings, not new confirmation acceptance. Do not synthesize confirmations or acknowledgment.
5. Every page is decoded and hash-bound through storedPreview. Count its classification strings, validate the count sum and2000 ceiling, then project only the counts and public preview.

Missing/corrupt root/source/draft keeps existing session-record-invalid/source-integrity-invalid results. Missing/corrupt stored preview/pages or disagreement with its source/draft/context/confirmation bindings yields preview-record-invalid. Resource failure remains session-resource-limit. Unexpected storage exception becomes session-storage-unavailable through existing previewSafe. Do not return partial success, a token extracted from corrupt data, or a zero-count fallback. Return unchanged existing refused result on malformed dependencies. No new persisted schema/version, authority, accounting policy, execution identity or quotas.

The recovery read MUST succeed for an internally intact stored preview when current account currency/timezone/market context or duplicate claims have changed since preview creation. It also succeeds for archived owned accounts. Such success is only recovery/display data: current validation remains exclusively the accepted read/build/approve APIs. Corrupt stored data remains blocked; this amendment does not create a corruption bypass or force-return mechanism.

## Client use and stale-token behavior

On preview-ready reload, call this recovery action using account/session IDs; do not rebuild a preview just to discover its digest. This recovers exact token/revision, snapshot source characteristics, global counts and stored preview for display. Label it as saved preview while validation is pending/unavailable. Then call existing readImportSessionPreviewAction with recovered token to establish current validity. Enable acknowledgment/Approve only when this current read succeeds AND account/session/draftRevision/previewDigest match the recovery snapshot, selected account remains active, preview is confirmable, and the user checks the displayed context acknowledgment. A snapshot alone never enables approval. Backend approval still repeats its full current validation, handling races after any successful read.

Use the same recovery read after a new preview build to obtain global classifications/context; join only identical previewDigest/revision/account/session results. A controller may use an already current build result instead of redundant current read for that same token, but cannot treat recovery output as current validation. Clear approval checkbox and freshness state whenever any of these bindings changes, current read refuses, account/session selection changes, or a new recovery snapshot is loaded. Generation guards from the base contract apply.

If current read returns stale-preview/account-context-changed/account-inactive or other refusal, show why this saved preview cannot approve. Retain the valid recovery token to offer explicit Return to mapping through existing returnImportSessionToReviewAction({version:1,accountId,sessionId,expectedRevision:preview.draftRevision,previewDigest:preview.previewDigest}). No File required; retained source survives. That existing action is specifically allowed to discard a stale-account/claims preview without replaying those dependencies. It alone handles revision/digest races. Archived accounts remain read-only in UI under the base contract, so display the recovery explanation without editing/resuming.

If return races with edit/rebuild/approval, propagate stale-revision/stale-preview/state conflict and reload the latest durable state. Never replace the token with a fabricated digest, return a different session, clear a linked job, implicitly reapprove or create a new reservation. Successful return uses returned new revision then existing review/inspection reads. Lost return response is resolved by re-reading the session; reviewing recovers normally and linked goes to handoff.

Use classificationCounts.new for the displayed new-work approval count ONLY on a current confirmable matched preview. Render alreadyImported/overlapping separately. Never interpret a blocked preview's "new" display classifications as writable work: accepted blocked diagnostics/duplicateCheckStatus/importEligibility always dominate. Context text must display exact row granularity, price exactness/scale and reported-P&L split; no account-derived substitutes or digest-only acknowledgment. The workflow acknowledgment request remains the unchanged boolean true plus exact existing token/revision, never this snapshot or a new caller context.

## Additive allowlist and tests

Authorize these NEW files, in addition to the base Slice12 allowlist:

- app/app/trades/import/recovery-actions.ts
- lib/server/import-preview-recovery.ts
- lib/firestore/import-preview-recovery.ts
- lib/trading/import/session-preview-recovery-contract.ts
- tests/import-phase-3-preview-recovery.test.ts

Existing allowed Slice12 UI/controller/port/tests/helper/docs may be updated to use the endpoint. tests/helpers/import-firestore.ts may add module wiring only, per base contract. No accepted source file needs modification. In particular import-session-internals.ts, import-sessions.ts, session-preview-contract.ts and all existing preview/workflow/handoff actions stay byte-for-byte frozen. No additional accepted hash supersession is authorized. Include all five new files and amended contract reference/hash in the Slice12 candidate inventory. Preserve frozen Slice10/Slice11 inventories and previous acceptance evidence.

Tests must exercise actual in-memory transaction/service/action paths, not only projection mocks:

- Exact request/authentication/ownership/state/error/resource behavior, archived owned read, no writes, bounded child reads and no claims/current replay/job execution.
- Intact preview reload returns the exact stored token/revision, exact context and full global counts; fixture spanning at least2display pages with distinct new/duplicate classifications proves counts are global, not first-page/reconstructed totals. Blocked overlap/no-work and empty-page preview cases retain correct counts/status.
- Source/draft raw snapshot mismatch, workflow/confirmation binding mismatch, root/receipt/revision/token corruption, missing/extra/tampered pages and resource overflow refuse with no partial snapshot/token or writes.
- Change actual account context and independently change duplicate claims after preview creation: recovery succeeds, accepted current read refuses, approval remains disabled, explicit existing return-to-review succeeds retaining source; fresh mapping/preview then follows accepted semantics. No mutation of engines or their expected results.
- Current read/build matched-token success enables explicit acknowledgment path; mismatched/delayed response cannot enable it. Checkbox resets on new snapshot/refusal; stale snapshot or source-characteristic fields are never treated as approval authority.
- Return race with newer preview/job handoff; lost response recovery; archived controls; all cases retain upload-once and no implicit reapproval/resume.
- Action forwards only authenticated UID and decoded request through service; DTO is detached, no private data,600KiB bound enforced. UI renders exact context and global counts safely.

Sol completes these tests with the entire Slice12 gate and whole-Phase3 evidence; no new standalone audit is required. This is a narrowly specified read-only architecture addition. No financial semantics, duplicate policy, current approval validation, stored receipt digest recipe, durable job publication or execution behavior changes.
