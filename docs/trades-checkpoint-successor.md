# Trades checkpoint successor

This checkpoint keeps historical importer assertions in their original source context and checks the actual current Trades source separately. It does not change the accepted importer inventories, Phase 5 loader, financial rules, or historical pins. No deployment, commit, or push is part of this checkpoint.

## Closed historical contexts

`tests/helpers/trades-checkpoint-history.ts` accepts seven named guard IDs. It verifies the durable gzip package, every source path, mode, length and content hash, the canonical tree, original inventory, and original guard sources before reconstructing an isolated tree. The tree is scanned again before and after execution. Only the installed `node_modules` toolchain is linked; no workspace sources, `.env.local`, generated output, or runtime `/tmp` artifacts provide source authority.

| Profile | Source records | Package SHA-256 | Canonical tree SHA-256 |
| --- | ---: | --- | --- |
| `RAW_PHASE6_HISTORY` | 855 | `df0ac94fbf207dc85bdd562344cd194d998f8dbb1f811bf77fe3d80570013292` | `56fb59573af2d38632a2a39ab54f511880d315adee49b9113efd2953f52ce976` |
| `PROJECTED_IMPORTER_CHECKPOINT_HISTORY` | 855 | `bf0adff0bcc8b82ec2787562240bb7ae541cedbbfffd09f56046e32e4f128695` | `722ed96bde5182f9a2b89527626cc22204b0c47192f439733bd9f41b0784f5d1` |

Both packages include the fourteen authentic static-import assets required by the original module-closure assertions. The earlier 841-record packages were rejected and are not used.

The raw profile executes all eight Phase 3 UI-state tests and each full original Phase 4, Phase 5 and Phase 6 hash file: eleven original tests in total. The projected profile executes the entire original checkpoint-boundary file: four original tests, including its module-closure and tampering controls. The three boundary callbacks share that complete original-file result within a test worker. No test-name filter, skip, changed assertion, environment bypass, or current-source overlay is admitted. The reporter's exact bytes and command arguments are checked. Pass-event leaves must match the original full-file names, recorded leaves, counts and summary, with zero failure, cancellation, skip or todo.

## Actual current source authority

`.agent/trades-checkpoint-successor/AUTHORITY.json` and `tests/fixtures/trades-checkpoint-successor-hashes.json` register exactly six previously approved product successor rows, seven separately named mechanical test successors, and two separately named behavioral test successors. `tests/helpers/trades-checkpoint-successor.ts` independently pins those closed sets, original and current hashes, and each transition's diff hash. Matching manifests cannot add another allowed path.

The six product rows retain the previous approval and its exact old hashes. The detail route has an appended chain through the accepted presentation and summary continuations. The other five product successors retain the previously accepted current bytes. Each transition includes full content-addressed predecessor/successor archives, its actual diff and reversible reconstruction. Current raw hashes are compared directly with the source on disk; a projected historical hash is never reported as current source.

The seven mechanical rows cover only the five guard dispatch files and the two tests that share the actual current financial action loader. The wrappers remove imports, constants and helpers made unused by dispatch; their complete original source, including every original assertion, remains archived and executes in the sealed tree. The original F5-07.06 financial assertions remain byte-identical; its isolated loader now executes the real current action, parser, origin validation and owned trade/account repositories through a closed dependency seam. The original frozen Phase 5 helper is preserved.

The two behavioral rows cover the truthful Account query snapshot fixture plus unchanged race assertions, and the active frozen-setup route/Overview/list tests replacing obsolete composition assumptions. They do not expand the product or mechanical authority. Of the original 285 entries, thirteen have explicitly named successors across these three sets; all remaining 272 must match actual current raw bytes. All 1,140 historical `.agent/importer/` evidence files remain byte-identical to the authenticated pre-edit baseline. The only lint exclusion is `.agent/importer/**`; current tests and source remain eligible.

Negative controls reject extra product, mechanical or behavioral paths; wrong predecessor/current/intermediate hashes; changed archives, diffs or inverse reconstructions; altered protected source; package path/mode/content/tree errors; and fake reporter results, leaf events, arguments, counts or skipped assertions. Existing index definitions and field overrides remain exact, with only the previously accepted 21 additions.

## Verification and acceptance

Run the current guard and all original historical files together with:

```sh
node --experimental-strip-types scripts/trades-checkpoint-history-proof.mjs
```

Run the integrity and negative controls with:

```sh
node --experimental-strip-types --test tests/trades-checkpoint-successor.test.ts
```

The existing importer tests dispatch their closed historical guard callbacks automatically. The proof command distinguishes `original-historical-integrity` from `current-source-successor-integrity` in its output. These checks establish source and assertion preservation; the current product behavior remains covered by its actual route, repository, component and lifecycle tests.

`ACCEPTANCE.json` records the current authority's digest and explicitly remains pending independent final Astra review until the reviewer accepts this completed checkpoint. Prior independent acceptance is preserved as content-addressed evidence and is not represented as acceptance of new work.
