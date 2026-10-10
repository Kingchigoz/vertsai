# Slice 12 — generic importer interface and isolated end-to-end verification

Status: COMPLETE IMPLEMENTABLE CONTRACT. Architect: GPT-6 Astra Medium, 2026-10-07. Slice 11 is independently accepted in SLICE_11_ACCEPTANCE.md. Root may now dispatch Sol High for the complete milestone. This contract defines the remaining Phase 3 UI; it does not change financial, identity, persistence, approval or execution authority. After Sol completes all gates, request ONE whole Phase 3 independent acceptance audit, including this UI and its visual/accessibility evidence. No intermediate tiny audit is required for mechanical fixes.

## 1. Authority, scope and frozen behavior

Generic CSV is the default import path at /app/trades/import. A named Trade The Pool compatibility mode continues to render the existing TradeImport component with its existing props and existing actions. Unknown legitimate CSV formats enter the generic mapping workflow. Provider recognition is optional assistance and never financial authority. Preserve the existing route's authentication, owned-account discovery, timezone preference and resumable legacy jobs behavior. Use the existing visual system, spacing, typography, colors, surfaces and Button components; no redesign, new UI dependency, global stylesheet change, product interview or design-context file is needed.

Accepted backend contracts are authoritative: DIRECTIVE.md, INVARIANTS.md, SLICE_10_CONTRACT/acceptance where present, SLICE_11_CONTRACT.md/acceptance, existing pure mapping/review/preview and durable session/job APIs. Freeze their production code except the explicitly new read-only inspection exposure below. Do not implement parsing, trade reconstruction, fee summation, FX, P&L, duplicate determination or confirmation acceptance logic in the client. Browser state and URL are presentation/recovery hints, never authorization. Preserve UNKNOWN != ZERO, no implicit FX or cost authority, exact total-component declarations, generic origin/provenance, current confirmation binding, conservative instrument/execution identity, claim/overlap policy, browser Firestore denial, Calendar 8,000 protection and all Phase 1/2 behavior.

Installed Next guidance has been read: app getting-started mutating-data and linking-and-navigating; use-client, use-search-params and page API documentation. Re-read relevant sections before implementation. Keep server-only imports out of browser graphs; use type-only backend imports. The page's searchParams is asynchronous in this installed Next version. Server Actions remain authenticated POST boundaries, not trusted merely because imported by a component.

## 2. Route and client architecture

Modify only the existing import page among existing production files. It authenticates as today, reads owned accounts once, preserves active-only account props and existing resumable-job discovery for the legacy component, and passes a serializable owned account projection including status to the generic entry. Archived accounts may be selectable for read-only recovery; they cannot start, edit, approve or resume imports. Backend checks remain final authority for races.

New TradeImportEntry selects generic by default and explicit Trade The Pool compatibility mode. Preserve the original TradeImport component and import/actions.ts byte-for-byte. Generic UI uses an injectable typed client port: the production adapter calls existing Server Actions, while the core UI/controller can execute with an isolated fixture adapter without importing real actions, auth or Firebase. Production composition wires that port within a client component; do not pass ordinary functions across a server/client boundary.

Define a bounded client controller/state machine for idle/account/session selection, reservation/upload, mapping review, preview, approval/handoff and job progress. At most one mutation in flight for a selected session. Disable conflicting controls; submit each mapping edit/confirmation using the most recently acknowledged server draft revision. Guard every asynchronous response by account/session selection generation and request sequence. Switching account, session or mode invalidates pending presentation results and clears file, preview, checkbox, errors and mapping caches belonging to the previous selection. A server mutation already in flight may finish; it must never render as belonging to the new selection. No effect may perform an approval or job resume.

URL query contract: mode=generic|ttp, account=<owned account id>, session=<64 lowercase hex session id>. Await page searchParams, accept only scalar valid values, ignore invalid/unknown mode and invalid selector values safely. Session lookup is always account-scoped through authenticated actions; a URL does not establish ownership. Update only these hints in the URL after selection/reservation so reload/bookmark can recover. Use Next-supported navigation or history with proper popstate handling. Never put CSV, mapping values, financial data, preview digest, acknowledgment, uid or credentials in URL/localStorage/sessionStorage. React memory can retain the selected File only until durable upload is known accepted. No console logging source rows or financial values.

## 3. New bounded read-only inspection exposure

Existing public review DTOs intentionally omit source headers/samples/suggestions. Add one separate exposure rather than widening any accepted API or importing retained source into the browser.

New exact action export: getImportSessionInspectionAction(input: unknown). New service: getImportSessionInspectionForUser(uid: string, input: unknown). New pure contract decoder/projector in session-inspection-contract.ts. Request has exactly {version:1, accountId, sessionId, columnPageIndex}; validate plain data using existing bounded runtime conventions, existing account/session ID rules and integer columnPageIndex 0..15. Accessors, exotic prototypes, unknown keys, oversized input and invalid scalar values refuse using existing session-request-invalid/session-resource-limit codes; no coercion. Authentication comes from getSessionUser, missing user returns the existing unauthenticated result convention. Caller cannot supply uid/source/draft/schema or confirmation data.

Service uses accepted readImportSession(uid, {accountId,sessionId}) and its integrity-checked private retained source and draft. It must require state reviewing or preview-ready with retained source/draft. Awaiting-upload and job-linked refuse with session-state-conflict. Archived owned-account reads follow accepted read semantics. No repository export/transaction/write is needed. Propagate accepted missing/ownership/integrity failures without revealing another owner's existence. Invoke existing inspectImportSource and suggestImportMappings unchanged. Check their schema fingerprint agrees with loaded session/source. Projection cannot create a mapping, apply suggestions, accept confirmations or change revision.

Successful result is {ok:true,value:InspectionView}; errors use the existing ImportSessionResult union, mapping unexpected projection/root-binding failures to session-record-invalid and propagating source-integrity-invalid from retained-source validation. Exact InspectionView fields:

- version:1, accountId, sessionId, state (reviewing|preview-ready), draftRevision, artifactDigest, structuralSchemaFingerprint.
- filename, originalBytes, delimiter, rowCount, columnCount from accepted retained source/session.
- columnPageIndex, columnPageCount = ceil(columnCount/8), with out-of-range page refused as session-request-invalid. Existing source max128columns bounds count at16.
- profileSampledRowCount and profileSampleComplete from existing inspection (at most100rows); visibleSampleRowCount = min(rowCount,5) and visibleSampleComplete = rowCount<=5.
- selectedTemplate copied as the exact accepted nullable advisory saved-template reference; no template draft or approvals.
- columns: at most8 consecutive columns starting pageIndex*8, each {ordinal,header,emptyHeader,entirelyEmpty,sampledEmptyCells,sampledNonEmptyCells}. Header is the exact accepted source header, unnormalized and untruncated. Existing accepted header bounds apply.
- sampleRows: first at most5 source data rows, each {sourceOrdinal,line,cells:[{ordinal,text,truncated}]}; cells contain only that page's column window. text is at most160 Unicode code points of the original cell, truncated indicates additional content. Do not mutate retained data. A truncated cell is never submitted as a mapping constant or interpreted as a complete source value.
- suggestions: existing ImportColumnSuggestion objects whose input.ordinal lies in the page window, unchanged evidence/confidence/ambiguities; totalSuggestionCount is the global accepted suggestions array length and suppressedSuggestionCount is the accepted global count. unmatchedColumnOrdinals contains only this window's accepted unmatched ordinals.

Bound the entire successful JSON result including wrapper to 600*1024 bytes; fail session-resource-limit if exceeded. Request budget 8192 bytes. Never return raw source, source shards, raw 100-row sample, all data rows, plan/work, claims, hidden account records or acknowledgments. Escape source data with ordinary React text rendering; no dangerouslySetInnerHTML, spreadsheet evaluation, clickable source-derived URLs or downloaded executable content. UI clearly labels five-row display clipping and the separate100-row profile sample. Header/sample pages are fetched on demand and cached only for the current source/schema/revision selection; stale page responses cannot replace current data. This is the only new public backend capability authorized in this slice.

## 4. Complete generic user workflow

### Account, recovery and upload

Show active account selector with exact account currency/market context, start-new and existing durable session list. Use listImportSessionsAction per selected owned account, with explicit refresh and readable source filename/state/updated time. Selecting a session reads getImportSessionAction and then loads the correct durable review/preview/handoff state. A reload must not start a new reservation. Read-only recovery for archived accounts clearly explains inactive restrictions. Unlinked sessions can be explicitly removed through existing removeImportSessionAction with the latest expected revision; linked sessions cannot be removed. Show quota errors honestly:10sessions/account,20/UID and retained linked-session limitation; do not invent cleanup or silently discard sessions.

Start-new uses crypto.randomUUID() once per attempted reservation and beginImportSessionAction. Preserve the request ID while a lost reservation response is retried. After known reservation persist only account/session URL hints. Upload form provides CSV file, accepted delimiter choices auto/comma/semicolon/tab/pipe and explicit header-row confirmation. Post exactly file,delimiter,headerConfirmed to acceptImportUploadAction. Display2MiB accepted input limit and actual parse/resource diagnostics. Explain that source is saved for recovery and trades are written only after approval; do not promise nothing is saved before approval.

After accepted source, clear File state and never ask for it again for mapping, preview, approval or resume. If upload response is lost, first re-read the same session: accepted states recover without a second upload; awaiting-upload may retry the held File with the same reservation. A reloaded unaccepted reservation may require selecting the original file because acceptance is not known durable. No generic preview/approval/resume form contains a File. Do not silently create a new session after any failure.

### Inspection and mapping

Display bounded headers/sample pages and advisory suggestion evidence. Suggestions do not change the draft until a user selects Apply for a suggestion or explicitly chooses Apply selected suggestions. Any bulk application serializes existing edit commands using each response's revision; stop on conflict/error, show what was applied, and reload current review. Never autoaccept an ambiguity or overwrite an existing target without explicit user choice. Suggestions create mappings only, never financial authority or confirmations.

Provide ordinary labeled controls covering every accepted canonical mapping target, including all optional financial observations and totalExecutionCost; a raw JSON editor is not a substitute. Support accepted input kinds column, constant, compose and unavailable; preserve exact ordinal/header references. Column choices can be fetched from the bounded header pages. Compose selects accepted columns/separator; unavailable explicitly distinguishes missing/unknown and reason. Expose accepted transforms and optional flag, remove mapping and ignored-column editing. Keep server contract enum/range validation authoritative. Constants get stable syntactically valid confirmation refs associated with that target (for example ui:constant:<target with dots replaced by colons>); changing the value still requires current server-issued confirmation. Do not convert clipped samples into constants.

Context panels cover action value→buy/sell/positionEffect mapping and quantity-sign policy; time format/source timezone/explicit timezone/DST-fold handling; row/file currency and mixed-currency policy; fee sign and included cost kind; external execution/order/provider-account identifier namespace policy; workflow row granularity/exact-price precision/scale/reported-P&L split; and financial semantics scope,basis,authority,completeness and explicit totalExecutionCost included-component declaration. Use accepted enum options/types without adding values or semantics. Initial unknown choices remain unset; account currency, remembered legacy timezone, header matching, numerical equality and zero must not silently fill/confirm financial meaning. Optional advanced panels can be collapsed, but all supported semantics must be reachable with labeled controls. Server reports explain unsupported legitimate instruments/context rather than rejecting an unknown broker.

Show mapping evaluation readiness, bounded diagnostics and suppressed counts directly. Every edit uses applyImportSessionReviewAction and authoritative returned report/revision. Show invalidated confirmation references in understandable language and require fresh review. Confirmation controls display current server requests with human-readable meaning and the corresponding current draft value/context; opaque digests alone are insufficient. Accept/revoke each request explicitly using current schemaFingerprint,mappingDigest,mappingRevision and confirmationRef from the current report. Never manufacture acceptedValue, infer authority from checked UI defaults, silently accept all requests or replay old confirmations after edits/template application. A request's confirmation is valid only when acknowledged by the server. Conflicts reload and explain that review changed.

### Saved mappings

List UID-owned immutable saved templates through accepted actions, showing label/schema compatibility. Enable save only when current executable review meets existing API requirements; label is explicitly entered, save is a new immutable snapshot, no invented overwrite/rename. Read/apply the exact selected mappingId/revision1 using current session revision. Incompatible schema remains blocked by server; no fuzzy remapping. A successful apply uses returned server draft/report/association, clears prior confirmation UI and explains fresh confirmation is required. Delete snapshot with explicit user intent and expectedMappingRevision1; explain already copied sessions remain usable. Missing/deleted templates and concurrent changes give actionable errors without affecting retained source. Never treat template/provider association as canonical origin or approval authority.

### Preview and approval

Build/read/page/return-to-review through existing preview-actions.ts. Display receipt status, ready/new/duplicate/overlap/blocking/warning/suppression counts and account/source context exactly, plus bounded display pages at existing100trades/page. No all-pages prefetch or client exclusion selection. Preview can be blocked or no-work; these states cannot approve. Diagnostic details remain available within existing bounds. Unknown amounts render Unavailable with reason, not0; display available money in the server-validated selected-account currency using existing formatting conventions, with no client recomputation or rounding-derived authority. Currency/account context drift errors invalidate presentation and require fresh preview.

Render explicit acknowledgment of the displayed source characteristics and approval scope. Checkbox starts unchecked whenever preview/account/session/revision changes, is not persisted, and is not restored from a saved mapping. The button says Approve and import with the new-work count, and only enables for confirmable current preview and checked acknowledgment. On this explicit click call approveImportSessionPreviewAction with exact current expectedRevision/previewDigest and acknowledgeSourceCharacteristics:true. Do not send a client plan, source rows, currency, fees or confirmations. Server atomically establishes durable job handoff; UI never writes Firestore.

If handoff succeeds, that same explicit click may execute ONE existing importAction(EMPTY_IMPORT_STATE,FormData) with exactly intent=resume,accountId,jobId and no file. This is the existing bounded resume execution, not a new engine/worker. Repeated clicks are disabled while pending. Further execution requires explicit Continue import/Resume user action; no effect, timer, polling, reload or visibility event resumes automatically. No new job execution architecture is allowed.

### Durable progress and lost responses

After approval/read recovery use readImportSessionHandoffAction as authoritative association/progress, supplemented by existing importJobStatusAction only if needed. Render expected/prepared/processed/committed/duplicate counts and state; never declare completed from a local toast or infer a trade count beyond returned data. Completed state links to existing trades/account pages. Existing resumeImportAction/importAction retains revalidation and bounded processing behavior.

Lost approval response: re-read the same session and handoff first. If job-linked, show existing job without creating/reapproving/reuploading. If still preview-ready, a user retry sends the same existing approval token; backend decides stale/current validity. Lost execution response: read durable handoff/status, display progress and offer explicit resume only where accepted engine state allows. Missing/corrupt handoff/job/plan or stale ownership/context failures show blocked recovery; do not recreate a missing job, reset a linked session, fall back to legacy import or prompt for a replacement file. Multiple tabs and stale revisions must remain safe through existing backend checks and client response guards. Read refresh is user-triggered; no unbounded poller or automatic background execution in Phase3.

## 5. Presentation and accessibility acceptance

Preserve the existing app's visual identity and component patterns. Provide a clear step progression without giant all-at-once forms; advanced mapping/context panels remain discoverable. Every input has a visible label; use fieldsets/legends for grouped semantics, actual buttons with type, keyboard-accessible controls, semantic tables, status/error live regions and focus movement only on intentional step transitions/errors. Pending operations expose disabled/busy state; preserve typed values through server error and do not remount/focus-steal on every mapping edit. Error text associates with its field or operation. Distinguish destructive remove/delete from normal navigation. No color-only meaning. Respect reduced motion; no new motion library or elaborate animation.

At desktop1366x900 (or1440x900) and mobile390x844, no page-level horizontal overflow or unreachable controls. Wide sample/preview tables may scroll inside labeled bounded regions. Long malicious headers/filenames wrap or truncate visibly without corrupting layout; full exact header remains available through accessible text/title where appropriate. Document screenshots of upload, mapping review, blocked preview, confirmable preview and progress/recovery across a bounded representative desktop/mobile set. Whole Phase3 audit reviews these artifacts and keyboard/accessibility observations alongside functional evidence.

## 6. Isolated verification architecture and matrix

All testing is local fixture/in-memory only. No live login, Firebase credentials, live accounts or production writes. Use existing import-firestore test harness and actual services/repositories for behavioral end-to-end tests. Core UI/controller runs with injected port; production adapter is thin and tested for exact action bindings. Browser fixtures import only core UI/controller and safe DTO fixtures/mock port. They must never import real actions, auth, Firebase/admin initialization, the real app layout or real data routes. No npm installs or dependency/config changes.

Provide scripts/import-ui-preview.mjs as a local-only fixture launcher that generates an isolated minimal Next app under a dedicated /private/tmp directory, uses installed repo dependencies and copied/symlinked safe component/style assets, binds loopback and has no production environment/credential inheritance. Allow only UI fixture module graph and deny real action/server/Firebase modules; fail closed on graph/fixture setup error. Do not add a production dev/QA route or deployment switch. The fixture app may reuse existing CSS read-only. Document exact launch/stop and fixture-scenario controls. Use available browser tooling for actual clicking, keyboard checks and screenshots. If local browser tooling/runtime is unavailable, record exact attempted command/error and remaining verification clearly; do not claim browser/E2E completion from source-string checks alone. Root resolves infrastructure; no production fallback.

New tests must include all of these behavioral families with meaningful assertions:

I1 inspection request decoder: valid pages0/last; missing/extra/accessor/prototype/oversized/negative/noninteger/out-of-range inputs; unauthenticated, cross-user/account, nonexistent and inactive read; awaiting/linked refusal; corrupt source/draft refusal; exact8column/5row/160codepoint projection, multibyte truncation, duplicate/empty/long headers, first/last windows, sample profile counts,600KiB cap, unchanged suggestion evidence and no writes.

U1 primary route/mode behavior and preserved legacy props; account/session selection, empty/archived states, deep-link/reload/back-forward recovery; deferred responses across account/session/mode switching cannot contaminate UI; concurrent mutation rejection and same-revision serial command behavior.

U2 reserve/upload once through actual in-memory service port, lost reservation/upload response recovery, failed parse retry same reservation, accepted upload drops File; every subsequent request contains no File. Source XSS/formula-like/long values render inert.

U3 manual column/constant/compose/unavailable/transform/ignored mapping controls, suggestion explicit application/ambiguity/overwrite handling, all context fields and financial authority panels; fresh confirmation accept/revoke/current bindings; edit/template invalidation; unknown versus explicit zero; component-only/equality/advisory/provider matches never manufacture total authority; mixed currency and unsupported-context diagnostics preserved.

U4 template save/list/read/apply/delete, incompatible schema refusal, deleted copied template recovery, no retained confirmations, immutable snapshot labels and quota errors.

U5 actual bounded CSV→retained source→mapping/context edits→fresh confirmations→preview→explicit acknowledgment→atomic handoff→unchanged resume engine→durable completed recovery, using real in-memory repository/service execution and fixture CSV. Assert only explicit approve/resume causes trade writes; no double count; matching final money/provenance to authoritative backend values. Test a blocked financial case and a complete authoritative case, no-work/duplicate and overlap refusal, stale preview/context/claim/edit race, lost approval/resume responses, same-token double-click/two-tab path, missing linked job/plan refusal, archived refusal and no source read during existing engine resume.

U6 preview pagination/diagnostic truncation/suppression; unavailable amounts; checkbox reset; count/state rendering, explicit bounded continuation, no automatic execution on mount/reload/refresh; retained linked quota error with useful copy.

U7 runtime-rendered semantic controls/labels/errors/busy/keyboard behavior and safe browser fixture interactions/screenshots at both viewport sizes. Source-text assertions may supplement but never replace controller/service/runtime behavior. Reuse accepted expensive backend fixtures where possible; do not rewrite accepted financial tests to mirror UI implementation.

Run all new focused tests, all65Slice11,120Slice10, exact196accepted,211foundations,179legacy and applicable existing UI/security/Calendar tests using authoritative existing command arrays. Run unchanged working-tree npx tsc --noEmit, targeted ESLint for every modified/new TS/TSX with zero warnings, git diff --check, hash verification and full npm test. Avoid heavy simultaneous full/type suites that previously caused child-process timeouts. Sole known unchanged Account harness failure can remain explicitly classified; no new failure or timeout is accepted as unrelated without evidence. Record current external HEAD/staging/concurrent work, commands/counts/logs/screenshots and constraints.

## 7. Exact implementation allowlist and hash policy

Existing production file allowed to change:
- app/app/trades/import/page.tsx (generic entry/owned-account projection/query hints; preserve legacy wiring).

New production files allowed:
- app/app/trades/import/inspection-actions.ts
- lib/server/import-inspection.ts
- lib/trading/import/session-inspection-contract.ts
- lib/trading/import/import-ui-state.ts
- lib/trading/import/import-ui-labels.ts
- components/app/import/TradeImportEntry.tsx
- components/app/import/GenericTradeImport.tsx
- components/app/import/ImportMappingEditor.tsx
- components/app/import/ImportContextEditor.tsx
- components/app/import/ImportConfirmationReview.tsx
- components/app/import/ImportSourceInspection.tsx
- components/app/import/ImportPreview.tsx
- components/app/import/ImportSessionRecovery.tsx
- components/app/import/ImportSavedMappings.tsx
- components/app/import/import-client-port.ts

New tests/fixtures/tooling/docs allowed:
- tests/import-phase-3-inspection-contract.test.ts
- tests/import-phase-3-inspection-service.test.ts
- tests/import-phase-3-inspection-actions.test.ts
- tests/import-phase-3-ui-state.test.ts
- tests/import-phase-3-ui-render.test.ts
- tests/import-phase-3-ui-end-to-end.test.ts
- tests/helpers/import-phase-3-slice-12.ts
- tests/fixtures/import-ui-preview.tsx
- tests/fixtures/import-phase-3-slice-12-hashes.json
- scripts/import-ui-preview.mjs
- docs/import-phase-3-slice-12.md
- .agent/importer/** (coordination/evidence only; root owns actor transitions).

Existing test helper tests/helpers/import-firestore.ts may receive only additional module wiring needed to load new inspection service and UI in-memory port. Preserve all accepted existing mocks/behavior/assertions. Existing test tests/trade-import-ux.test.ts may change only route-entry source expectations demonstrably invalidated by generic-default page composition, if present; preserve every legacy TradeImport/actions behavioral assertion and add generic assertions instead of deleting coverage. No other existing test/source edit is authorized. If additional component decomposition is mechanically necessary, Sol may add private files solely within components/app/import/ and document their exact paths in the inventory; this grants no new API/semantics/dependency and cannot touch shared components. Test local CSV strings may live within the allowed new fixture/helper, no external data.

Freeze both accepted inventory files byte-for-byte. Frozen Slice10 SHA f77973d1183a7a342ee12450f1180a3678e9d9bf99b9bfe17880333933b7af53; frozen Slice11 SHA a6f5933440f905849d72aca89ba940dd4d449ce53a21d73a1737b9c0c02f9ef7. New Slice12 inventory embeds or references exact accepted maps and frozen manifest SHAs. Only page.tsx and, when actually changed as allowed, import-firestore helper and trade-import-ux test are authorized hash supersessions of accepted entries. Record old/new hash and reason for each, keep original accepted hash as historical evidence, and include every new/changed importer candidate file. All other accepted hashes remain exact and all10retired hashes remain absent. No blanket retirement, old manifest rewrite or baseline command relaxation.

Explicitly forbidden: changes to accepted financial/evaluation/mapping/suggestion/identity/claims/reconstruction/preview/session/mapping/handoff/job engines or existing actions/services/repos; legacy TradeImport; auth, account/trade/Calendar code, Firestore rules/indexes, package manifests/lockfiles, Next/TS/lint config, shared UI/global CSS; unrelated coach/insights files. Do not stage/commit/push/deploy or write production data. A genuinely missing semantic/API capability beyond the inspection exposure is an architectural blocker for Astra; ordinary UI fixes, test wiring, type/lint/hash updates within these boundaries remain Sol's responsibility.

## 8. Completion and next boundary

Sol completes the entire implementation and self-correction gate before returning. Maintain SLICE_12_PROGRESS.md, VALIDATION.md, HASHES.json and a Slice12 verification artifact with precise file/hash/gate/browser evidence. Root verifies transition to PHASE_AUDIT. Astra then conducts one whole Phase3 audit of accepted backend invariants plus actual UI and end-to-end evidence, issuing acceptance or one complete consolidated packet with directive-required fields. No claim of Phase3 acceptance precedes that independent audit. At acceptance root records PHASE3ACCEPTED/HUMAN_CHECKPOINT and exact diff/files/tests/hashes; no automatic git/deployment. Astra defines Phase4 separately under continuation authorization, including durable workers/progress and linked-session retention/quota lifecycle; none is invented inside this UI milestone.

## Addendum A — required stored-preview recovery projection

SLICE_12_RECOVERY_ADDENDUM.md is an authoritative additive part of this contract, issued during implementation after actual public API gaps were identified. It defines one separate bounded read-only endpoint for integrity-checked stored preview token/context/global classification counts. It explicitly preserves current validation/approval authority and all accepted production files. Its five new-file allowlist entries and tests augment this contract; no extra baseline supersessions. This supersedes the earlier statement that inspection is the only new public backend capability. Implement both documents before the whole Phase3 gate.
