# Phase 5 first independent whole-phase audit — consolidated correction packet

Disposition: NOT ACCEPTED. Two reproduced account-lifecycle defects must close before Phase5 acceptance. This is the single consolidated packet from the first whole-phase review; definition/A1–A5 work was not an earlier acceptance review. No Phase6 definition is authorized by this disposition.

## Frozen candidate and review evidence

Audit request SHA2561056e1b35175ab037b28e72fc804367041b92df86551639abb8bfc30bfd70d40; candidate manifest SHA256699aa570e03d62268ed32ef0886a385bf369b7315671aca499fddc8a3a89326b; full candidate diff SHA256beb1df83985a6e2069ef37dc8987cb5a6454290ec6dd30f3b3b85e341ddbae71; verification SHA2564114cce5262f3d1fb1c8a2009d5749526ceeca179a77b8d7064626034d18c324. HEAD ffa03c9c743e2684e603d157f5d20ebdfe94a7ad, staging empty.

Independent binding check verified all32 submission pins,128candidate source hashes,127protected accepted hashes and73browser artifacts exactly. Root's broader byte-exact129-section diff, retired-hash,206effective-path and gate verification is retained. The two disclosed root administrative mechanical loader/pattern exceptions are recognized as such, not retroactively described as Astra architecture authorization or an unchanged whole validation test. Account production and its exact507-byte test case remain frozen.

Independent actual-module run of persistence/groups/readers/edits/security-resource files:41tests passed, zero failures/cancellations/skips/todos. Additional retained actual-module controls reproduce both findings below. Commands, exits, hashes and source bindings are in PHASE_5_AUDIT_EVIDENCE.json; executable reproduction is PHASE_5_AUDIT_CONTROLS.ts. The supplied unchanged full gate3420/3421 (sole classified Account fixture), final post-full types, focused/preserved/affected gates and lint evidence are valid evidence of the submitted candidate, but cannot override these uncovered behaviors. No redundant full-suite run was performed.

Reviewed implementation boundaries include unknown/known-zero schema and alias validation; source-observation and interpretation replay; generic exact desktop/reversal parsing; group component construction, descriptor/plan identity, atomic pending/complete/invalidation commits; claim/lease/writer fences; source archive closure; current receipt/financial acknowledgment binding; metadata/economic edit preservation; day generation/group attribution; account aggregates, Calendar8k, outcome-gated Insights and fm2 memory freshness; actual UI component/evidence bindings. The current desktop Coach and mobile unchecked-preview captures were independently inspected, with the recorded bounded Chrome correction pass and post-browser pure trades delta retained. No additional visual-polish loop is required. No other blocking finding was established in this review.

## P5-F1 — Historical group lookup ignores original-account existence

Severity: P2, required contract/owner-lifecycle correction.

Exact location: lib/firestore/import-financial-groups.ts, readHistoricalFinancialGroup (lines84–91 in submitted candidate); app/app/trades/[tradeId]/page.tsx financialGroup lookup and TradeFinancialEvidence groupUnavailable prop.

Root cause: the helper validates the historical group against the retained original account ID but never reads the owning user's original account document. It returns the group and every member ID even after that account is deleted. The route also does not distinguish a missing historical reference from an ordinary unavailable combined result.

Reproduction: use actual retained reversal fixture→approval→durable engine. Move one member to an owned same-currency destination through updateTrade with the current revision and acknowledgment, producing an invalidated original group and retained originalSourceEvidence. Remove users/owner/accounts/account in the isolated store, leaving destination and moved trade intact. readHistoricalFinancialGroup(owner,moved) returns a non-null record with2member IDs. The independent log records only a group-document read and no original-account read. The real detail page would render those member links under the historical group.

Violated invariant: Phase5 contract§5 economic edit/historical lookup (paragraph at line105): lookup checks the original owned account; a missing/deleted original account permits only the trade's retained source evidence and a historical-reference-unavailable label, not other member data. Historical evidence is not current ownership authority.

Required behavior: resolve the original account solely from validated retained interpretation, beneath the authenticated uid. Require its owned document to exist before returning any historical group. Preserve archived-but-existing owned accounts; do not invent an active-status requirement or grant financial authority from current account settings. Missing, foreign-only, malformed reference or failed original-account/group read returns unavailable/null without returning other members. Make original account and group observation consistent through one bounded read-only transaction (two document reads; no writes), so deletion during the read cannot publish a historical group. Keep all existing group/schema/member/signature checks. Do not scan accounts, fetch other member trades, widen ownership, or fail the entire trade detail when historical evidence is unavailable. The detail page must pass the unavailable state so the existing retained source evidence remains visible and the historical-reference-unavailable label is shown with no member links.

Exact implementation boundaries: readHistoricalFinancialGroup and its direct route projection only, in the two production files above. Existing components/app/TradeFinancialEvidence.tsx may change only if necessary for this historical-unavailable label; reuse its current groupUnavailable support preferentially. Tests in tests/import-phase-5-edits.test.ts, tests/import-phase-5-security-resources.test.ts and tests/import-phase-5-ui.test.ts only. No new public endpoint/schema is needed.

Required tests: actual group move/edit→historical lookup while original owned account exists; archived existing account; deleted original account; same ID only under foreign uid; account read failure; deletion interleaved before transaction completion; no read outside uid, no fanout/no writes and bounded two-document read set per transaction attempt. Assert null/no member IDs for unavailable results. Render route/component projection proving retained trade evidence plus historical-reference-unavailable text and no member links. Unchanged existing account retains group history, with no active contribution to destination totals.

Must not change: group identity/signature/state, financial amounts, original retained interpretation, account deletion implementation, source retention, accepted worker/claim/approval behavior, Account source/test, or historical inventory bytes.

Acceptance: original reproduction returns null, never returns member data when original ownership is absent, correct historical unavailable UI appears, positive existing/archived controls still work, bounded race/failure controls pass.

## P5-F2 — Aggregate final fence conflates deleted account with absent legacy token

Severity: P2, stale financial total/account-existence correctness.

Exact location: lib/firestore/trades.ts, accountPerformanceTotals, token helper and both final account reads (submitted lines1220–1250).

Root cause: token(data) treats undefined document data as the legitimate legacy absent-token null value. The initial read validates currency, but final reads compare only token(data), without document existence. An account that existed with no financial token and disappears during aggregation therefore passes null===null and publishes totals (or NO_TRADES).

Reproduction: isolated valid owned account with absent tradeFinancialMutationToken (supported legacy basis), known trade data; inject deletion of the account when the trade aggregate reads. The independent actual helper returns status available, trades1/net11450/outcomes winning1 while accountStillExists=false. The same control can use an old numeric trade; the failure concerns the account's supported absent-token basis, not v2 financial decoding. Reproduction uses synthetic state only, no Account deletion implementation changes.

Violated invariant: owner/account-bound completeness reads and Phase5§6/F5-08 stable financial context, bounded retry/fail-closed behavior. A nonexistent account is not an existing account whose token predates the feature; the shared readFinancialMutationToken helper already maintains this distinction.

Required behavior: every initial/final aggregate account snapshot must establish owned document existence and a valid financial token. Only an existing account may yield legacy null. Deletion/read failure/malformed token at either fence returns unavailable; it cannot produce NO_TRADES or an available total. Reuse the existing safe token reader or a narrowly equivalent snapshot decoder while retaining current currency validation and no extra query fanout. Real token changes retry at most once, persistent changes refuse. Keep at most four account fence reads/two aggregate attempts, and preserve exact known legacy empty/nonempty result shape when account remains present.

Exact implementation boundaries: accountPerformanceTotals and its local helper in lib/firestore/trades.ts only; existing tests/import-phase-5-readers.test.ts (and security-resource test only if needed). No Account source/test, caller API or financial aggregation schema change is authorized.

Required tests: existing legacy absent-token account succeeds for empty and nonempty scopes; delete it between first and final read for both scopes and assert unavailable; deletion with a non-null token also refuses; token null→valid retries once and succeeds only against current stable data; missing/malformed/read-failed final account refuses; existing two-change refusal remains. Actual repository module, bounded read assertions, no test-only production bypass.

Must not change: scalar known historical values, v2 null semantics, group count-once aggregates, outcome gates, legacy result shapes, deletion logic or claim/day mutation tokens. Do not repair the known Account fixture.

Acceptance: both absent-token deletion reproductions refuse instead of available/NO_TRADES, while stable legacy absence and all prior account/group aggregate tests remain correct.

## Complete correction and verification boundary

Sol should implement both fixes in one continuous correction pass; root owns actor/state transitions. Production authorization is limited to the paths/functions above, all already within the Phase5 base allowlist. Candidate manifest may be refreshed only for actual authorized corrected paths and regression tests, preserving the original submission as immutable PRE_CORRECTION evidence. Freeze base contract/allowlist/A1–A5, administrative exception records, accepted Phase1–4 manifests and original candidate/evidence. Do not broaden frozen historical test patches. New audit files are evidence, not production/test scope.

Add the meaningful regressions, run all new Phase5 focused tests and affected reader/edit/UI/security tests, preserved exact arrays, unchanged full npm test with only the classified Account leaf permitted, actual post-full tsc, zero-warning lint, whitespace and complete hash/scope chain. Bind source pre/post bytes and exact logs. Existing valid Chrome evidence can remain for unchanged rendered modules; verify the narrow historical-unavailable projection with an isolated component/route control, and if its visible markup changes capture one bounded desktop/mobile historical-unavailable state using the existing safe fixture, not a new whole UI detector/polish loop. No real network credentials, production writes, worker activation, Git writes or Phase6 definition.

After the complete correction gate/root verification, return once for final independent Phase5 acceptance. This packet does not accept the phase.
