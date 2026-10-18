import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import * as freshness from "../lib/route-freshness.ts";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const hookPath = "components/app/import/useImportCloseRefresh.ts";
const wizards = ["components/app/import/TradeImportEntry.tsx", "components/app/import-flow/ImportFlow.tsx"];

function counter() {
  const session = freshness.createWizardCloseRefresh();
  let refreshes = 0, broadcasts = 0;
  const close = () => {
    const decision = session.close();
    if (decision.refresh) refreshes++;
    if (decision.broadcast) broadcasts++;
  };
  const complete = () => { session.markChanged(); refreshes++; session.markRefreshed(); };
  return { session, close, complete, counts: () => [refreshes, broadcasts] };
}

test("idle close refreshes exactly once without broadcasting", () => {
  const f = counter();
  f.close();
  assert.deepEqual(f.counts(), [1, 0]);
});

test("enrichment alone then close refreshes and broadcasts once", () => {
  const f = counter();
  f.session.markChanged();
  assert.deepEqual(f.counts(), [0, 0], "saved-data changes do nothing while open");
  f.close();
  assert.deepEqual(f.counts(), [1, 1]);
});

test("completion then close adds no refresh and broadcasts once at close", () => {
  const f = counter();
  f.complete();
  assert.deepEqual(f.counts(), [1, 0]);
  f.close();
  assert.deepEqual(f.counts(), [1, 1], "total including completion: one refresh, one broadcast");
});

test("markRefreshed alone makes close broadcast without refreshing", () => {
  const session = freshness.createWizardCloseRefresh();
  session.markRefreshed();
  assert.deepEqual(session.close(), { refresh: false, broadcast: true });
});

test("enrichment, continue-once or another approval after completion requires a fresh close refresh", () => {
  const f = counter();
  f.complete();
  f.session.markChanged();
  f.close();
  assert.deepEqual(f.counts(), [2, 1], "the later change needs one additional refresh at close");
});

test("repeated close and late marks are no-ops", () => {
  const f = counter();
  f.close();
  f.session.markChanged();
  f.session.markRefreshed();
  f.close();
  f.close();
  assert.deepEqual(f.counts(), [1, 0]);
});

test("StrictMode fake unmount/remount does nothing; real unmount closes once", () => {
  const f = counter(), pending: (() => void)[] = [];
  const lifecycle = freshness.createDeferredWizardClose(f.close, task => pending.push(task));
  lifecycle.mount()();
  const unmount = lifecycle.mount();
  pending.splice(0).forEach(task => task());
  assert.deepEqual(f.counts(), [0, 0]);
  unmount();
  assert.deepEqual(f.counts(), [0, 0], "real close is deferred until after unmount");
  pending.splice(0).forEach(task => task());
  unmount();
  pending.splice(0).forEach(task => task());
  assert.deepEqual(f.counts(), [1, 0]);
});

// Execute the actual hook with effect/state adapters: missing router.refresh must fail
// behaviorally as well as in the wiring checks, without a browser or a React renderer.
function mountHook(onRefresh: () => void = () => {}) {
  let refreshes = 0;
  const effects: (() => () => void)[] = [];
  const dependencies: Record<string, unknown> = {
    react: {
      // StrictMode may discard an initializer result; render must not acquire a hold.
      useState: (initialize: () => unknown) => { initialize(); return [initialize()]; },
      useEffect: (effect: () => () => void) => { effects.push(effect); },
    },
    "next/navigation": { useRouter: () => ({ refresh: () => { refreshes++; onRefresh(); } }) },
    "@/lib/route-freshness": freshness,
  };
  const exports: { useImportCloseRefresh?: () => ReturnType<typeof freshness.createWizardCloseRefresh> } = {};
  const code = ts.transpileModule(read(hookPath), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  runInNewContext(code, { exports, require: (name: string) => {
    assert.ok(Object.hasOwn(dependencies, name), `unexpected dependency ${name}`);
    return dependencies[name];
  } });
  const session = exports.useImportCloseRefresh!();
  assert.equal(effects.length, 1);
  return { session, setup: effects[0], refreshes: () => refreshes };
}

test("shared hook refreshes after actual unmount and uses the existing poster once", async () => {
  let broadcasts = 0;
  const unregister = freshness.registerDataSavedPoster(() => { broadcasts++; });
  try {
    const f = mountHook(), unmount = f.setup();
    f.session.markChanged();
    assert.equal(f.refreshes(), 0);
    unmount();
    assert.equal(f.refreshes(), 0);
    await Promise.resolve();
    assert.equal(f.refreshes(), 1);
    assert.equal(broadcasts, 1);
    unmount();
    await Promise.resolve();
    assert.equal(f.refreshes(), 1);
    assert.equal(broadcasts, 1);
  } finally { unregister(); }
});

test("shared hook suppresses StrictMode cleanup and completion's duplicate refresh", async () => {
  let broadcasts = 0;
  const unregister = freshness.registerDataSavedPoster(() => { broadcasts++; });
  try {
    const f = mountHook();
    f.setup()();
    const unmount = f.setup();
    await Promise.resolve();
    assert.equal(f.refreshes(), 0);
    assert.equal(broadcasts, 0);
    f.session.markChanged();
    f.session.markRefreshed();
    unmount();
    await Promise.resolve();
    assert.equal(f.refreshes(), 0);
    assert.equal(broadcasts, 1);
  } finally { unregister(); }
});

test("idle open/close through the real hook refreshes locally without posting", async () => {
  let broadcasts = 0;
  const unregister = freshness.registerDataSavedPoster(() => { broadcasts++; });
  try {
    const f = mountHook(), unmount = f.setup();
    unmount();
    await Promise.resolve();
    assert.equal(f.refreshes(), 1);
    assert.equal(broadcasts, 0);
  } finally { unregister(); }
});

test("hook close clears a pending cross-tab mark before its single refresh", async () => {
  // Also cover completion having already satisfied the local refresh requirement.
  for (const completed of [false, true]) {
    const state = freshness.createRouteFreshnessState();
    const unregister = freshness.registerRouteFreshness(state);
    let unmount: (() => void) | undefined;
    try {
      state.markDirty();
      const f = mountHook(() => {
        assert.equal(freshness.clearFreshnessMark(), false, "clear before router.refresh");
        assert.equal(state.consumeOnNavigate(), false);
      });
      unmount = f.setup();
      if (completed) { f.session.markChanged(); f.session.markRefreshed(); }
      assert.equal(state.consumeOnVisible(true), false);
      assert.equal(state.consumeOnNavigate(), false);
      unmount();
      assert.equal(f.refreshes(), 0);
      await Promise.resolve();
      assert.equal(f.refreshes(), 1, "local need OR cross-tab mark requires exactly one refresh");
      assert.equal(state.consumeOnNavigate(), false);
      assert.equal(state.consumeOnVisible(true), false);
      state.markDirty();
      assert.equal(state.consumeOnNavigate(), true, "close releases the hold");
    } finally { unmount?.(); await Promise.resolve(); unregister(); }
  }
});

test("hook retains one hold across StrictMode replay and releases it once after real close", async () => {
  const state = freshness.createRouteFreshnessState();
  const unregister = freshness.registerRouteFreshness(state);
  let unmount: (() => void) | undefined;
  try {
    const f = mountHook();
    state.markDirty();
    assert.equal(state.consumeOnNavigate(), true, "discarded render initializers acquire no hold");
    f.setup()();
    unmount = f.setup();
    state.markDirty();
    await Promise.resolve();
    assert.equal(f.refreshes(), 0);
    assert.equal(state.consumeOnVisible(true), false, "remount retains the first mount's hold");
    assert.equal(state.consumeOnNavigate(), false);
    unmount();
    assert.equal(state.consumeOnVisible(true), false, "hold lasts until deferred close runs");
    await Promise.resolve();
    assert.equal(f.refreshes(), 1);
    assert.equal(state.consumeOnVisible(true), false, "close cleared the original mark");
    state.markDirty();
    assert.equal(state.consumeOnNavigate(), true, "no hold leaked from StrictMode replay");
    const release = freshness.acquireFreshnessHold();
    try {
      unmount();
      await Promise.resolve();
      state.markDirty();
      assert.equal(state.consumeOnNavigate(), false, "repeated cleanup cannot release another holder");
    } finally { release(); }
    assert.equal(state.consumeOnNavigate(), true);
    assert.equal(f.refreshes(), 1);
  } finally { unmount?.(); await Promise.resolve(); unregister(); }
});

test("freshness registry respects unregister ownership and works without a shell", () => {
  assert.equal(freshness.clearFreshnessMark(), false);
  const first = freshness.createRouteFreshnessState(), second = freshness.createRouteFreshnessState();
  const unregisterFirst = freshness.registerRouteFreshness(first);
  const unregisterSecond = freshness.registerRouteFreshness(second);
  try {
    unregisterFirst();
    second.markDirty();
    assert.equal(freshness.clearFreshnessMark(), true);
    assert.equal(second.consumeOnNavigate(), false);
    unregisterSecond();
    assert.equal(freshness.clearFreshnessMark(), false);
  } finally { unregisterFirst(); unregisterSecond(); }
});

test("unregistered freshness state retains its own dirty mark", () => {
  const state = freshness.createRouteFreshnessState();
  const unregister = freshness.registerRouteFreshness(state);
  try {
    unregister();
    state.markDirty();
    assert.equal(freshness.clearFreshnessMark(), false);
    assert.equal(state.consumeOnNavigate(), true);
    assert.equal(state.consumeOnNavigate(), false);
  } finally { unregister(); }
});

test("poster registry is a no-op without the shell and respects unregister ownership", () => {
  assert.doesNotThrow(() => freshness.postDataSaved());
  let first = 0, second = 0;
  const unregisterFirst = freshness.registerDataSavedPoster(() => { first++; });
  const unregisterSecond = freshness.registerDataSavedPoster(() => { second++; });
  try {
    unregisterFirst();
    freshness.postDataSaved();
    assert.deepEqual([first, second], [0, 1]);
    unregisterSecond();
    freshness.postDataSaved();
    assert.deepEqual([first, second], [0, 1]);
  } finally { unregisterFirst(); unregisterSecond(); }
  const unregisterThrowing = freshness.registerDataSavedPoster(() => { throw new Error("closed"); });
  try { assert.doesNotThrow(() => freshness.postDataSaved()); } finally { unregisterThrowing(); }
});

test("both wizard entry points share the close hook and keep their existing one invalidate call", () => {
  for (const path of wizards) {
    const source = read(path);
    assert.equal(source.match(/\buseImportCloseRefresh\(\)/gu)?.length, 1, path);
    assert.match(source, /undefined, closeRefresh\.markChanged\)\)/u, path);
    assert.match(source, /router\.refresh\(\);\s*closeRefresh\.markRefreshed\(\)/u, path);
    assert.equal(source.match(/\bcontroller\.invalidate\s*\(/gu)?.length, 1, `${path}: HEAD has exactly one controller.invalidate call`);
    assert.doesNotMatch(source, /postDataSaved|BroadcastChannel/u, "channel and close logic stay shared");
  }
});

test("close hook owns no controller or file/preview/acknowledgement state", () => {
  const source = read(hookPath);
  assert.match(source, /const marked = clearFreshnessMark\(\);/u);
  assert.match(source, /if \(decision\.refresh \|\| marked\) router\.refresh\(\)/u);
  assert.match(source, /if \(decision\.broadcast\) postDataSaved\(\)/u);
  assert.match(source, /useEffect\(\(\) => lifecycle\.mount\(\), \[lifecycle\]\)/u);
  assert.doesNotMatch(source, /controller|invalidate\s*\(|setFile|preview|acknowledg|BroadcastChannel/u);
});

test("successful enrichment and continue-once result handling marks saved data changed", () => {
  const source = read("lib/trading/import/import-ui-state.ts");
  const enrichment = source.slice(source.indexOf("async applyEnrichment()"), source.indexOf("async listMappings()"));
  assert.match(enrichment, /const receipt=take\(result\);[\s\S]*this\.onSavedDataChanged\(\)/u);
  const control = source.slice(source.indexOf("async controlJob("), source.indexOf("async archiveSource("));
  assert.match(control, /if\(!result\.ok\)throw[\s\S]*if\(operation==="continue-once"\)this\.onSavedDataChanged\(\)/u);
});

for (const [path, name] of [
  ["app/app/trades/import/enrichment-actions.ts", "applyEnrichmentUnitAction"],
  ["app/app/trades/import/job-actions.ts", "controlImportJobAction"],
]) {
  test(`${name} must never call revalidatePath while the wizard is open`, () => {
    const file = ts.createSourceFile(path, read(path), ts.ScriptTarget.Latest, true);
    const action = file.statements.find((node): node is ts.FunctionDeclaration => ts.isFunctionDeclaration(node) && node.name?.text === name);
    assert.ok(action?.body);
    const visit = (node: ts.Node) => {
      if (ts.isCallExpression(node)) assert.notEqual(node.expression.getText(file), "revalidatePath", `${name}: defer revalidation until close`);
      ts.forEachChild(node, visit);
    };
    visit(action.body);
  });
}
