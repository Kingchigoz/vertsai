# Support KB v0.2.8 approval

King authorized recording Ava and Marco approval after Nora reviewed 062173b and 4bc02bf.

approvalStatus: approved
approvedBy: Ava, Marco
approvedAt: 2026-10-17

Snapshot: lib/support/kb-snapshot.ts
SHA-256: 60ed3af88e7d0aa993487d29f1a568f96bb3123fd41d22d9346de74b3439dcb0

Reviewed source release: support-kb-v0.2.8/kb, 24 files, no symlinks.
04-ai-coach.md: ee2012f182d6d9c31d6f16f92310a5ec5d45db3a238f79bc72373e481e3630b8
05-known-limitations.md: 2dc65ea9f1e2e115fb3703cc9f8e6f29cf923ba906b7d3c0f7c595fd429a15b8

The unapproved snapshot rebuilt byte-for-byte from this release before the approval stamp. The builder is invoked on the release's kb directory only; it reads index.md and walks that directory, without reading siblings or parent documents. Runtime consumes only the committed snapshot. A future rebuild starts pending and needs a fresh approval.

Review: guard precedes article matching; SYN-035, SYN-074, SYN-079 and SYN-132 hand off without cap/reset/trial/pricing figures. Trading-plan examples bypass the billing guard; conversation-length questions retain kb-004-limits through the intentional kb-filter.ts keywords. Targeted review: 12 tests passed.
