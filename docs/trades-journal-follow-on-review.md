# Trades and Journal follow-on review

**Code verdict: PASS / GO AHEAD. Integrated browser verdict: AUTH_BLOCKED.**

The reviewed change is applied and uncommitted. Full suite: 3,621 passed across 565 suites; zero failures, cancellations, skips or todos. Focused: 380 passed. TypeScript, ESLint and the production webpack build passed. Astra independently verified the results and final source bytes. No commits, pushes or deployments occurred.

This report follows the unchanged [individual 22-failure audit](trades-test-failure-audit.md). That earlier document records Phase1 diagnoses and remains historical evidence; its pending acceptance and old hash fixtures are not rewritten. The follow-on changes the public Action note expectation to exact whole-journal preservation because King explicitly retired that capability. Other financial/auth/deletion assertions remain current and unchanged.

## Every original failure

| # | Original test file/line | Diagnosis | Resolution |
|---|---|---|---|
| 1 | `tests/import-checkpoint-boundary.test.ts:43` | Wrong historical Calendar snapshot selected | Original projected whole-file tests run in the sealed checkpoint; current guard added. |
| 2 | `tests/import-checkpoint-boundary.test.ts:50` | Private index-only projections were applied to ordinary worktree | All original prerequisite/projection assertions run unchanged in their authentic context. |
| 3 | `tests/import-checkpoint-boundary.test.ts:110` | Negative-control positive fixture copied ordinary Calendar bytes | Correct sealed positive context now reaches every original tampering control. |
| 4 | `tests/import-phase-3-ui-state.test.ts:15` | Approved Trades indexes lacked executable successor registration | Original raw tests retained; exact current archive/diff/inverse successor registered. |
| 5 | `tests/import-phase-4-hashes.test.ts:9` | Same index/history boundary conflict in Phase4 | Same legitimate successor; historical byte pins unchanged. |
| 6 | `tests/import-phase-5-edits.test.ts:29` | Old action harness rejected approved navigation/ownership dependencies | Actual current repository/action loader uses the exact reviewed dependency closure. |
| 7 | `tests/import-phase-5-hashes.test.ts:5` | Phase5 hash guard lacked current index/UI successor | Historical full file retained, with a separate precise live boundary guard. |
| 8 | `tests/import-phase-6-hashes.test.ts:7` | Phase6 detail-page hash lacked approved continuation | All predecessor steps archived and reversible; current detail bytes independently guarded. |
| 9 | `tests/playbook-presentation.test.ts:112` | Viewer moved into shared native dialog; old source regex obsolete | Exact owned signing/dialog behavior tests replace wrapper-shape assumption. |
| 10 | `tests/playbook-presentation.test.ts:118` | Close/backdrop/Escape behavior moved to shared viewer | Real handlers and cleanup tested precisely. |
| 11 | `tests/playbook-presentation.test.ts:124` | Focus-return implementation moved to shared viewer | Opener capture/return and actual viewer effect tested. |
| 12 | `tests/playbook-presentation.test.ts:129` | Display containment moved to shared viewer | Exact object-contain display-image requirement retained. |
| 13 | `tests/trade-playbook-ux.test.ts:189` | Owned frozen Playbook reads changed composition | Actual route ownership and bounded frozen revision behavior tested. |
| 14 | `tests/trade-playbook-ux.test.ts:197` | Old setup-card/copy assumptions superseded | Precise approved frozen/current/archive/missing states tested. |
| 15 | `tests/trade-playbook-ux.test.ts:205` | Blanket version ban contradicted approved version display | Frozen version and edited-since semantics asserted precisely. |
| 16 | `tests/trade-playbook-ux.test.ts:223` | Eager setup-list expectation contradicted bounded revision reads | Deduplicated reads, errors and responsive projection verified. |
| 17 | `tests/trade-review-ux.test.ts:14` | Equivalent setup predicate/lazy panel invalidated source regex | Actual derivation/malformed-state behavior tested. |
| 18 | `tests/trade-review-ux.test.ts:41` | Old malformed-catch source layout obsolete | Exact errors/disclosure/read behavior verified. |
| 19 | `tests/trade-review-ux.test.ts:117` | Old sidebar composition obsolete | Approved detail-panel hierarchy tested. |
| 20 | `tests/trade-review-ux.test.ts:180` | Bare edit href expectation omitted approved return context | Exact owned context-preserving href verified. |
| 21 | `tests/trade-review-ux.test.ts:251` | Review derivation source-string expectation obsolete | Actual structured-review derivation tested; new Journal retirement removes its old detail disclosure. |
| 22 | `tests/trade-validation.test.ts:777` | Fake QuerySnapshot omitted empty/size | Truthful fixture restores race/retry/no-write assertions; production ownership guard retained. |

## Applied Journal change

Coach uses preTrade, duringTrade, postTrade and keyTakeaway from the independent Journal, with shared labels, trader provenance, skipped blank fields and the exact missing-entry gap. The owned caller deduplicates and dispatches reads in parallel; builders do no reads. Journal errors propagate. The TradeForm Notes field, save-note action, legacy detail disclosure and its CTA/DTO are retired. Old drafts cannot reintroduce retired prose. Existing stored notes/reflection/planning/tags/custom journal values survive both ordinary and financial edits unchanged. No migration runs. Existing conversation snapshots remain unchanged.

Production/contract paths changed in this follow-on:

- [lib/coach-facts.ts](../lib/coach-facts.ts)
- [lib/firestore/coach-context.ts](../lib/firestore/coach-context.ts)
- [lib/trading/trade-entry.ts](../lib/trading/trade-entry.ts)
- [lib/trade-draft.ts](../lib/trade-draft.ts)
- [app/app/trades/actions.ts](../app/app/trades/actions.ts)
- [components/app/TradeForm.tsx](../components/app/TradeForm.tsx)
- [app/app/trades/[tradeId]/page.tsx](../app/app/trades/[tradeId]/page.tsx)
- [components/app/trades/TradeOverview.tsx](../components/app/trades/TradeOverview.tsx)
- [lib/trading/trades-presentation.ts](../lib/trading/trades-presentation.ts)
- [app/dev/coach-qa/seed-action.ts](../app/dev/coach-qa/seed-action.ts)
- [app/dev/insights-qa/seed-action.ts](../app/dev/insights-qa/seed-action.ts)
- [docs/trades-rebuild-contract.md](../docs/trades-rebuild-contract.md)

Tests changed precisely for full/partial/missing/out-of-scope journals, exact field labels/caps, deferred out-of-order batch loading, ownership/error propagation, unchanged aggregate memory, forged retired fields, draft stripping, endpoint/UI absence, and whole-object preservation for ordinary and financial edits. UUID/idempotency, financial, ownership, revision and deletion coverage remains intact. The only deprecated optional notes type is ignored compatibility for immutable recorded fixtures; no runtime path consumes it.

All 13 original predecessor test files still run unchanged: 349 original passing test leaves in the complete 2,075-file sealed context. The prior raw/projected histories retain another 15 original passing test leaves. These nested counts are separate from the outer 3,621 suite count. The current protected scope retains the original 285 inventory, 1,140 importer artifacts, prior checkpoint evidence and exact 26 continuations; historical source closure does not impose a new freeze on unrelated files.

## Other reviewed fixes

TradingView accepts every trade’s own raw symbol and allows symbol search; memoized widget configuration preserves user selection across unrelated refreshes. Back to Trades restores focus to the visible originating link. Missing frozen setup labels remain explicit, and deduplicated revision-read failures are handled. Claude’s safe delete-focus and not-found fixes were reviewed. F02 archive revision changes are intentional optimistic-concurrency fences, not a production defect.

## Verification and remaining work

All 47 vertsai-dev indexes are READY and match local definitions; all 22 field overrides match. Every Firebase command specified --project vertsai-dev. No index deployment was needed.

Two identical stale generated declaration duplicates reappeared and were backed up/removed; source and compiler checks were unchanged. The first build attempt could not resolve Google Fonts inside the sandbox; the same frozen build passed with network access. Next changed only its generated type-import declaration in the isolated production copy; all 2,161 other build files match the live source.

Chrome remains signed out at localhost:3000. The separate-port QA server was stopped after it was implicated in clearing the shared session cookie (session deletion is attributed from the observed request and SessionSync source; the HTTP method was not captured); no second-port retest will run in that profile. Browser acceptance is not claimed.

- Authenticated Chrome: new Add/Edit trade, detail page and fresh Coach reply from Journal.
- Latest 768/1280/1920 light/dark checks and remaining mobile return-context checks.
- F04 pagination under auth-safe production conditions; not dismissed as an environment artifact.
- F02 never-edited archive/stale-form/repeated-archive browser checks; revision bump is intentional contract, code tests pass.
- Cleanup of Claude-owned QA trade manual-8528a48b-f30a-4510-8c0a-3f715e9c59d3 and setup fcNLtviiKDgCSiEiJYqZ after sign-in.
- TradingView new-symbol bars after search and real load-failure Retry/theme rebuild; search/selection and refresh preservation passed.
- Real OS reduced-motion preference and deleted/missing setup state were source/unit verified only.

[Bound code-verification receipt](../.agent/coach-journal-successor/verification/CODE_VERIFICATION_2026_10_09.json) contains the immutable audit, gate logs, source manifest, comparison proof and index report.

## Changed tests and rationale

| Path | Precise reason |
|---|---|
| [tests/coach-facts.test.ts](../tests/coach-facts.test.ts) | Replace obsolete embedded-note/gap expectations; exact full/partial/empty/missing Journal labels, values, caps and trader provenance. |
| [tests/coach-account-scope.test.ts](../tests/coach-account-scope.test.ts) | Owned lookup only after subject/account verification; deduplication, deferred parallel dispatch, out-of-order completion, foreign/missing exclusion and exact error propagation. |
| [tests/coach-evidence-contract.test.ts](../tests/coach-evidence-contract.test.ts) | Independent Journal replaces legacy prose source without changing financial/privacy/token evidence contracts. |
| [tests/coach-memory.test.ts](../tests/coach-memory.test.ts) | Show aggregate financial/review facts unchanged and legacy prose ignored; no new cache or Journal fanout. |
| [tests/trade-entry.test.ts](../tests/trade-entry.test.ts) | Retired fields ignored at parse/build/prefill boundaries; existing data unchanged, verified economics retained. |
| [tests/trade-create-action.test.ts](../tests/trade-create-action.test.ts) | Remove unused retired note stub; prove raw parsed input omits forged prose before builder, keeping UUID/idempotency/revalidation checks. |
| [tests/trade-draft.test.ts](../tests/trade-draft.test.ts) | Strip retired draft prose while preserving every supported simple/fill/financial field. |
| [tests/trade-list-actions.test.ts](../tests/trade-list-actions.test.ts) | Retired endpoint absent; actual ordinary/financial edits retain complete legacy journal, and real creation ignores forged prose. Entire original deletion/security section unchanged. |
| [tests/import-phase-5-edits.test.ts](../tests/import-phase-5-edits.test.ts) | Only obsolete public Action note write expectation becomes exact saved-journal equality. All other assertions, including internal metadata-note case, unchanged. |
| [tests/trade-playbook-ux.test.ts](../tests/trade-playbook-ux.test.ts) | Retire only obsolete Earlier-notes CTA; keep setup/revision/ownership behavior. |
| [tests/trade-review-ux.test.ts](../tests/trade-review-ux.test.ts) | Retire legacy detail disclosure and its reads; preserve structured-review repository/derivation contracts. |
| [tests/trades-ux.test.ts](../tests/trades-ux.test.ts) | Remove retired setNotes requirement and assert control absence; all other form controls/security checks retained. |
| [tests/trades-checkpoint-successor.test.ts](../tests/trades-checkpoint-successor.test.ts) | Original current-as-of-Phase1 guard runs unchanged in authentic history; all existing negative checks remain live. |
| [tests/helpers/trades-ux-behavior.ts](../tests/helpers/trades-ux-behavior.ts) | Test fixture follows retired legacyHref/read scope; actual route logic remains tested. |
| [tests/coach-journal-successor.test.ts](../tests/coach-journal-successor.test.ts) | New separate actual-current boundary, exact archives/inverse, fixed original per-file coverage, tampering and no-unrelated-freeze controls. |
| [tests/helpers/coach-journal-history.ts](../tests/helpers/coach-journal-history.ts) | Complete authentic historical reconstruction and fixed whole-file reporter runner. |
| [tests/helpers/coach-journal-successor.ts](../tests/helpers/coach-journal-successor.ts) | Exact new authorized continuation chain and unchanged protected inventory. |

## Earlier production fixes retained in this verification

- [lib/trading/tradingview-symbols.ts](../lib/trading/tradingview-symbols.ts): Remove symbol catalog; let TradingView resolve every raw trade symbol and allow search.
- [components/app/trades/TradingViewChart.tsx](../components/app/trades/TradingViewChart.tsx): Preserve iframe and selected symbol through unrelated refresh.
- [components/app/trades/TradeChartPanel.tsx](../components/app/trades/TradeChartPanel.tsx): Show the widget and accurate actual-load failure/Retry state.
- [components/app/trades/TradesNavigation.tsx](../components/app/trades/TradesNavigation.tsx): Restore visible originating symbol link focus and keyboard return context.
- [lib/trading/trades-presentation.ts](../lib/trading/trades-presentation.ts): Keep missing frozen setup label explicit; Journal follow-on removes obsolete legacyHref.
- [app/app/trades/page.tsx](../app/app/trades/page.tsx): Handle every deduplicated revision-read rejection.
- [components/app/TradeScreenshots.tsx](../components/app/TradeScreenshots.tsx): Safe confirmation focus/return/gallery fallback and reduced-motion behavior.
- [components/app/DeleteTradeForm.tsx](../components/app/DeleteTradeForm.tsx): Safe confirmation focus and cancel return.
- [app/app/trades/[tradeId]/not-found.tsx](../app/app/trades/[tradeId]/not-found.tsx): Neutral in-shell not-found recovery.
- [docs/trades-summary-ui-requirements.md](../docs/trades-summary-ui-requirements.md): Distinguish superseded proposal text from the approved implemented summary.
