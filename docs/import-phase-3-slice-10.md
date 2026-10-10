# Phase 3 Slice 10: explicit financial evidence and server preview

The superseding continuation contract starts at HEAD `0167941b54d2f93fb281b801b7e347d2631991de`, with empty staging and the audited partial Slice 10 extensions. The older `8885103` HEAD recorded by the historical artifact is not the current starting HEAD. The immutable artifact remains `/private/tmp/vertsai-phase3-final-baseline-_k0lmxc2/manifest.json`.

## Financial authority and provenance

Only an explicit known, complete, authoritative execution-scoped `financial.totalExecutionCost` observation may supply execution costs. Its version 1 declaration binds the exact included component targets; every included mapped component must have complete semantics and a known amount. Arithmetic equality, provider recognition, commission, execution fees, other fees, and global fee interpretation cannot establish total authority. Components remain evidence and are charged only through the declared total. Missing, unknown, malformed, unresolved, and explicit zero remain distinct. No fee summation, alias, allocation, implicit zero, or FX is introduced.

The accepted Phase 2 financial observation owns the total declaration and its exact component observation references. Each observation retains its own mapped-value provenance and selected financial-currency provenance. A mapped `price.denomination` governs the price and preserves missing, unknown, or malformed evidence without falling back to another currency field; the existing currency fallback applies only when that mapping is absent. Explicit price, settlement, and financial denomination conflicts emit `denomination-conflict`, block the complete file, and preserve every original evidence record without conversion or relabeling. The dedicated total-cost confirmation binds the current schema fingerprint, mapping digest, mapping revision, target, context, and accepted declaration. A semantic edit clears prior confirmations through the unchanged review state helper; stale replay cannot restore authority.

A confirmed file-currency policy attaches its exact current currency confirmation to the row currency provenance even when a mapped currency record already exists. The mapped record keeps its original columns, lexemes, normalized value, mapping binding, and other confirmation references. Missing, wrong, or stale currency confirmations and source/file conflicts fail closed; recognition of a file or provider never creates currency authority.

`GenericImportEvidence` version 1 / evaluator version 1 adds a bounded exhaustive association wrapper. It binds artifact and retained digests, structural schema fingerprint, mapping digest/revision, confirmation digest, workflow context digest, candidates, observations, provenance, and per-event field bindings. Direct canonical event provenance remains the accepted seven anchors, or eight for split date/time. All supplementary mapped evidence remains in the exhaustive association, including external identifiers, instrument venue/security, currency, total, and components. The validator regenerates current evidence from retained rows and current authority, compares the evidence digest, and invokes unchanged provenance, canonical, and financial validators. No evidence is dropped to fit the direct reference ceiling.

The evidence digest uses `vertsai.import.generic-evidence`, version 1, deterministic association ordering, and all bound evidence. Confirmation and workflow digests use `vertsai.import.confirmations` and `vertsai.import.workflow-context`, version 1. The result digest uses `vertsai.import.generic-preview-result`, version 1, evaluator version, evidence digest, stages, counts, diagnostics, display trades, and normalized-plan digest. Financial evidence stays outside execution and ordinary trade identity.

## Evaluation and handoff

The evaluator validates current mapping bindings and confirmations, builds exhaustive evidence, validates the complete canonical file, resolves explicit totals and decomposition, and calls the unchanged legacy bridge, reconstruction, preview arithmetic, and Phase 1 work validator. A rejected row blocks the entire file. Unsupported financial scopes refuse before projection. A canonical failure cannot report complete financial evaluation. An unresolved declared breakdown blocks for its financial reason. Legacy incompatibilities, unsupported markets, extra identity, explicit position effects, precision and currency restrictions retain their existing refusals.

Duplicate checking is explicitly checked or not checked. Already imported work is excluded; mixed new/already imported work retains only new items; partial or ambiguous overlap blocks the whole plan. Warning evidence is preserved in the browser summary. When unchanged validators suppress diagnostics, the wrapper replays their per-row checks to count actual reasons and clips only the returned diagnostic list, with accurate suppression counts. Independent wrapper denomination conflicts remain exhaustive and are carried through the replay branch exactly once; validator `diagnostic-limit` markers are never counted as actual reasons. The ordinary unsuppressed path keeps the same single conflict per affected row.

`checkGenericPreviewApproval` is pure. It compares all current receipt bindings, evidence/result/plan digests, stage statuses, and unchanged `validateWork` before returning a detached server-private candidate. It cannot override blocked or no-work evidence and performs no persistence or job execution. The legacy bridge and Phase 1 validation remain unchanged.

## Preview persistence and public surface

Four repository operations build, read, read a page, and return to review. Four authenticated actions delegate server-derived UID through four services. The repository public surface is exactly the original seven exports plus `buildImportSessionPreview`, `readImportSessionPreview`, `readImportSessionPreviewPage`, and `returnImportSessionToReview`.

Version 1 receipt, display trade, page, record, and browser view decoders enforce exact keys, detached values, availability/value/reason consistency, stage ordering, count conservation, diagnostic/suppression consistency, context bindings and digests. A valid canonical receipt has no rejected candidates and accounts for every candidate as valid. Complete financial state requires at least one valid event. Receipt and browser-view display counts cannot exceed 2,000 trades; browser page counts are integers from zero through twenty and equal the exact 100-row ceiling calculation. Browser diagnostics obey the same severity and suppression counts as stored records. Contradictory states are rejected rather than normalized. Public browser DTOs expose bounded financial completeness and display amounts, not owner UID, retained source lexemes, exhaustive evidence, or normalized work.

Publication reads ownership, account context, source/draft, coverage and claims before writing one record, bounded pages, and the preview-ready pointer atomically. Identical concurrent builds are idempotent; competing edits invalidate old revisions. Reads replay the current interpretation and duplicate snapshot. A `preview-ready` root must have a null `approvedJobId`; a malformed job-linked preview root is rejected by build, read, page-read, and return before mutation. Returning a valid preview to review atomically removes previews, advances both revisions, retains source and unchanged confirmations, clears the preview digest, retains the required null job ID, and works for an archived account. Read/list/removal support valid preview-ready state without enabling confirming or job-linked transitions.

Limits include 100 display trades per page, 20 pages / 2,000 display trades, 256,000 bytes per full page document, 600,000 bytes per record, 2,000,000 aggregate preview bytes, the accepted 8,000,000 source-acceptance transaction envelope, 400 distinct claim families, and 1,000,000 claim snapshot bytes. A real source reaching 401 families is rejected before publication; this earlier constraint can prevent reaching the display ceiling. Overflow and corrupt child documents cause refusal without partial writes. Preview operations perform no trade, import-job, claim, rollup, or production writes; preview session documents are their only write destinations.

## Focused contract and regression commands

The focused suites contain exactly 120 named tests with expanded correction subcases: P01–P16 provenance, E01–E18 evaluator, F01–F20 financial addendum, C01–C16 preview contract, R01–R20 repository, A01–A10 actions, L01–L10 legacy bridge, and G01–G10 approval. They cover explicit matching and conflicting denominations, missing/unknown/malformed price denominations, mapped file-currency confirmation binding and invalidation, contradictory receipt/view states, approval refusal, and job-linked preview-root refusal without deleting prior coverage. E15 retains the original 300-row timestamp-only 1,800 / 1,544 assertions and adds mixed invalid-timestamp / conflicting-price-denomination controls: one row has seven actual reasons; 300 rows have 2,100 blocking reasons, 256 returned diagnostics, and 1,844 suppressed. Raw wrapper validation retains all 300 denomination conflicts; the non-saturating denomination-only control returns exactly two conflicts for two rows. R02 also publishes and rereads a 65-row suppressed blocked receipt with 455 blocking reasons / 199 suppressed, no display pages or normalized-plan digest, and no trade/job/claim/rollup writes. No historical original Slice 10 suite existed; these suites are the authoritative replacement.

```sh
node --experimental-strip-types --test tests/import-phase-3-generic-provenance.test.ts tests/import-phase-3-generic-evaluation.test.ts tests/import-phase-3-financial-addendum.test.ts tests/import-phase-3-session-preview-contract.test.ts tests/import-phase-3-session-preview-repository.test.ts tests/import-phase-3-session-preview-actions.test.ts tests/import-phase-3-legacy-bridge.test.ts tests/import-phase-3-preview-approval.test.ts
node --experimental-strip-types --test tests/import-phase-3-session-review-actions.test.ts tests/import-phase-3-session-review.test.ts tests/import-phase-3-review-state.test.ts tests/import-phase-3-mapping-confirmations.test.ts tests/import-phase-3-mapping-workflow.test.ts tests/import-phase-3-suggestions.test.ts tests/import-phase-3-session-actions.test.ts
node --experimental-strip-types --test tests/import-phase-3-session-repository.test.ts tests/import-parser-foundation.test.ts tests/import-phase-2.test.ts tests/import-phase-2-corrections.test.ts tests/import-phase-3-contract.test.ts tests/import-phase-3-source.test.ts
node --experimental-strip-types --test tests/import-duplicate-repository.test.ts tests/trade-import.test.ts tests/trade-import-action.test.ts tests/trade-import-ux.test.ts tests/pnl-reconciliation.test.ts
npm test
npx tsc --noEmit
npx eslint lib/firestore/import-sessions.ts lib/trading/import/mapping-spec.ts lib/trading/import/mapping-draft.ts lib/trading/import/mapping-workflow.ts lib/trading/import/provenance.ts lib/trading/import/execution-cost-contract.ts lib/trading/import/session-contract.ts lib/trading/import/generic-evaluation.ts lib/trading/import/session-preview-contract.ts lib/trading/import/generic-provenance.ts lib/trading/import/preview-approval.ts lib/server/import-preview.ts app/app/trades/import/preview-actions.ts tests/helpers/import-firestore.ts tests/helpers/import-phase-3-slice-10.ts tests/import-phase-3-session-review.test.ts tests/import-phase-3-session-repository.test.ts tests/import-phase-3-generic-provenance.test.ts tests/import-phase-3-generic-evaluation.test.ts tests/import-phase-3-financial-addendum.test.ts tests/import-phase-3-session-preview-contract.test.ts tests/import-phase-3-session-preview-repository.test.ts tests/import-phase-3-session-preview-actions.test.ts tests/import-phase-3-legacy-bridge.test.ts tests/import-phase-3-preview-approval.test.ts
git diff --check
git diff --cached --check
python3 - <<'PY_CHECK'
import json, subprocess
from pathlib import Path
manifest = json.loads(Path('tests/fixtures/import-phase-3-slice-10-hashes.json').read_text())
paths = [*manifest['final_files'], 'tests/fixtures/import-phase-3-slice-10-hashes.json']
for path in paths:
    tracked = subprocess.run(['git', 'ls-files', '--error-unmatch', path], capture_output=True)
    if tracked.returncode:
        result = subprocess.run(['git', 'diff', '--no-index', '--check', '--', '/dev/null', path], capture_output=True, text=True)
        assert result.returncode in (0, 1) and not result.stdout and not result.stderr, (path, result.stdout, result.stderr)
print('All new authorized files pass no-index whitespace checks.')
PY_CHECK
```

Expected focused / accepted / foundations / legacy regression counts are 120 / 196 / 211 / 179. Full repository results must classify every failure; the unchanged Account-deletion harness expectation is separately reproducible and cannot be silently relabeled as a pass. TypeScript uses the unchanged command and configuration. Targeted ESLint requires zero errors and zero warnings.

## Hash strategy and acceptance

The final static inventory `tests/fixtures/import-phase-3-slice-10-hashes.json` freezes corrected authorized bytes only after corrected behavior tests pass. It excludes its own hash. Fifty-three unchanged importer baseline files retain their historical hashes; all four accepted Slice 9 hashes remain authoritative. Ten historical importer hashes are retired only for authorized extensions, including the exact public-export test and the obsolete draft-hash bookkeeping test. The original baseline artifact is never altered. The former mapping-draft assertion is mechanically updated to the authorized explicit-total extension hash validated by the required tests, with final Astra audit pending, without changing any behavioral assertion.

Verify static inventory expectations without regenerating them:

```sh
python3 - <<'PY'
import hashlib, json
from pathlib import Path
manifest = json.loads(Path('tests/fixtures/import-phase-3-slice-10-hashes.json').read_text())
for section in ('historical_unchanged', 'slice_9', 'final_files'):
    for path, expected in manifest[section].items():
        assert hashlib.sha256(Path(path).read_bytes()).hexdigest() == expected, path
assert len(manifest['historical_unchanged']) == 53
assert len(manifest['slice_9']) == 4
print('Static historical, Slice 9 and corrected Slice 10 hashes match.')
PY
```

The complete gate requires all four audited corrections, exhaustive provenance, current confirmation authority, truthful browser/receipt stages, job-link refusal, unchanged legacy behavior, ownership/concurrency/resource/no-write behavior, all 120 focused tests, both exact command arrays, all accepted regressions, classified full repository results, accounted unchanged TypeScript command, zero-warning ESLint, whitespace and hash verification, and no unauthorized changes. Independent Astra audit follows the completed implementation and gate. Slice 11 and Slice 12 remain blocked and do not start during this work, even if local checks pass. Nothing is staged, committed, pushed, deployed, or written to production.

## S10-FINAL-01 correction validation

At actual HEAD `b9b5ba2bf2952983e29457bf59d3ac1655d05c56`, the replay branch now carries the wrapper's already-exhaustive denomination conflicts after replaying unchanged per-row validators. No provenance helper or public surface changed. The mixed 300-row runtime control confirms 2,100 blocking reasons, 256 returned diagnostics and 1,844 suppressed; one-row control confirms seven, raw validation retains all 300 conflicts, and the two-row denomination-only control confirms no double counting. Durable suppressed blocked publication/read confirms 455 blocking reasons / 199 suppressed for 65 rows, with no work or pages and no trade/job/claim/rollup writes.

The complete corrected gate passed all 120 focused, 196 accepted, 211 foundations and 179 legacy tests using the exact required command arrays, plus zero-warning targeted ESLint, tracked/staged/new-file whitespace and unchanged working-tree `npx tsc --noEmit`. All 53 historical, four Slice9 and 27 candidate hashes match; all ten retired hashes remain retired. The unchanged full `npm test` run completed 3,068 / 3,069 tests: its sole leaf failure remains the separately documented Account deletion harness expectation (`/owns trades/` versus the existing import-session guard, because its fake QuerySnapshot omits `empty`). The wide-edit bounded-child test passes both the isolated accepted array and full suite. Concurrent unrelated coach work increased the full inventory from the initial 3,037 tests and was preserved. Logs are `/private/tmp/vertsai-sol-correction-controls.log`, `/private/tmp/vertsai-sol-corrected-{focused,accepted,foundations,regressions,full,lint}.log` and `/private/tmp/vertsai-agent-working-tree-types.log`.

The initial generated TypeScript duplicate obstruction cleared externally; this workflow did not move/delete those files or alter configuration. Staging remains empty. No commit, push, deploy or production write occurred. This is a corrected candidate ready for final independent Astra acceptance; Slice11/12 remain unstarted.
