import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, it } from "node:test";
import ts from "typescript";
import * as journal from "../lib/trading/trade-journal.ts";

const input = (over: Record<string, unknown> = {}) => ({ preTrade: "", duringTrade: "", postTrade: "", keyTakeaway: "", expectedRevision: null, ...over });

describe("four-field independent journal validation", () => {
  it("trims text and clears blank fields to null", () => {
    const checked = journal.validateJournalSaveInput(input({ preTrade: "  Plan\n", duringTrade: " \n\t", postTrade: null }));
    assert.ok(checked.ok);
    assert.deepEqual(checked.input, { preTrade: "Plan", duringTrade: null, postTrade: null, keyTakeaway: null, expectedRevision: null });
  });
  it("checks raw UTF-16 limits before trimming", () => {
    assert.equal(journal.validateJournalSaveInput(input({ preTrade: "😀".repeat(500) })).ok, true);
    for (const field of journal.JOURNAL_FIELDS) {
      assert.equal(journal.validateJournalSaveInput(input({ [field]: "😀".repeat(501) })).ok, false);
      assert.equal(journal.validateJournalSaveInput(input({ [field]: " ".repeat(1_001) })).ok, false);
      assert.equal(journal.validateJournalSaveInput(input({ [field]: "a".repeat(1_000) })).ok, true);
    }
  });
  it("rejects missing, duplicate-shape and extra writable identities/metadata", () => {
    for (const extra of ["uid", "accountId", "schemaVersion", "createdAt", "updatedAt", "revision", "notes"]) {
      assert.equal(journal.validateJournalSaveInput(input({ [extra]: "forged" })).ok, false);
    }
    const missing = input(); delete (missing as Record<string, unknown>).preTrade;
    assert.equal(journal.validateJournalSaveInput(missing).ok, false);
    for (const value of [null, [], "text", 42]) assert.equal(journal.validateJournalSaveInput(value).ok, false);
    for (const value of [0, -1, 1.1, Infinity, "1", undefined]) {
      assert.equal(journal.validateJournalSaveInput(input({ expectedRevision: value })).ok, false);
    }
    assert.equal(journal.validateJournalSaveInput(input({ expectedRevision: Number.MAX_SAFE_INTEGER })).ok, true);
  });
  it("tracks local edits including whitespace against the last explicit save", () => {
    const saved = journal.emptyTradeJournal();
    const draft = journal.journalDraft(saved);
    assert.equal(journal.isJournalDraftDirty(draft, saved), false);
    assert.equal(journal.isJournalDraftDirty({ ...draft, preTrade: " " }, saved), true);
    assert.equal(journal.isJournalDraftDirty({ ...draft, postTrade: "New draft" }, saved), true);
    assert.deepEqual(Object.keys(draft), [...journal.JOURNAL_FIELDS]);
  });
});

// Execute the real browser guard with only its browser boundary substituted.
function guardHarness() {
  const output = ts.transpileModule(readFileSync(new URL("../components/app/trades/JournalController.tsx", import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const exports: Record<string, unknown> = {};
  runInNewContext(output, { exports, URL, require: (name: string) => {
    if (name === "@/lib/trading/trade-journal") return journal;
    if (["react", "react/jsx-runtime", "next/navigation", "@/app/app/trades/[tradeId]/journal-actions"].includes(name)) return {};
    throw new Error(`Unexpected import: ${name}`);
  } });
  const listeners = new Map<string, Set<(event: Event) => void>>();
  const entries: { url: string; state: Record<string, unknown> }[] = [
    { url: "https://vertsai.test/app/trades?view=open", state: { __NA: true } },
    { url: "https://vertsai.test/app/trades/trade-1?tab=journal", state: { __NA: true, tree: "preserved" } },
  ];
  let position = 1;
  const session = new Map<string, string>();
  const host = {
    sessionStorage: { setItem: (key: string, value: string) => session.set(key, value) },
    location: { get href() { return entries[position].url; } },
    document: { addEventListener: add, removeEventListener: remove },
    addEventListener: add, removeEventListener: remove,
    history: {
      get state() { return entries[position].state; },
      pushState(state: Record<string, unknown>, _title: string, url: string) {
        entries.splice(position + 1); entries.push({ state, url }); position++;
      },
      back() { move(-1); }, forward() { move(1); },
    },
  };
  function add(type: string, listener: (event: Event) => void) { const set = listeners.get(type) ?? new Set(); set.add(listener); listeners.set(type, set); }
  function remove(type: string, listener: (event: Event) => void) { listeners.get(type)?.delete(listener); }
  function fire(type: string, over: Record<string, unknown> = {}) {
    const event = { defaultPrevented: false, stopped: false, preventDefault() { this.defaultPrevented = true; }, stopImmediatePropagation() { this.stopped = true; }, ...over };
    for (const listener of listeners.get(type) ?? []) { listener(event as unknown as Event); if (event.stopped) break; }
    return event;
  }
  function move(delta: number) {
    const next = position + delta;
    if (next < 0 || next >= entries.length) return;
    position = next;
    queueMicrotask(() => fire("popstate", { state: entries[position].state }));
  }
  let dirty = true;
  let confirm = false;
  let prompts = 0;
  const navigated: string[] = [];
  const install = exports.installJournalNavigationGuard as typeof import("../components/app/trades/JournalController.tsx").installJournalNavigationGuard;
  const guard = install(host as unknown as Window, {
    isDirty: () => dirty, confirmLeave: () => { prompts++; return confirm; }, navigate: (href) => navigated.push(href),
  });
  guard.update();
  return { guard, host, entries, session, navigated, fire, get position() { return position; }, get prompts() { return prompts; },
    dirty(value: boolean) { dirty = value; guard.update(); }, accept(value: boolean) { confirm = value; },
    tick: () => new Promise<void>((resolve) => setImmediate(resolve)) };
}

describe("unsaved journal navigation guard", () => {
  it("cancels and then accepts browser Back without unmounting the draft first", async () => {
    const h = guardHarness();
    assert.equal(h.position, 2);
    assert.equal(h.host.history.state.tree, "preserved");
    h.host.history.back(); await h.tick();
    assert.equal(h.position, 2);
    assert.equal(h.prompts, 1);
    h.accept(true); h.host.history.back(); await h.tick();
    assert.equal(h.position, 0);
    assert.equal(h.prompts, 2);
    assert.equal(h.session.has("vertsai.trades.explicitReturn"), false);
  });
  it("marks accepted explicit return for list restoration and leaves cancellation untouched", async () => {
    const h = guardHarness();
    const anchor = {
      href: "https://vertsai.test/app/trades?view=open&size=20&after=trade-11", target: "",
      hasAttribute: (name: string) => name === "data-trades-return",
    };
    h.fire("click", { button: 0, target: { closest: () => anchor } });
    assert.equal(h.session.has("vertsai.trades.explicitReturn"), false);
    assert.equal(h.navigated.length, 0);
    h.accept(true);
    h.fire("click", { button: 0, target: { closest: () => anchor } }); await h.tick();
    assert.equal(h.session.get("vertsai.trades.explicitReturn"), "/app/trades?view=open&size=20&after=trade-11");
    assert.deepEqual(h.navigated, [anchor.href]);
    assert.equal(h.position, 1);
  });
  it("guards tabs, neighbours, return and arbitrary same-window links", async () => {
    for (const href of ["/app/trades/trade-1?tab=overview", "/app/trades/trade-2?tab=journal", "/app/trades?view=open", "/app/accounts"]) {
      const h = guardHarness();
      const anchor = { href, target: "", hasAttribute: () => false };
      const canceled = h.fire("click", { button: 0, target: { closest: () => anchor } });
      assert.equal(canceled.defaultPrevented, true); assert.equal(h.navigated.length, 0);
      h.accept(true); h.fire("click", { button: 0, target: { closest: () => anchor } }); await h.tick();
      assert.equal(h.position, 1); assert.deepEqual(h.navigated, [href]);
    }
  });
  it("allows modified and new-tab clicks to keep the current draft", () => {
    const h = guardHarness();
    const anchor = { href: "/app/trades/trade-2", target: "", hasAttribute: () => false };
    assert.equal(h.fire("click", { button: 0, metaKey: true, target: { closest: () => anchor } }).defaultPrevented, false);
    anchor.target = "_blank";
    assert.equal(h.fire("click", { button: 0, target: { closest: () => anchor } }).defaultPrevented, false);
    assert.equal(h.prompts, 0);
  });
  it("guards programmatic controls and reload/close, then removes the sentinel on save", async () => {
    const h = guardHarness(); let performed = 0;
    const request = h.fire("vertsai:journal-navigation", { detail: { navigate: () => performed++ } });
    assert.equal(request.defaultPrevented, true); assert.equal(performed, 0);
    assert.equal(h.fire("beforeunload").defaultPrevented, true);
    h.accept(true); h.fire("vertsai:journal-navigation", { detail: { navigate: () => performed++ } }); await h.tick();
    assert.equal(performed, 1);
    const saved = guardHarness(); saved.dirty(false); await saved.tick();
    assert.equal(saved.position, 1); assert.equal(saved.fire("beforeunload").defaultPrevented, false);
    saved.host.history.back(); await saved.tick(); assert.equal(saved.position, 0);
    saved.guard.dispose();
  });
});
