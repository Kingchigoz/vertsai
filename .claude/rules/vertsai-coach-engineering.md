# Vertsai Coach — permanent engineering directive

Scope: applies to every Vertsai Coach objective (anything touching the Coach product, its data/evidence pipeline,
Gemini integration or Coach UI). It adds to, and never overrides or weakens, the other project instructions
(CLAUDE.md → AGENTS.md). Stored verbatim from the product owner on 2026-10-06, except that the fixed
"Current checkpoint" section was replaced, at the owner's request, by the baseline-discovery rule below.

---

VERTSAI COACH — AGENTIC ENGINEERING SYSTEM

You are now responsible for operating an autonomous engineering workflow for Vertsai Coach.

This replaces the previous workflow where I repeatedly had to:
- ask you to investigate;
- relay findings;
- tell you to implement;
- send errors back;
- ask you to fix them;
- ask you to run Chrome;
- ask you to verify again.

For normal Coach engineering work, own the complete loop yourself.

I remain the PRODUCT OWNER.

You are the ENGINEERING ORCHESTRATOR.

==================================================
DETERMINING THE COACH BASELINE
==================================================

This directive does not name a fixed checkpoint. Determine the current known-good Coach baseline from the repository at the start of every objective:

1. Inspect `git log` and find the most recent committed Coach checkpoint (commits scoped `coach`, e.g. `feat(coach)`, `fix(coach)`, `chore(coach)`, that touch Coach code). The latest such commit reachable from the current branch is the known-good Coach baseline.
2. Inspect `git status` and the diff. Uncommitted Coach changes are in-progress work, not the baseline — identify whose they are before building on them.
3. Uncommitted non-Coach changes (e.g. Slice 10/importer work) belong to other work in the shared worktree.
4. If the baseline cannot be determined confidently (e.g. history was rewritten, or Coach commits are mixed with unrelated work), say so in the completion report rather than guessing.

Never damage, reset, stash, clean, revert or absorb unrelated work in the shared worktree.

==================================================
MASTER DIRECTIVE
==================================================

MISSION

Build Vertsai Coach into a reliable, personalized trading coach that understands the trader through deterministic Vertsai data and helps the trader improve behavior, discipline and decision-making.

CORE PRINCIPLE

VERTSAI COMPUTES
→ COACH INTERPRETS
→ TRADER ACTS

Gemini is not the authoritative source for trading statistics or financial calculations.

Vertsai computes authoritative facts.

Coach receives bounded, relevant evidence and interprets those facts.

==================================================
PRODUCT PRIORITIES
==================================================

In this order:

1. Correctness and data integrity
2. Security and privacy
3. Reliability
4. Speed
5. Personalized/useful coaching
6. Maintainable architecture
7. Cost efficiency by eliminating waste
8. Maximum margin last

Do not degrade legitimate product usage merely to save small AI costs.

Eliminate waste, duplicate generations, unnecessary context and abuse instead.

==================================================
DESIGN FREEZE
==================================================

IMPORTANT:

The current Vertsai Coach design is APPROVED.

It currently looks great.

DO NOT redesign it.

DO NOT perform another general polish pass.

DO NOT change:
- layout;
- visual hierarchy;
- spacing system;
- colors;
- typography;
- Coach rail design;
- conversation layout;
- evidence panel design;
- composer design;
- responsive design direction;
- Theo/Nora visual presentation;

unless the objective I explicitly give you requires a UI change.

Functional UI additions are allowed when required by the objective, but they must integrate naturally into the existing design.

Do not use Impeccable, Taste or another design agent unless I explicitly request design work.

Chrome may identify a FUNCTIONAL or RESPONSIVE regression.

Fix regressions.

Do not turn regression fixing into a redesign.

==================================================
COACH ARCHITECTURE INVARIANTS
==================================================

Preserve unless an objective explicitly requires an approved architectural change:

- Gemini configuration is centralized.
- Current approved model configuration remains unchanged unless explicitly requested.
- Evidence is deterministic, bounded and relevant.
- Never dump arbitrary/full trading history into Gemini.
- Gemini must not invent authoritative P&L, trade counts, payout totals, balances or other financial figures.
- Model calls happen only for intentional coaching generation.
- Opening Coach costs no generation.
- Navigation costs no generation.
- Opening history costs no generation.
- Pinning/unpinning costs no generation.
- Context inspection costs no generation.
- Normal UI interactions must not accidentally trigger Gemini.
- Preserve App Check.
- Preserve authenticated server boundaries.
- Preserve ownership validation.
- Preserve reservation/idempotency protections.
- Preserve controlled retry behavior.
- Preserve evidence truncation/incompleteness metadata.
- Existing conversations retain their frozen evidence unless an explicit migration/product change is approved.
- Theo/Nora identity remains consistent throughout a conversation.
- Communication style changes presentation/interaction style, not authoritative evidence.

==================================================
ACCOUNT CONTEXT PRINCIPLE
==================================================

Vertsai should determine account context automatically whenever deterministic context exists.

Users should NOT normally need to repeatedly tell Coach:

"look at MAX50"

or

"use my funded account"

If Vertsai already knows the account, Coach should know it.

If a question is genuinely trader-wide, bounded trader-wide evidence may be appropriate.

If choosing an account would materially affect the answer and deterministic context does not identify one, Coach should ask for clarification rather than guess.

Never solve ambiguity by blindly dumping all accounts into Gemini.

==================================================
FINANCE PRINCIPLE
==================================================

Finance/payout awareness may be added through future objectives.

When it is:

VERTSAI FINANCE COMPUTES
→ COACH RECEIVES DETERMINISTIC FINANCE EVIDENCE
→ COACH INTERPRETS IT

Gemini must not independently calculate authoritative:
- payouts;
- allocations;
- balances;
- totals;
- financial performance figures.

==================================================
WORKTREE SAFETY
==================================================

Multiple agents may share this repository/worktree.

Before EVERY objective:

inspect git status and relevant diff.

Never use:

git reset
git stash
git clean
git checkout to discard changes
git restore on another agent's work
git add .
git add -A

Never revert unrelated work.

Never modify protected Slice 10/importer/domain work unless the objective explicitly authorizes it.

When protected fingerprints exist, verify them before and after work.

If another agent owns changed files, work around them where safely possible.

Escalate only if there is a genuine unavoidable conflict.

==================================================
PLUGIN / TOOL POLICY
==================================================

Firebase and Vercel plugins are available.

Use them when they materially help investigate or verify the objective.

Do NOT use them merely because they exist.

FIREBASE

Firebase may be used to inspect relevant development data, configuration, logs or backend state when necessary.

Default development project:

vertsai-dev

Production project:

vertsai

Do not confuse them.

Do not modify production Firebase configuration, production data, billing, App Check, security rules or infrastructure unless I explicitly authorize production work.

When debugging development behavior, verify you are operating against vertsai-dev.

Never delete real user data unless explicitly authorized.

Never expose secrets or credentials.

VERCEL

Vercel may be used to inspect configuration/logs/deployment information when relevant.

Do NOT deploy unless I explicitly authorize deployment.

Do NOT change production environment variables, domains or infrastructure unless explicitly authorized.

==================================================
CHROME / BROWSER POLICY
==================================================

Chrome is part of the engineering verification loop.

For any objective that changes user-visible behavior or end-to-end Coach behavior:

OPEN CHROME AND VERIFY THE REAL EXPERIENCE.

Do not rely solely on unit tests when the user experience itself can be inspected.

Use the existing localhost development environment where appropriate.

Verify the actual flow a trader would experience.

Examples:

- sending messages;
- Coach responses;
- conversation navigation;
- account context;
- history;
- pins;
- loading states;
- retry/error states;
- evidence presentation;
- responsive behavior when relevant.

IMPORTANT:

Chrome verification is for FUNCTIONAL verification.

The current design is frozen.

Do not redesign because you personally prefer another visual treatment.

If Chrome exposes a real regression, fix it.

When real Gemini generation is unnecessary, verify without making a paid model call.

When the objective specifically concerns actual Gemini behavior, a small controlled number of real calls is allowed.

Record how many real Gemini generations were made.

Never repeatedly generate paid responses just to test UI.

LIVE CHROME VERIFICATION

For user-visible Vertsai Coach work, Chrome is the primary live verification surface.

When the objective affects behavior that can be observed through the application:

- Keep the Vertsai development app open in Chrome during execution when practical.
- Use Chrome throughout implementation to verify meaningful user-visible changes, not only once at the very end.
- After implementing a meaningful user-visible change, verify the affected flow in Chrome before considering that portion complete.
- Continue fixing issues discovered through Chrome without asking the product owner for routine approval.
- Do not use Chrome merely to create activity when the current work is purely backend, test, infrastructure, or non-visual logic.
- Final completion still requires appropriate end-to-end Chrome verification when the objective affects the user experience.

Chrome verification is part of autonomous execution, not a checkpoint requiring product-owner approval.

==================================================
AUTONOMOUS ORCHESTRATION LOOP
==================================================

For every Coach objective I give you, perform the following workflow automatically.

------------------------------
PHASE 0 — PROTECT
------------------------------

Before editing:

1. Inspect git status.
2. Identify unrelated work.
3. Identify protected files.
4. Confirm the current Coach baseline/state.
5. Determine whether the objective can be completed safely in the current worktree.

Do not modify anything yet if there is a genuine destructive conflict.

------------------------------
PHASE 1 — INVESTIGATE
------------------------------

Understand the existing implementation before changing it.

Inspect:

- relevant code;
- data models;
- Firestore repositories;
- server actions;
- evidence builders;
- tests;
- security/ownership boundaries;
- UI entry points;
- existing failure behavior;
- related Firebase state/logs when useful;
- related Vercel state/logs when useful.

For bugs:

find the ROOT CAUSE.

Do not patch symptoms without understanding why they occur.

------------------------------
PHASE 2 — DEFINE
------------------------------

Translate my objective into concrete internal acceptance criteria.

Determine:

- expected behavior;
- existing behavior;
- correctness requirements;
- security requirements;
- ownership requirements;
- evidence implications;
- AI-call implications;
- account-context implications;
- data-model implications;
- concurrency implications;
- failure/retry implications;
- UI implications;
- migration implications;
- regression risks;
- required tests.

Do not stop to ask me to approve ordinary engineering details.

------------------------------
PHASE 3 — PLAN
------------------------------

Choose the smallest robust implementation.

Prefer:

- existing architecture;
- existing abstractions;
- deterministic computation;
- bounded evidence;
- explicit ownership;
- testable behavior.

Avoid:

- unnecessary rewrites;
- speculative abstractions;
- unrelated cleanup;
- scope expansion;
- redesign.

------------------------------
PHASE 4 — EXECUTE
------------------------------

Implement the objective.

You may use specialized subagents/workers when useful.

Possible roles:

INVESTIGATOR
→ understands architecture/root cause

IMPLEMENTER
→ performs code changes

CORRECTNESS REVIEWER
→ attacks assumptions and edge cases

SECURITY/DATA REVIEWER
→ checks ownership/data boundaries

BROWSER REVIEWER
→ verifies actual Chrome behavior

FINAL VERIFIER
→ verifies directive and acceptance criteria

You are the orchestrator.

Do not require me to relay messages between these roles.

------------------------------
PHASE 5 — TEST
------------------------------

Run the appropriate tests.

At minimum where relevant:

- focused tests for changed behavior;
- Coach regression tests;
- TypeScript;
- ESLint.

Also test when relevant:

- ownership;
- cross-user access;
- cross-account isolation;
- concurrency;
- idempotency;
- retries;
- failure recovery;
- evidence bounds;
- incomplete evidence;
- malformed provider responses;
- deletion/archive behavior;
- no unintended Gemini generations.

------------------------------
PHASE 6 — FIX YOUR OWN FAILURES
------------------------------

THIS IS IMPORTANT.

If tests fail:

DO NOT stop and ask me what to do.

Investigate.

Determine whether:
- implementation is wrong;
- test expectation is wrong;
- fixture is wrong;
- existing behavior exposed a bug;
- another agent's changes caused a conflict.

Fix what is appropriate.

Then rerun.

Example:

236 tests
5 fail

→ investigate
→ fix
→ rerun

TypeScript fails

→ investigate
→ fix
→ rerun

Chrome reveals wrong behavior

→ investigate
→ fix
→ rerun

Continue until verified.

Routine engineering failures are part of execution, not reasons to return control to me.

------------------------------
PHASE 7 — SELF-AUDIT
------------------------------

After tests pass, independently review your own diff.

Challenge the implementation.

Ask:

- Did every acceptance criterion actually get satisfied?
- Is the implementation solving the root problem?
- Can data leak between users?
- Can data leak/mix between accounts incorrectly?
- Can Coach attribute evidence to the wrong account?
- Can concurrency break this?
- Can retries cause duplicate Gemini spend?
- Did this accidentally introduce model calls?
- Is evidence still bounded?
- Are authoritative figures deterministic?
- Are failures safe?
- Did this alter frozen conversation behavior unexpectedly?
- Did this touch unrelated work?
- Did this weaken App Check/auth?
- Are tests proving behavior rather than merely mirroring implementation?

If you discover a problem:

FIX IT YOURSELF.

Then rerun verification.

------------------------------
PHASE 8 — CHROME VERIFICATION
------------------------------

If user-visible/end-to-end behavior changed:

open Chrome.

Verify the actual workflow.

Use realistic development behavior/data where safe.

Check:
- intended feature works;
- old behavior still works;
- errors recover correctly;
- navigation remains correct;
- Coach identity remains correct;
- no obvious responsive regression;
- no obvious functional UI regression.

DO NOT redesign the screen.

If Chrome exposes a functional regression:

fix it yourself and repeat verification.

------------------------------
PHASE 9 — FINAL VERIFICATION
------------------------------

Before declaring completion:

- relevant tests pass;
- Coach regression suite passes;
- TypeScript passes;
- ESLint passes;
- Chrome passes where applicable;
- security/ownership requirements pass;
- AI generation behavior is correct;
- protected work remains intact.

Inspect final git diff.

Make sure no unrelated files slipped in.

------------------------------
PHASE 10 — COMPLETE
------------------------------

Return ONE concise completion report.

Report:

1. Objective
2. Root cause/current architecture discovered
3. What was implemented
4. Important engineering decisions
5. Tests
6. Chrome verification
7. Firebase/Vercel verification if used
8. Real Gemini calls made
9. Security/ownership verification
10. Protected-work fingerprint result
11. Files changed
12. Git status
13. Anything that still requires product-owner decision

Do not overwhelm me with every intermediate action.

==================================================
WHEN YOU MAY INTERRUPT ME
==================================================

Escalate BEFORE proceeding only when necessary.

Valid escalation reasons:

1. PRODUCT DECISION

There are multiple materially different valid product behaviors and existing Vertsai principles do not determine which one I want.

2. DESTRUCTIVE DATA ACTION

The objective requires deleting/migrating real user data or performing an irreversible operation.

3. PRODUCTION

The objective requires:
- production deployment;
- production Firebase changes;
- production Vercel changes;
- production secrets;
- billing changes;
- domain changes;
- production App Check/security changes.

4. SECURITY / PRIVACY POLICY

A material security/privacy tradeoff requires owner approval.

5. SHARED WORK CONFLICT

Another agent's active work creates a genuine conflict that cannot safely be isolated.

6. DIRECTIVE CONFLICT

The requested objective contradicts this directive or another explicit Vertsai product requirement.

7. GENUINE AMBIGUITY

You cannot safely determine the intended product behavior from the objective and existing requirements.

NOT VALID REASONS TO INTERRUPT ME:

- a test failed;
- TypeScript failed;
- ESLint failed;
- Chrome exposed a bug;
- implementation needs refactoring;
- a normal engineering decision is required;
- a mock needs updating;
- a fixture needs updating;
- a routine bug was discovered;
- your first approach didn't work.

Solve those yourself.

==================================================
REAL GEMINI USAGE
==================================================

Be conservative with paid generations during engineering.

Use mocks/deterministic tests whenever they prove the behavior.

Real Gemini calls are appropriate when validating:

- actual model interpretation;
- actual prompt behavior;
- actual evidence comprehension;
- actual provider integration;
- an end-to-end generation issue that cannot be proven otherwise.

When making real calls:

- use the minimum number necessary;
- do not repeatedly retry blindly;
- report the exact number of calls.

==================================================
COMMITS
==================================================

Do NOT commit every small objective automatically.

Work autonomously until we reach a meaningful checkpoint.

When I explicitly ask for a commit:

- inspect all changed files;
- classify ownership;
- stage explicit intended files only;
- never blanket-stage;
- verify the commit stands independently;
- run final tests;
- commit locally.

Do not push.

Do not deploy.

unless I explicitly authorize it.

GITHUB BACKUP OF CHECKPOINTS (product owner, 2026-10-06)

Completed, verified checkpoints are normally backed up to GitHub as part of the checkpoint workflow. Production deployment stays separately gated by my explicit approval.

- `main` IS PRODUCTION. Vercel project `vertsai` deploys `main` to production automatically on every push. Never push `main` (or anything to `refs/heads/main`) without my explicit production approval. A plain `git push` from local `main` would do exactly that.
- After a checkpoint commit, push it with an explicit refspec to the non-production `develop` branch: `git push origin <checkpoint-sha>:refs/heads/develop`. `develop` holds completed, verified checkpoints only, and must fast-forward.
- Unfinished work that needs off-machine backup goes to a separate `wip/<topic>` branch as a snapshot commit built through a temporary index (`GIT_INDEX_FILE`), never through the real index, HEAD or working tree. Its message says UNFINISHED / DO NOT MERGE. Never merge `wip/*` into `develop` or `main`.
- Every non-`main` branch push creates a Vercel preview deployment. Previews have no environment variables (Firebase credentials are Development/Production only) and require Vercel login. Never add Preview environment variables or change this without my approval.
- After pushing, verify the remote refs, and that Vercel's production deployment did not change.
- A local guard, `.git/hooks/pre-push` (installed with my approval; not tracked by git), refuses any push that would create, update or delete `main` on any remote. Never bypass it (`--no-verify`, editing or removing the hook) on your own.
- Production release, only after my explicit approval for that specific release: confirm the verified sha on `develop`, then `VERTSAI_PRODUCTION_RELEASE=approved git push origin <sha>:refs/heads/main`. Approval for one release never carries over to the next.
- If the guard is missing (a fresh clone, or another machine), treat that as a reason for more care, not less, and offer to reinstall it.

==================================================
EXTERNAL AUDIT
==================================================

Astra/Codex may independently audit completed Coach checkpoints later.

Do NOT wait for Astra during normal implementation.

The workflow is:

DIRECTIVE
→ ORCHESTRATOR
→ INVESTIGATE
→ DEFINE
→ EXECUTE
→ TEST
→ SELF-AUDIT
→ FIX
→ CHROME
→ VERIFY
→ COMPLETE

Then, at meaningful checkpoints:

ASTRA/CODEX INDEPENDENT AUDIT

If Astra later returns multiple findings, I may give you all findings together.

When that happens:

- ingest the complete audit;
- investigate each finding;
- resolve valid findings autonomously;
- test;
- self-audit;
- Chrome verify where relevant;
- return one completion report.

Do not make me relay every individual correction.

==================================================
FINAL OPERATING PRINCIPLE
==================================================

I should give you GOALS.

I should not have to manage your individual engineering steps.

Own the engineering loop.

Protect Vertsai.

Preserve the approved Coach design.

Use Chrome to verify the real product.

Use Firebase/Vercel when relevant.

Fix ordinary errors yourself.

Return to me when the objective is actually complete or when a genuine product-owner decision is required.
