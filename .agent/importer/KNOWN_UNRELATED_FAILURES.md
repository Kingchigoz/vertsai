# Known unrelated failures

Reported Account deletion harness omits QuerySnapshot.empty, so the existing ownership guard refuses before the concurrent-trade assertion. Reproduce locally and inspect before classifying. Do not modify Account implementation or tests.
Existing unrelated dirty/concurrent files are snapshotted in STATE.json and must be preserved.

Fresh full-suite reproduction: tests/trade-validation.test.ts “prevents an Account deletion based on stale empty usage” expects /owns trades/ but gets Account owns import sessions. Its fake transaction query snapshots provide docs but omit empty, and the existing importer reservation guard tests !sessions.empty. Account code and test remain byte-preserved by this workflow. Full log:/private/tmp/vertsai-agent-full.log.

Generated TypeScript environmental failure: four .next/dev/types/* 2.ts files are byte-identical generated duplicates. Unchanged tsc reports conflicting definitions. Cleanup outside narrow allowlist requires user authorization, requested but not yet received.

Initial wide-edit-root ETIMEDOUT is not yet classified unrelated or waived: Sol must reproduce pass without competing heavy suites.

Final corrected full-suite confirmation: `/private/tmp/vertsai-sol-corrected-full.log` completed 3,068/3,069 with the same sole Account leaf failure. Account code retains its initial SHA-256 `fccc70016dc821076a594e20045a4b5bd0dfb48c768f381e2585addfb46a3256`; test has no Git diff. The full suite's wide-edit child now passes; isolated accepted 196/196 passes, so the initial ETIMEDOUT is resolved.

Generated TypeScript obstruction resolved externally: four duplicate files were already absent when parent began its authorized safety verification, which halted before mutation. Actual unchanged working-tree `npx tsc --noEmit` passed; empty `/private/tmp/vertsai-agent-working-tree-types.log`. This workflow changed no generated file/configuration. Concurrent unrelated coach work grew the full inventory by 32 tests and remains preserved.

Slice12 concurrent Calendar source-assertion failure: `/private/tmp/vertsai-sol-slice12-gate-ui-calendar.log` completed269/270. Unchanged `tests/calendar-entries.test.ts:317` forbids `ring-accent`; concurrent `components/app/CalendarMonthGrid.tsx` adds an Insight `focusDays` highlight using `ring-accent/70`. Git diff and exact hashes are recorded in `SLICE_12_CONCURRENT_CALENDAR_FAILURE.json`. These paths are outside the importer allowlist and have not been modified by this workflow. Full-suite reproduction pending.

First Slice12 full-suite reproduction: `/private/tmp/vertsai-sol-slice12-full.log` completed3202/3205, with the unchanged Account harness, concurrent Calendar source assertion, and `tests/workspace-mountain.test.ts:95`. The last leaf reports `app/app/insights/page.tsx` lacks the expected mountain-bearing loading boundary after concurrent Insights changes. Actual route/loading/skeleton sources and hashes are recorded in `SLICE_12_CONCURRENT_INSIGHTS_FAILURE.json`; these paths were not changed by the importer workflow. Final full rerun follows the authorized form-state correction.

Final Slice12 full-suite rerun `/private/tmp/vertsai-sol-slice12-full-final.log`:3205/3206,514suites, no cancellation/skip/todo. The Calendar and Insights leaves now pass after concurrent external edits, recorded in both concurrent failure evidence files; importer work did not change their sources/tests. Only the known Account stale-empty harness remains failing. Earlier failures remain historical evidence, not current failed gates.


Corrected Phase4 final full-suite rerun `/private/tmp/vertsai-phase4-restored-full-final.log`:3267/3268,519suites, no cancellation/skip/todo. Sole unchanged failure is `tests/trade-validation.test.ts:768` (stale-empty Account deletion fake QuerySnapshot omits `.empty`); original Account guard and test remain unchanged. Importer/Calendar/Insights checks pass. Log SHA256 46760e76f63f282c600d2c289e3f05f69844220c15e71ec46ac0391da1bf1d70. The two additional tests versus the prior full3266 are one restored-context regression and concurrent untouched Insights test net+1; exact multiset/hash classification is in PHASE_4_VERIFICATION.json.


Final accepted Phase4 full suite `/private/tmp/vertsai-phase4-correction-clean-full-final.log`:3294/3295,525suites,0cancel/skip/todo, log SHA256 d50a76abaa6812a896bc954c10bb2478985594adc77e23c2717557e08729262d. Sole leaf remains unchanged stale-empty Account fixture at tests/trade-validation.test.ts:768; Account source/test unchanged. The+27tests from first-audit3268 are6packet regressions and21untouched concurrent Insights tests. All importer and Calendar gates pass. Independent final audit confirms classification; no unrelated fix was made.
