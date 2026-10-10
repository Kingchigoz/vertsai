# Reader-first financial rollout

IMPORT_FINANCIAL_V2_WRITES_ENABLED is server-only and disabled when absent or any value other than the exact string 1. The writer also requires the deployed financial reader schema version2. No public query or client payload can select an evaluator. With writes disabled, new previews use evaluator1; stored evaluator2 previews remain readable and replayable, while approval and financial item mutation refuse safely.

Before any separately authorized enablement, deploy and verify every v2 reader, nullable form/draft path, consumer coverage presentation and the required indexes. Verify synthetic complete, unknown, group-only, cross-day, invalidated and archived evidence in an isolated environment. Verify legacy numeric outputs, current acknowledgment resets, owned context/claims fences and actual durable engine retries. This document authorizes no deployment, index creation, credentials, migration or production write.

Merge these collection-scope indexes into the existing definitions:

- importFinancialGroups: accountId ASC, state ASC.
- importFinancialGroups: accountId ASC, accountingDay ASC, state ASC.
- Existing trades accountId/netPnlMinor and setup.setupId/netPnlMinor variants used by the exact count/sum queries.

Preserve field overrides for large payloads. Group evidence/member/identity arrays and trade active/original source evidence are fetched by owned key and excluded from single-field indexing. Missing indexes or failed reads yield unavailable financial totals, never a known subtotal presented as complete. No cross-owner collection-group financial query is introduced.

Only an independently authorized operator may set the exact financial enablement flag after prerequisites are deployed and verified. Worker flags, deployment readiness, shared4global/1account leases,90-second fencing, authenticated POST endpoint, scheduling and retention prerequisites remain those in [Phase4 operations](import-phase-4-operations.md); this phase does not activate them.

If any v2 record exists, rollback retains v2 readers and all source/group audit data. Disable financial writers first. Never roll back to a numeric-only reader or replace null with zero. Stored plans and ownership remain immutable; after safe prerequisites and original account context are restored, use explicit existing Continue/Enable controls. Read-only polling and cached inspection cannot execute work or revive an invalidated group.

Bounded joins use256group IDs,32keys/batch,concurrency2 and2MB total response. Day rebuild retains500-trade pages, its existing batch/attempt fences and a10,000distinct-group tracking cap. Groups allow128members/32days/512observations and256KB record size; whole work remains4MB, item200KB, shard700KB. Evidence closure80KB/16,384edges/depth32 and active+original snapshot160KB sit beneath existing item/document budgets. Refusal preserves recoverable source; budgets are not widened.

Local verification and browser fixtures use actual modules with synthetic in-memory services, no Firebase/credentials/live routes. The implementation evidence records exact commands, hashes, source/consumer audit, Chrome desktop/mobile interactions, immutable accepted manifests and narrow authorized supersession chains. Independent acceptance is required before the next phase.
