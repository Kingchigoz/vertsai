# Trades test failure audit

All 22 failures, individually diagnosed. Original line numbers refer to pre-fix source; current lines differ. Same first failures before final Claude UI proves chronology only, not correctness.

The detailed machine-readable record is [trades-test-failure-audit.json](trades-test-failure-audit.json). Each entry includes assertion, production files, cause, introduction evidence, classification, wrong side, approved superseding contract where relevant, and precise repair. Final integrated verification is pending.

## Every original failure

### 1. `tests/import-checkpoint-boundary.test.ts:43`

all 285 original accepted hashes remain raw current bytes or exactly seven reversible historical projections

**Assertion:** tests/helpers/import-checkpoint-boundary.ts:64 requires bytesHash(current) === row.new, called by tests/import-checkpoint-boundary.test.ts:48 for each accepted inventory path.

**Production paths:** `app/app/calendar/page.tsx`

**Cause / wrong side:** Normal Calendar equals authentic historical original and baseline source byte-for-byte. The test is running with ordinary worktree cwd rather than its accepted private checkpoint. Test assertion is right for its specified checkpoint; applying it to normal worktree is wrong context. It must not be repinned to accept all current worktree as old checkpoint.

**Classification:** HISTORICAL_CHECKPOINT_SNAPSHOT_SELECTION_MISMATCH

**Introduction:** Present before Trades core edits: original implementation baseline captured 2026-10-09T00:37:34Z has exact same Calendar bytes. Source cause is index-only frozen boundary design, not current Trades/UI.

**Resolution:** Execute the entire unchanged projected historical test file in the exact sealed projected tree, including every prerequisite, closure, inverse and negative control. Add the separate exact current successor guard.

### 2. `tests/import-checkpoint-boundary.test.ts:50`

36 exact full-byte prerequisites and 11 reversible projections exclude 18 unrelated changes

**Assertion:** tests/import-checkpoint-boundary.test.ts:62 rawCheckpointHash(path) === row.newSha256 in authority.projections.

**Production paths:** `app/app/calendar/page.tsx`, `components/app/CalendarMonthGrid.tsx`, `lib/coach-facts.ts`, `lib/firestore/coach-context.ts`, `app/app/insights/page.tsx`, `components/app/insights/InsightsScreen.tsx`, `lib/firestore/coach-handoff.ts`, `lib/coach-room.ts`, `lib/coach-ai.ts`, `lib/firestore/coach-conversations.ts`, `components/app/coach/room/parts.tsx`

**Cause / wrong side:** All36 full prerequisites match; all11 projected sources instead match their original proposal bytes. This exactly accords with preserving normal worktree while staging private projection blobs. Historical assertion correct; wrong snapshot invocation. No authority here to remove current Development/FirstRun or alter unrelated product source.

**Classification:** HISTORICAL_CHECKPOINT_SNAPSHOT_SELECTION_MISMATCH

**Introduction:** Calendar proposal bytes already present unchanged at pre-Trades capture. Later workspace-mountain source changes postdate that capture, so they are an additional masked context conflict, not proof of a Calendar regression.

**Resolution:** Execute the entire unchanged projected historical test file in the exact sealed projected tree, including every prerequisite, closure, inverse and negative control. Add the separate exact current successor guard.

### 3. `tests/import-checkpoint-boundary.test.ts:110`

negative controls reject eighth overrides, wrong old hashes, changed financial core, archive and projection tampering, and forbidden imports

**Assertion:** tests/import-checkpoint-boundary.test.ts:119 calls currentCheckpointHash for a positive temp copy before archive/projection tampering controls. Current Calendar copy is old f9e..., helper requires projected b479....

**Production paths:** `app/app/calendar/page.tsx`

**Cause / wrong side:** Initial eighth override and wrong-old assertions execute; positive temp projection check fails before archive tampering, changed core, corrupt inverse and forbidden dependency checks complete. Historical expected new byte is correct. The fixture copied normal-source bytes into a checkpoint that expects projected-source bytes.

**Classification:** NEGATIVE_CONTROL_POSITIVE_PRECONDITION_USES_WRONG_CHECKPOINT_BYTES

**Introduction:** Same baseline Calendar context as other two boundary failures. Not evidence the negative controls reject tampering in this run.

**Resolution:** Execute the entire unchanged projected historical test file in the exact sealed projected tree, including every prerequisite, closure, inverse and negative control. Add the separate exact current successor guard.

### 4. `tests/import-phase-3-ui-state.test.ts:15`

U1.05 immutable accepted inventories and explicit Slice12 supersessions protect all prior engines

**Assertion:** tests/import-phase-3-ui-state.test.ts:15 -> currentPhase5Hash checks phase5 expected terminal bytes; helper source at tests/helpers/import-phase-5.ts:134 requires authority.hash(path) === currentPhase6Hash(path,record.new).

**Production paths:** `firestore.indexes.json`

**Cause / wrong side:** Trades source uses approved bounded query indexes and route contract; its bytes differ old immutable importer terminal. Existing accepted six-path authority lives only in temp evidence and current frozen helpers do not delegate to it. Old pins and preservation assertions are correct. Live current successor integration is incomplete; replacing historical pins would destroy evidence.

**Classification:** NECESSARY_APPROVED_TRADES_SUCCESSOR_NOT_REGISTERED_IN_EXECUTABLE_LIVE_HASH_CHAIN

**Introduction:** Original implementation capture has old inventory hash. Initial Trades candidate first differs. Three index failures introduced in initial Trades core, not final UI. Phase6 detail changed from accepted original4aa34e... to corec12c5e..., later471472... before summary, current8055d4... after summary; exact chronology authenticated by separate snapshots.

**Resolution:** Execute the entire unchanged original hash test file in the sealed raw historical tree. Register the approved six-path successor and exact current guard with predecessor archives, diffs, inverses and narrow mechanical/test changes. Preserve every historical hash and allowlist.

### 5. `tests/import-phase-4-hashes.test.ts:9`

W1.05 frozen Phase3 exact128 baseline and exact allowlist Phase4 supersessions/new candidate hashes

**Assertion:** tests/import-phase-4-hashes.test.ts:9 explicit supersession loop -> currentPhase5Hash, tests/helpers/import-phase-5.ts:134.

**Production paths:** `firestore.indexes.json`

**Cause / wrong side:** Trades source uses approved bounded query indexes and route contract; its bytes differ old immutable importer terminal. Existing accepted six-path authority lives only in temp evidence and current frozen helpers do not delegate to it. Old pins and preservation assertions are correct. Live current successor integration is incomplete; replacing historical pins would destroy evidence.

**Classification:** NECESSARY_APPROVED_TRADES_SUCCESSOR_NOT_REGISTERED_IN_EXECUTABLE_LIVE_HASH_CHAIN

**Introduction:** Original implementation capture has old inventory hash. Initial Trades candidate first differs. Three index failures introduced in initial Trades core, not final UI. Phase6 detail changed from accepted original4aa34e... to corec12c5e..., later471472... before summary, current8055d4... after summary; exact chronology authenticated by separate snapshots.

**Resolution:** Execute the entire unchanged original hash test file in the sealed raw historical tree. Register the approved six-path successor and exact current guard with predecessor archives, diffs, inverses and narrow mechanical/test changes. Preserve every historical hash and allowlist.

### 6. `tests/import-phase-5-edits.test.ts:29`

F5-07.06

**Assertion:** loadFinancialEditAction closed historical dependency allowlist rejects lib/trades-navigation.ts before financial assertions

**Production paths:** `app/app/trades/actions.ts`, `lib/trades-navigation.ts`, `lib/firestore/trades-view.ts`, `lib/firestore/trades.ts`

**Cause / wrong side:** Approved Trades architecture introduced safe return-context parsing and actual owned origin validation. Frozen historical financial test loader permits only action + lib/trading and thus does not represent current approved dependency closure. test infrastructure

**Classification:** invalid test setup after intentional approved change; requires legitimate successor harness

**Introduction:** Approved Trades rebuild uncommitted; earlier accepted Trades follow-on explicitly records F5 loader blockage and 39 passing actual successor tests. Exact commit unavailable because changes uncommitted.

**Resolution:** New exact dependency successor helper sharing actual currentFinancialAction loader; original F5 assertions unchanged. Actual repository financial writes and ownership validator execute; only infrastructure replaced. Keep archived original loader source and predecessor test evidence.

### 7. `tests/import-phase-5-hashes.test.ts:5`

F5-11.02 exact159 accepted union and closed base/addendum supersession chain preserve historical values and retired guards

**Assertion:** tests/import-phase-5-hashes.test.ts:12 accepted union loop -> currentPhase5Hash, tests/helpers/import-phase-5.ts:134.

**Production paths:** `firestore.indexes.json`

**Cause / wrong side:** Trades source uses approved bounded query indexes and route contract; its bytes differ old immutable importer terminal. Existing accepted six-path authority lives only in temp evidence and current frozen helpers do not delegate to it. Old pins and preservation assertions are correct. Live current successor integration is incomplete; replacing historical pins would destroy evidence.

**Classification:** NECESSARY_APPROVED_TRADES_SUCCESSOR_NOT_REGISTERED_IN_EXECUTABLE_LIVE_HASH_CHAIN

**Introduction:** Original implementation capture has old inventory hash. Initial Trades candidate first differs. Three index failures introduced in initial Trades core, not final UI. Phase6 detail changed from accepted original4aa34e... to corec12c5e..., later471472... before summary, current8055d4... after summary; exact chronology authenticated by separate snapshots.

**Resolution:** Execute the entire unchanged original hash test file in the sealed raw historical tree. Register the approved six-path successor and exact current guard with predecessor archives, diffs, inverses and narrow mechanical/test changes. Preserve every historical hash and allowlist.

### 8. `tests/import-phase-6-hashes.test.ts:7`

F6-10.01 immutable256 accepted union, exact53/29 authority and individual supersessions preserve every protected byte and ten retired guards

**Assertion:** tests/import-phase-6-hashes.test.ts:12 accepted union loop -> currentPhase6Hash explicit supersession raw-source check at tests/helpers/import-phase-5.ts:155.

**Production paths:** `app/app/trades/[tradeId]/page.tsx`

**Cause / wrong side:** Trades source uses approved bounded query indexes and route contract; its bytes differ old immutable importer terminal. Existing accepted six-path authority lives only in temp evidence and current frozen helpers do not delegate to it. Old pins and preservation assertions are correct. Live current successor integration is incomplete; replacing historical pins would destroy evidence.

**Classification:** NECESSARY_APPROVED_TRADES_SUCCESSOR_NOT_REGISTERED_IN_EXECUTABLE_LIVE_HASH_CHAIN

**Introduction:** Original implementation capture has old inventory hash. Initial Trades candidate first differs. Three index failures introduced in initial Trades core, not final UI. Phase6 detail changed from accepted original4aa34e... to corec12c5e..., later471472... before summary, current8055d4... after summary; exact chronology authenticated by separate snapshots.

**Resolution:** Execute the entire unchanged original hash test file in the sealed raw historical tree. Register the approved six-path successor and exact current guard with predecessor archives, diffs, inverses and narrow mechanical/test changes. Preserve every historical hash and allowlist.

### 9. `tests/playbook-presentation.test.ts:112`

opens a modal dialog from the screenshot and loads the original through the setup's own action

**Assertion:** The input did not match the regular expression /dialog\.current\?\.showModal\(\)/. Input:

**Production paths:** `app/app/playbook/[setupId]/page.tsx`, `components/app/SetupScreenshotPreview.tsx`, `components/app/media/ScreenshotViewer.tsx`, `app/app/playbook/actions.ts`

**Cause / wrong side:** Playbook detail still passes signExampleAction; adapter captures opener and sets index; non-null index mounts shared ScreenshotViewer. Shared effect calls node.showModal; OriginalImage invokes signOriginal(selected shot.id) on mount; adapter calls signOriginal(setupId,id). No original fetched at thumbnail render. test expectation; no current production correction proven necessary by this first failure

**Classification:** obsolete-source-composition-or-spelling-expectation; behavioral requirement retained

**Introduction:** Uncommitted approved rebuild; shared viewer/lazy Legacy changes already present in the pre-final-UI summary snapshot. Exact editor/commit cannot be determined from uncommitted captures. The current setup restoration is approved by the summary amendment.

**Resolution:** Precisely replace obsolete source-composition/spelling assertions with the actual adapter/viewer, owned route, projection or mounted presentation behavior. Retain detail -> adapter -> setup action check; exercise actual adapter activation and assert correct setupId/selected shot ID, no signing before activation, wrapNavigation=true. Exercise actual shared viewer mount effect/native showModal and labeled dialog. Do not merely change target string to viewer: call is node.showModal(), not old spelling. Retain server-owned action/repository foreign-parent and unsafe ID tests; no client UID added.

### 10. `tests/playbook-presentation.test.ts:118`

closes from its Close button and the backdrop, and Escape through the native dialog

**Assertion:** The input did not match the regular expression /onClick=\{\(\) => dialog\.current\?\.close\(\)\}/. Input:

**Production paths:** `components/app/media/ScreenshotViewer.tsx`, `components/app/SetupScreenshotPreview.tsx`

**Cause / wrong side:** Shared viewer has Close -> dialog.close; dialog backdrop guard closes only target===currentTarget; image-area whitespace also calls parent close. Native dialog cancel is not prevented; onClose calls adapter setIndex(null). test expectation; no current production correction proven necessary by this first failure

**Classification:** obsolete-source-composition-or-spelling-expectation; behavioral requirement retained

**Introduction:** Uncommitted approved rebuild; shared viewer/lazy Legacy changes already present in the pre-final-UI summary snapshot. Exact editor/commit cannot be determined from uncommitted captures. The current setup restoration is approved by the summary amendment.

**Resolution:** Precisely replace obsolete source-composition/spelling assertions with the actual adapter/viewer, owned route, projection or mounted presentation behavior. Replace all three obsolete wrapper regex assertions, not only first. Invoke actual Close/backdrop event handlers; assert inside-child target does not close; assert parent onClose unmounts adapter viewer. Keep native dialog (and no cancel prevention) check. Real Escape/focus containment requires native-browser Track A evidence; seam alone cannot prove browser behavior.

### 11. `tests/playbook-presentation.test.ts:124`

returns focus to the screenshot that opened it

**Assertion:** The input did not match the regular expression /onClose=\{\(\) => \{[\s\S]*opener\.current\?\.focus/. Input:

**Production paths:** `components/app/SetupScreenshotPreview.tsx`, `components/app/media/ScreenshotViewer.tsx`

**Cause / wrong side:** Adapter still records opener.current=source. Shared viewer effect snapshots opener/fallback; cleanup closes/reinstates scrolling and focuses connected opener or fallback. Focus is intentionally in unmount cleanup instead of wrapper onClose; strict cleanup close events are suppressed. test expectation; no current production correction proven necessary by this first failure

**Classification:** obsolete-source-composition-or-spelling-expectation; behavioral requirement retained

**Introduction:** Uncommitted approved rebuild; shared viewer/lazy Legacy changes already present in the pre-final-UI summary snapshot. Exact editor/commit cannot be determined from uncommitted captures. The current setup restoration is approved by the summary amendment.

**Resolution:** Precisely replace obsolete source-composition/spelling assertions with the actual adapter/viewer, owned route, projection or mounted presentation behavior. Keep opener capture behavior test in adapter. Call shared effect cleanup and assert connected opener receives focus({preventScroll:true}); removed opener uses connected fallback. Retain Strict Mode queued-close suppression and scroll restore tests. Use existing tests/screenshot-viewer.test.ts actual handler seam, extend adapter/close composition coverage as needed.

### 12. `tests/playbook-presentation.test.ts:129`

shows the whole image, never cropped

**Assertion:** The input did not match the regular expression /object-contain/. Input:

**Production paths:** `components/app/SetupScreenshotPreview.tsx`, `components/app/media/ScreenshotViewer.tsx`

**Cause / wrong side:** Wrapper has no raw img (it renders SetupCover). Shared visible image uses width/height of shot and inline objectFit contain/maxWidth100%/maxHeight100%/aspectRatio. A separate aria-hidden 1px img pre-decodes original; selecting first img would inspect the wrong element. test expectation; no current production correction proven necessary by this first failure

**Classification:** obsolete-source-composition-or-spelling-expectation; behavioral requirement retained

**Introduction:** Uncommitted approved rebuild; shared viewer/lazy Legacy changes already present in the pre-final-UI summary snapshot. Exact editor/commit cannot be determined from uncommitted captures. The current setup restoration is approved by the summary amendment.

**Resolution:** Precisely replace obsolete source-composition/spelling assertions with the actual adapter/viewer, owned route, projection or mounted presentation behavior. Render actual OriginalImage through shared viewer and select non-aria-hidden display img; assert stored width/height, objectFit contain, aspect ratio, bounded max width/height default. Retain immediate preview, failed-original retry, selected-original-only and decoded-original transition coverage. Do not ban object-cover across entire adapter; permitted small thumbnails use it.

### 13. `tests/trade-playbook-ux.test.ts:189`

reads the setup beneath the session uid, beside the trade's own link

**Assertion:** The input did not match the regular expression /getSetup\(user\.uid, trade\.setup\.setupId\)/. Input:

**Production paths:** `app/app/trades/[tradeId]/page.tsx`, `lib/firestore/setups.ts`

**Cause / wrong side:** Authenticated detail route passes user.uid with trade.setup.setupId/revision; current getSetup read is Overview-only. The old getSetup regex fails solely because minified source has no spaces. Frozen getSetupRevision has the same spelling issue. No catch-to-null around these readers. test expectation; no current production correction proven necessary by this first failure

**Classification:** obsolete-source-composition-or-spelling-expectation; behavioral requirement retained

**Introduction:** Uncommitted approved rebuild; shared viewer/lazy Legacy changes already present in the pre-final-UI summary snapshot. Exact editor/commit cannot be determined from uncommitted captures. The current setup restoration is approved by the summary amendment.

**Resolution:** Precisely replace obsolete source-composition/spelling assertions with the actual adapter/viewer, owned route, projection or mounted presentation behavior. Replace both formatting regexes with actual route harness and record reads: session UID, setup ID, frozen revision exact; one current setup read on Overview, zero on Chart/Fills/Journal. Cover null link=no setup reads, missing current and missing frozen distinctly; malformed/permission/storage setup errors propagate unchanged. Keep repository owner-isolation/unsafe identity tests; seam proves route forwarding, not Firestore authorization by itself.

### 14. `tests/trade-playbook-ux.test.ts:197`

says all three things a trade can say about its setup

**Assertion:** The input did not match the regular expression /No setup assigned/. Input:

**Production paths:** `lib/trading/trades-presentation.ts`, `components/app/trades/TradeOverview.tsx`, `app/app/trades/[tradeId]/page.tsx`

**Cause / wrong side:** Actual Overview SetupFact renders None linked, frozen name, explicit Setup name not recorded when frozen name unavailable, archived/current/edited/missing notes, and working active or archived Playbook href. Frozen description is omitted under new small facts DTO contract; current name never substitutes for frozen. test expectation; no current production correction proven necessary by this first failure

**Classification:** obsolete-source-composition-or-spelling-expectation; behavioral requirement retained

**Introduction:** Uncommitted approved rebuild; shared viewer/lazy Legacy changes already present in the pre-final-UI summary snapshot. Exact editor/commit cannot be determined from uncommitted captures. The current setup restoration is approved by the summary amendment.

**Resolution:** Precisely replace obsolete source-composition/spelling assertions with the actual adapter/viewer, owned route, projection or mounted presentation behavior. Replace all five obsolete source assertions with actual Overview SSR plus projectTradeSetupLink cases, not only No setup copy. Assert absent link, active/current same revision, archived same revision, edited active, edited archived, current missing with frozen retained, frozen missing with current present, both missing. Archived+edited must communicate both. Assert active/archived href resolves to correct setup; current missing has no link; missing frozen never renders current name; name/revision stays frozen. No requirement to reintroduce frozen description or old describeSetup JSX: approved DTO intentionally contains label/revision/navigation states.

### 15. `tests/trade-playbook-ux.test.ts:205`

notices that the playbook has moved on without claiming to explain how

**Assertion:** The input did not match the regular expression /setup\.revision !== trade\.setup\.revision/. Input:

**Production paths:** `lib/trading/trades-presentation.ts`, `components/app/trades/TradeOverview.tsx`

**Cause / wrong side:** projectTradeSetupLink computes current.revision>frozen link revision, rejects backward current revision and mismatched setup ID. SetupFact shows Edited since/currentVersion plus frozen Version used. Summary amendment explicitly authorizes those revision facts; old Phase3C no-number comment is superseded. test expectation; no current production correction proven necessary by this first failure

**Classification:** obsolete-source-composition-or-spelling-expectation; behavioral requirement retained

**Introduction:** Uncommitted approved rebuild; shared viewer/lazy Legacy changes already present in the pre-final-UI summary snapshot. Exact editor/commit cannot be determined from uncommitted captures. The current setup restoration is approved by the summary amendment.

**Resolution:** Precisely replace obsolete source-composition/spelling assertions with the actual adapter/viewer, owned route, projection or mounted presentation behavior. Use real projection/SSR instead of !== in page and old sentence regex. Assert equal false, higher true, missing current editedSince=null and missing-frozen snapshot still compares linked revision. Retain throws on currentRevision<linked revision and current.id mismatch; malformed setup should propagate. Do not weaken into blanket non-null/current=true check. Replace obsolete no-Revision-source assertion with no-invented-diff/current-name substitution tests; explicit linked/current revision display is approved.

### 16. `tests/trade-playbook-ux.test.ts:223`

joins each historical name rather than silently using the setup's current name

**Assertion:** The input did not match the regular expression /await listSetups\(user\.uid\)/. Input:

**Production paths:** `app/app/trades/page.tsx`, `lib/trading/trades-presentation.ts`, `components/app/trades/TradesList.tsx`

**Cause / wrong side:** Active list Results reads only displayed frozen setup revisions under UID, deduplicated by setup ID:revision, then passes revision name into projectTradeRow/TradeListController; active rendered table is TradesList. Full listSetups/current archive join and TradeTable setupsByTrade prop were replaced by bounded historical DTO reads. test expectation; no current production correction proven necessary by this first failure

**Classification:** obsolete-source-composition-or-spelling-expectation; behavioral requirement retained

**Introduction:** Uncommitted approved rebuild; shared viewer/lazy Legacy changes already present in the pre-final-UI summary snapshot. Exact editor/commit cannot be determined from uncommitted captures. The current setup restoration is approved by the summary amendment.

**Resolution:** Precisely replace obsolete source-composition/spelling assertions with the actual adapter/viewer, owned route, projection or mounted presentation behavior. Replace obsolete listSetups/name:revision.name/setupsByTrade assertions with actual Results route harness + actual projectTradeRow/active TradesList SSR. Assert same setup two frozen revisions render two distinct historical names, duplicate pair one read, exact UID/link forwarding, archived current state cannot change historical label, no full current setup list. Retain malformed frozen revision error propagation; missing frozen label must never use current name. Record existing missing-label/no-setup ambiguity separately instead of inventing a default name. Retarget mobile/non-write assertions from dead TradeTable/empty slices to active UI only within approved redesign contract.

### 17. `tests/trade-review-ux.test.ts:14`

is on the trade, never on the form that creates one

**Assertion:** The input did not match the regular expression /hasSetup=\{trade\.setup !== null\}/. Input:

**Production paths:** `components/app/trades/TradeOverview.tsx`, `app/app/trades/[tradeId]/page.tsx`, `components/app/TradeReview.tsx`, `components/app/TradeForm.tsx`

**Cause / wrong side:** Overview has Earlier notes and review href. query legacy=1 mounts lazy Legacy with uid from session and verified trade; Legacy reads existing review and passes trade.id/review/hasSetup=!!trade.setup/unavailable to unchanged TradeReview. Verified Trade.setup is object|null, so !! is exactly equivalent to !==null. test expectation; no current production correction proven necessary by this first failure

**Classification:** obsolete-source-composition-or-spelling-expectation; behavioral requirement retained

**Introduction:** Uncommitted approved rebuild; shared viewer/lazy Legacy changes already present in the pre-final-UI summary snapshot. Exact editor/commit cannot be determined from uncommitted captures. The current setup restoration is approved by the summary amendment.

**Resolution:** Precisely replace obsolete source-composition/spelling assertions with the actual adapter/viewer, owned route, projection or mounted presentation behavior. Replace both hasSetup/unavailable exact local-variable regexes with actual lazy Legacy route test; assert review receives same existing trade ID, stored review, boolean from verified object|null, and unavailable flag. Assert initial Overview does not read review; disclosure uses session UID. Retain no TradeReview/adherence in create form. Keep one review form and existing real saveTradeReviewAction/repository stale revision/ownership/missing-parent tests.

### 18. `tests/trade-review-ux.test.ts:41`

does not present a malformed stored review as a new unreviewed trade

**Assertion:** The input did not match the regular expression /if \(!\(error instanceof MalformedReviewError\)\) throw error;/. Input:

**Production paths:** `app/app/trades/[tradeId]/page.tsx`, `components/app/TradeReview.tsx`, `lib/firestore/reviews.ts`

**Cause / wrong side:** Legacy catches only instance of MalformedReviewError then sets unavailable=true; component unavailable branch precedes editing and empty-state. SSR yields alert and no Review this trade/form. Route has no sidebar CTA at all; old malformed-specific suppression regex is obsolete composition. test expectation; no current production correction proven necessary by this first failure

**Classification:** obsolete-source-composition-or-spelling-expectation; behavioral requirement retained

**Introduction:** Uncommitted approved rebuild; shared viewer/lazy Legacy changes already present in the pre-final-UI summary snapshot. Exact editor/commit cannot be determined from uncommitted captures. The current setup restoration is approved by the summary amendment.

**Resolution:** Precisely replace obsolete source-composition/spelling assertions with the actual adapter/viewer, owned route, projection or mounted presentation behavior. Replace all three old detail spellings with actual Legacy read harness: malformed error => review null, unavailable true; null review => unavailable false; valid review preserved. SSR actual TradeReview with unavailable true both setup booleans: alert exists, no create/review CTA/form/edit control; input draft does not make unavailable branch disappear. Assert permissions, generic/storage, ownership and corruption outside MalformedReviewError rethrow same error. Keep repository refusal to overwrite malformed record/stale revision.

### 19. `tests/trade-review-ux.test.ts:117`

is its own card at the top of the sidebar, above Setup

**Assertion:** The input did not match the regular expression /<TradeReviewCta reviewed=\{review !== null\} \/>/. Input:

**Production paths:** `components/app/trades/TradeOverview.tsx`, `app/app/trades/[tradeId]/page.tsx`

**Cause / wrong side:** Approved four-tab rebuild removed old lg:col-span-4/sidebar Setup card and TradeReviewCta from route. Explicit Earlier notes and review link in Overview reveals one unchanged TradeReview in Legacy, outside four-field Journal. test expectation; no current production correction proven necessary by this first failure

**Classification:** obsolete-source-composition-or-spelling-expectation; behavioral requirement retained

**Introduction:** Uncommitted approved rebuild; shared viewer/lazy Legacy changes already present in the pre-final-UI summary snapshot. Exact editor/commit cannot be determined from uncommitted captures. The current setup restoration is approved by the summary amendment.

**Resolution:** Precisely replace obsolete source-composition/spelling assertions with the actual adapter/viewer, owned route, projection or mounted presentation behavior. Replace old sidebar-order test with SSR accessible disclosure link matching actual overview.legacyHref, actual lazy disclosure branch, one TradeReview instance and no second form/new Journal field. Retain malformed state/error behavior separately. Do not re-add old sidebar CTA to satisfy obsolete layout; no exact-layout contract authorizes it. Remaining CTA tests inspect unmounted module; treat reusable component contracts separately from active route coverage and test the actual disclosure path for end-to-end access.

### 20. `tests/trade-review-ux.test.ts:180`

uses the same interaction primitive as the detail-page actions

**Assertion:** The input did not match the regular expression /<ButtonLink href=\{`\/app\/trades\/\$\{trade\.id\}\/edit`\}/. Input:

**Production paths:** `components/app/trades/TradeDetail.tsx`, `lib/trading/trades-presentation.ts`, `components/app/trades/TradesNavigation.tsx`, `components/ui/Button.tsx`

**Cause / wrong side:** Actual detail header Edit trade is Next Link at base.editHref with buttonClassName secondary/sm and onNavigate guard. Old ButtonLink page JSX moved to TradeDetail and href now includes tab/list return context. Review panel Button remains shared primitive; old standalone CTA component is unused. test expectation; no current production correction proven necessary by this first failure

**Classification:** obsolete-source-composition-or-spelling-expectation; behavioral requirement retained

**Introduction:** Uncommitted approved rebuild; shared viewer/lazy Legacy changes already present in the pre-final-UI summary snapshot. Exact editor/commit cannot be determined from uncommitted captures. The current setup restoration is approved by the summary amendment.

**Resolution:** Precisely replace obsolete source-composition/spelling assertions with the actual adapter/viewer, owned route, projection or mounted presentation behavior. Retain any reusable TradeReviewCta Button primitive assertion if testing component in isolation, but replace page ButtonLink spelling with SSR actual TradeDetail header edit link to server-built base.editHref. Exercise onNavigate guard/href context for tab plus canonical returnTo; verify actual shared button class helper styles. Do not force old bare /app/trades/id/edit URL and lose context.

### 21. `tests/trade-review-ux.test.ts:251`

derives none of the answers

**Assertion:** The input did not match the regular expression /hasSetup=\{trade\.setup !== null\}/. Input:

**Production paths:** `components/app/TradeReview.tsx`, `app/app/trades/[tradeId]/page.tsx`

**Cause / wrong side:** Unchanged TradeReview takes stored answers or empty draft, no walkFills/trade.netPnlMinor. Legacy passes hasSetup=!!verified trade.setup; exact old !==null spelling is only first failure. test expectation; no current production correction proven necessary by this first failure

**Classification:** obsolete-source-composition-or-spelling-expectation; behavioral requirement retained

**Introduction:** Uncommitted approved rebuild; shared viewer/lazy Legacy changes already present in the pre-final-UI summary snapshot. Exact editor/commit cannot be determined from uncommitted captures. The current setup restoration is approved by the summary amendment.

**Resolution:** Precisely replace obsolete source-composition/spelling assertions with the actual adapter/viewer, owned route, projection or mounted presentation behavior. Keep current no-financial-derivation assertions and strengthen with actual panel initialization: absent review empty defaults, saved review answers preserved. Replace hasSetup exact spelling with actual Legacy object/null cases; assert financial result changes do not alter review values or pre-answer choices. Preserve provenance/current-vs-frozen setup review context repository tests unchanged.

### 22. `tests/trade-validation.test.ts:777`

Account stale empty usage

**Assertion:** assert.rejects(deleteAccount,/owns trades/) instead gets Account owns import sessions

**Production paths:** `lib/firestore/accounts.ts`

**Cause / wrong side:** Fake query snapshots omit empty/size. !undefined evaluates true in correct import-session descendant guard, blocking before stale transaction retry/trade ownership assertion. test fixture

**Classification:** invalid fixture

**Introduction:** Import Phase3 session descendant guard appears in existing uncommitted staged implementation/checkpoint artifacts. Exact commit not determinable.

**Resolution:** Add truthful QuerySnapshot empty/size; retain original race/retry/account-retention/no-write assertions exactly. Add owned-session refusal and zero-matching session account deletion/foreign isolation tests; no production guard edit.

## Evidence integrity

All 1140 .agent/importer evidence artifacts frozen. Original full guard files run against exact sealed historical source trees; a separate live 285-path successor guard verifies 272 unchanged paths, six authorized production successors, five inventory mechanics and two behavior-test successors. No historical pins repointed.

The authentic pre-edit financial test SHA is `371484c9e4369544a45c460b2afc5a3f9e9d86d9ce27e467be23f2f50efce110`; the authentic pre-edit trade-list action test SHA is `3199625e0a88022fa30e158bb1403cf2a22ab1d73f90b3d55d1bb6c93bb95fc8`. A diagnostic capture made after initial Sol edits was rejected as predecessor authority; the original baseline and sealed source provide the legitimate predecessor.

## Additional findings

- `lib/trading/trades-presentation.ts`: Known setup link with missing frozen label was misrepresented as no setup. Keep known link/revision and explicit unavailable frozen label; no current-name fallback.
- `app/app/trades/page.tsx`: Sequential await of multiple eagerly started frozen-revision promises left later rejection unhandled. Promise.all over exact deduplicated reads; retain failure propagation.
- `components/app/trades/TradingViewChart.tsx`: Fresh equal config object destroyed iframe on unrelated refresh. Semantic stable config retains existing iframe and selected symbol; meaningful mutation test proves regression detection.
- `components/app/trades/TradesNavigation.tsx`: Origin restoration focused noninteractive table row. Sol fix and Astra/Claude retest in progress.

User explicitly superseded three-stock allowlist: every raw trade symbol, all markets, TradingView resolution and free symbol change. docs/trades-rebuild-contract.md section K and exact tests updated.

Archive increments optimistic-concurrency revision intentionally (a4544609c5e54d815730611c6dd777279bd74f48, 2026-09-12). Preserve stale-edit fencing and frozen snapshots; no Playbook revision production change.

## Final verification

Pending final integrated gates and explicit independent Astra GO AHEAD. No commits, pushes or deployments.
