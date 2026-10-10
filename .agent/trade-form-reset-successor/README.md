# TradeForm reset successor (R2)

React 19 calls the native action form reset after a Server Action successfully returns,
including a return containing validation errors. A native select can then display its
SSR default while the unchanged React state still drives the previously selected
account's denomination. The locally reproduced case showed MAX50 in the account
select with CAD-derived fields after an invalid save.

The production continuation adds a form-level `onReset` handler that calls
`preventDefault`. TradeForm has no reset UI, owns its values in state, and already
handles action results, draft recovery and successful navigation explicitly. Its
`action`, `useActionState`, submit/draft callback, create UUID, edit revision,
idempotency, financial acknowledgment, auth and redirect contracts are unchanged.

`AUTHORITY.json` and the new fixture authorize exactly two continuations:

- `components/app/TradeForm.tsx`: the local reset cancellation.
- `tests/coach-named-journal-successor.test.ts`: only the first three obsolete
  current-context callback bodies now await one cached execution of the whole
  authentic original file. All original five tests execute, unfiltered, in the sealed
  predecessor tree. The last two callback bodies remain byte-identical and live.

All prior helpers, fixtures, authority documents and archives remain byte-identical.
The successor checks actual current source bytes, archived old/new bytes, the exact
unified diffs and their inverse reconstruction before projecting only those two
verified predecessors into the unchanged N1a validator. Its protected union contains
the inherited financial/importer paths, prior authority/helper roots, all 1343 prior
immutable artifacts and the N1a added sources. Independent baseline-only sources,
such as TradingViewChart, remain editable. The whole 2221-file predecessor tree is
historical evidence, not a new blanket freeze of current unrelated source files.

`history/pre-reset-sources.json.gz` is the parent's authentic pre-edit capture:
878 literal files and 1343 external immutable records, with canonical tree
`c065f79c9bffa9e85a18e53d5a608040c5bebfde736b5366b54aec302e2499bd`.
The separate parent's baseline is sealed as
`ba0b669efde44dc217588874aa247267705bdeedf4b28597408ce0fc4aad5bcf.json`.
The archive retains the actual permission modes, including 600 source assets;
materialization verifies exact closure, bytes and modes before and after execution.
The saved original result/events and five-name evidence were captured from the
whole original guard execution, with the original reporter and no test filter.

Validation completed in the isolated candidate:

- Corrected component-handler and applicable trade/coach tests: 157/157 passed.
- New successor boundary tests: 6/6 passed.
- Transitioned N1a guard: 5/5 passed, including cached authentic whole-file replay.
- Focused ESLint: passed without output.
- Official installed Next `typegen`, then full TypeScript: passed. The generated
  `next-env.d.ts` was restored to its exact baseline; generated `.next` types are
  verification output only.

The four component tests drive actual account, market, setup, symbol, direction,
open-state and fill handlers to edited values, invoke the actual reset handler with
a cancelable native Event, and check action/attempt/control bindings after a
validation-state render. They cover create/edit and simple/fills modes, including
a real broker financial-mode acknowledgment fixture. They do not mount a browser
DOM, perform an actual submission or establish native reset/FormData behavior.
The real browser post-fix retest and broad live gates are separate root-owned checks.

The active guard verifies inherited protected-file modes and added test/source
modes. Exact new archive/diff bytes are guarded; their modes are audited by the
candidate/apply checkpoint rather than advertised as additional active mode checks.
