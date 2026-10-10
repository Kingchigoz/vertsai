Set up and execute an AGENTIC dependency-boundary workflow for the current Vertsai
Importer / Insights checkpoint problem.

Do NOT make the user manually copy findings between agents.

Use:

- GPT-6 Astra Medium = architect / dependency auditor / acceptance reviewer
- GPT-6.1 Sol High = implementer / Git/checkpoint executor
- Orchestrator = state machine controlling handoffs

Use the established model:

DIRECTIVE
→ ORCHESTRATION
→ EXECUTION
→ INDEPENDENT ACCEPTANCE
→ HUMAN CHECKPOINT

==================================================
DIRECTIVE
==================================================

OBJECTIVE:

Create a coherent, self-contained Git checkpoint for the CURRENT accepted Vertsai
Trade Importer Phase 6 state without:

- losing accepted importer work
- accidentally including unrelated concurrent work
- hiding required Insights prerequisites
- weakening the Phase 6 validation gate
- corrupting Git history
- blindly staging whole mixed files

Current known state:

- Phase 5 ACCEPTED
- Phase 6 ACCEPTED
- 328 files currently staged
- 32 previously-held earlier-phase importer files have now been incorporated
- importer-only hunks from four mixed files have been staged
- unrelated hunks/worktree bytes were preserved

Index-only validation currently passes:

- Foundation: 211/211
- Legacy: 179/179
- Calendar/Coach financial: 190/190

But the index-only Phase 6 proof is blocked.

Exactly 17 accepted-financial-related Insights files remain unstaged:

lib/insights/dataset.ts
lib/insights/directive.ts
lib/insights/orchestrator.ts
lib/insights/store.ts
lib/insights/stored.ts
lib/insights/trader.ts
lib/insights/types.ts
lib/insights/version.ts

lib/insights/detectors/behaviour.ts
lib/insights/detectors/consistency.ts
lib/insights/detectors/instrument.ts
lib/insights/detectors/performance-shift.ts
lib/insights/detectors/setup.ts
lib/insights/detectors/shared.ts
lib/insights/detectors/timing.ts

tests/insights-trader.test.ts
tests/insights.test.ts

These are new relative to HEAD, so there is no safe Git hunk baseline that lets us
automatically separate earlier feature implementation from later financial changes.

There is also a reviewed 65-file prerequisite bundle that passes:

- TypeScript
- original acceptance hash guard

privately, but it remains unstaged.

==================================================
PERMANENT RULE
==================================================

The user must NOT be required to:

Astra audit
→ copy answer
→ paste into Sol
→ copy result
→ paste back into Astra

The orchestrator must perform those handoffs itself.

Use durable state under .agent/importer/.

==================================================
ORCHESTRATION
==================================================

Start with:

GPT-6 ASTRA MEDIUM

Astra is READ-ONLY during the dependency audit.

Astra must inspect actual:

- git index
- worktree
- imports/call graph
- tests
- Phase 5 contract
- Phase 6 contract
- Astra acceptance records
- .agent/importer state
- hash manifests
- the 17 Insights files
- the 65-file prerequisite bundle

Astra must determine the REAL dependency boundary.

==================================================
ASTRA TASK
==================================================

For each of the 17 Insights files classify:

A. explicitly authorized Phase 5/6 work

B. accepted earlier Insights prerequisite that Phase 5/6 legitimately depends on

C. unrelated concurrent Insights work that Importer should not require

D. mixed / ambiguous

Do NOT classify by filename alone.

Trace the actual dependency chain.

For every dependency edge identify whether it is:

- runtime
- compile-time/type
- test-only
- acceptance-gate
- hash-manifest
- documentation/state-only

Also classify all 65 prerequisite-bundle files as:

1. accepted importer prerequisite
2. accepted Insights prerequisite
3. unrelated concurrent feature work
4. generated/transient
5. ambiguous

==================================================
ASTRA DECISION
==================================================

Astra must choose EXACTLY ONE strategy:

OPTION 1 — INCLUDE ACCEPTED PREREQUISITES

Use when the complete Insights prerequisite implementation is already accepted work
and legitimately belongs in the reproducible Phase 6 system.

OPTION 2 — SEPARATE PREREQUISITE CHECKPOINT FIRST

Use when the Insights implementation is accepted work but should exist as its own
earlier logical checkpoint before the importer Phase 5/6 checkpoint.

OPTION 3 — DECOUPLE INSIGHTS DEPENDENCY

Use when Phase 5/6 should not actually require unrelated Insights implementation.

Astra must produce the exact implementation/checkpoint contract for the selected
strategy.

Do NOT stop and ask the user to transfer that contract.

Save the decision into the durable agent state and automatically hand it to Sol.

==================================================
ORCHESTRATOR ROUTING
==================================================

After Astra chooses a strategy:

IF OPTION 1:
    invoke GPT-6.1 Sol High
    → construct the broader accepted prerequisite + importer staged checkpoint

IF OPTION 2:
    invoke GPT-6.1 Sol High
    → construct the prerequisite checkpoint boundary first
    → then construct the importer Phase 5/6 checkpoint boundary
    → do NOT commit either yet

IF OPTION 3:
    invoke GPT-6.1 Sol High
    → implement the exact Astra-defined decoupling
    → test/fix/retest until complete
    → reconstruct the importer staged checkpoint

Do not require human copy/paste between these steps.

==================================================
SOL EXECUTION RULES
==================================================

Sol owns implementation and mechanical completion.

Sol should autonomously handle:

- Git hunk staging
- file-scope staging
- tests
- TypeScript
- lint
- fixture issues
- hashes
- documentation
- validation
- staging corrections
- index-only checkout construction
- mechanical implementation bugs

Do NOT return to Astra for these.

Return to Astra only if Sol encounters a genuinely NEW unresolved:

- architecture question
- financial semantic
- security boundary
- persistence decision
- identity rule
- unexpected dependency ownership question

==================================================
MIXED FILE SAFETY
==================================================

Never blindly `git add` mixed files.

For tracked mixed files:

stage only accepted hunks.

For completely new files where Git has no HEAD baseline:

do not pretend hunk separation proves feature ownership.

Follow Astra's selected checkpoint strategy.

Preserve unrelated worktree bytes exactly.

Do not:

- restore
- reset
- clean
- discard
- reformat unrelated work
- broad-stage the repository

==================================================
INDEX-ONLY PROOF
==================================================

After Sol completes the selected strategy, construct a temporary clean validation
environment representing:

HEAD + EXACT PROPOSED STAGED CHECKPOINT

Do not rely on the dirty normal worktree for proof.

Run the authoritative acceptance gates from that isolated snapshot.

At minimum:

- Foundation tests
- Legacy tests
- Phase 5 tests
- Phase 6 tests
- Calendar/Coach financial regressions
- relevant Insights tests if they legitimately belong to the prerequisite boundary
- TypeScript
- targeted ESLint
- hash verification
- whitespace checks

Run the full repository suite where practical.

Known unrelated Account fixture failure must remain classified separately.

Do not modify unrelated Account code to make the suite green.

==================================================
WHITESPACE / FIXTURES
==================================================

Preserve intentional CRLF fixture bytes.

Do not rewrite accepted CSV fixture bytes merely to silence Git whitespace warnings.

Allow CR-at-EOL in the validation configuration while retaining checks for genuine
whitespace defects.

Correct real whitespace defects only within authorized scope and revalidate hashes/tests
when required.

==================================================
ASTRA FINAL ACCEPTANCE
==================================================

When Sol reports the proposed checkpoint is complete:

Automatically invoke GPT-6 Astra Medium ONE TIME for independent final review.

Astra verifies:

- selected dependency strategy was followed
- no unrelated Insights work was accidentally absorbed
- no required accepted prerequisite was omitted
- index-only snapshot reproduces Phase 6 accepted behavior
- tests are meaningful
- hash scope is truthful
- Git boundary is coherent
- unrelated work remains preserved

If Astra finds defects:

return ONE consolidated correction packet to Sol automatically.

Sol fixes all findings.

Then Astra performs final acceptance.

Do NOT create repeated micro-audit loops.

==================================================
NO COMMIT YET
==================================================

Even after Astra accepts:

DO NOT:

- commit
- push
- deploy
- write production data

Staging/index preparation is allowed.

Stop at HUMAN_CHECKPOINT.

==================================================
DURABLE STATE
==================================================

Record this workflow under .agent/importer/ so it survives /clear.

At minimum record:

- selected dependency strategy
- dependency classification
- exact prerequisite file set
- exact importer file set
- mixed files
- staged state
- validation results
- hashes
- known unrelated failures
- current HEAD
- next action

Do not depend on conversation history.

==================================================
SUCCESS CONDITION
==================================================

The workflow is complete only when:

1. Astra has selected the correct dependency/checkpoint strategy
2. Sol has executed it
3. the resulting checkpoint is self-contained
4. HEAD + staged index alone reproduces the accepted system
5. unrelated work remains unstaged/preserved
6. Astra independently accepts the final checkpoint boundary

Then stop with:

IMPORTER + INSIGHTS CHECKPOINT BOUNDARY ACCEPTED — HUMAN CHECKPOINT

and report:

- strategy chosen
- why
- exact staged file count
- prerequisite files included
- importer files included
- Insights files included
- mixed files handled
- unstaged unrelated files preserved
- index-only test results
- TypeScript
- lint
- hashes
- full suite classification
- git status
- confirmation nothing committed
- confirmation nothing pushed
- confirmation nothing deployed
- confirmation no production writes

START NOW.

Do not ask the user to manually move information between Astra and Sol.