import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { createSavedView } from "../lib/saved-view.ts";

class FakeStorage implements Storage {
  private items = new Map<string, string>();
  blockedRead = false;
  blockedWrite = false;
  get length() { return this.items.size; }
  clear() { this.items.clear(); }
  key(index: number) { return [...this.items.keys()][index] ?? null; }
  getItem(key: string) {
    if (this.blockedRead) throw new DOMException("Blocked", "SecurityError");
    return this.items.get(key) ?? null;
  }
  removeItem(key: string) { this.items.delete(key); }
  setItem(key: string, value: string) {
    if (this.blockedWrite) throw new DOMException("Blocked", "SecurityError");
    this.items.set(key, value);
  }
}

const key = "saved-view";
const createStore = (storage: () => Storage | null) => createSavedView<"cards" | "rows">({
  key, values: ["cards", "rows"], fallback: "cards", storage,
});

describe("saved view store", () => {
  it("defaults when nothing is saved", () => {
    assert.equal(createStore(() => new FakeStorage()).getSnapshot(), "cards");
  });

  it("returns the saved value on the first snapshot", () => {
    const storage = new FakeStorage();
    storage.setItem(key, "rows");
    assert.equal(createStore(() => storage).getSnapshot(), "rows");
  });

  it("defaults for an unknown saved value", () => {
    const storage = new FakeStorage();
    storage.setItem(key, "obsolete-view");
    assert.equal(createStore(() => storage).getSnapshot(), "cards");
  });

  it("defaults when getItem throws a SecurityError", () => {
    const storage = new FakeStorage();
    storage.blockedRead = true;
    assert.equal(createStore(() => storage).getSnapshot(), "cards");
  });

  it("defaults when accessing storage throws or returns null", () => {
    assert.equal(createStore(() => { throw new DOMException("Blocked", "SecurityError"); }).getSnapshot(), "cards");
    assert.equal(createStore(() => null).getSnapshot(), "cards");
  });

  it("defaults without window and supports subscribing and unsubscribing", () => {
    assert.equal(typeof window, "undefined");
    const store = createSavedView({ key, values: ["cards", "rows"], fallback: "cards" });
    assert.equal(store.getSnapshot(), "cards");
    const unsubscribe = store.subscribe(() => {});
    unsubscribe();
  });

  it("persists a choice and notifies subscribers, then stops on unsubscribe", () => {
    const storage = new FakeStorage();
    const store = createStore(() => storage);
    const snapshots: string[] = [];
    const unsubscribe = store.subscribe(() => snapshots.push(store.getSnapshot()));
    store.set("rows");
    assert.equal(storage.getItem(key), "rows");
    assert.deepEqual(snapshots, ["rows"]);
    unsubscribe();
    store.set("cards");
    assert.deepEqual(snapshots, ["rows"]);
  });

  it("keeps the session choice and notifies when setItem throws, even over an old saved value", () => {
    const storage = new FakeStorage();
    storage.setItem(key, "cards");
    storage.blockedWrite = true;
    const store = createStore(() => storage);
    const snapshots: string[] = [];
    const unsubscribe = store.subscribe(() => snapshots.push(store.getSnapshot()));
    store.set("rows");
    assert.equal(store.getSnapshot(), "rows");
    assert.equal(storage.getItem(key), "cards");
    assert.deepEqual(snapshots, ["rows"]);
    unsubscribe();
  });

  it("keeps the session choice when storage access throws or is unavailable", () => {
    for (const storage of [() => null, () => { throw new DOMException("Blocked", "SecurityError"); }]) {
      const store = createStore(storage);
      store.set("rows");
      assert.equal(store.getSnapshot(), "rows");
    }
  });

  it("always returns the default server snapshot, including after a session choice", () => {
    const storage = new FakeStorage();
    storage.setItem(key, "rows");
    const store = createStore(() => storage);
    assert.equal(store.getSnapshot(), "rows");
    assert.equal(store.getServerSnapshot(), "cards");
    storage.blockedWrite = true;
    store.set("rows");
    assert.equal(store.getServerSnapshot(), "cards");
  });

  it("returns a stable primitive across repeated snapshots", () => {
    const storage = new FakeStorage();
    const store = createStore(() => storage);
    for (const view of ["cards", "rows"] as const) {
      storage.setItem(key, view);
      assert.equal(typeof store.getSnapshot(), "string");
      assert.ok(Object.is(store.getSnapshot(), store.getSnapshot()));
    }
  });

  it("notifies each subscriber once for this key or clear, ignores other keys, and removes listeners", () => {
    const previousWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
    const target = new EventTarget();
    Object.defineProperty(globalThis, "window", { configurable: true, value: target });
    try {
      const storage = new FakeStorage();
      const store = createStore(() => storage);
      const snapshots: string[] = [];
      let otherCalls = 0;
      const unsubscribe = store.subscribe(() => snapshots.push(store.getSnapshot()));
      const unsubscribeOther = store.subscribe(() => { otherCalls += 1; });
      const dispatch = (eventKey: string | null) => target.dispatchEvent(Object.assign(new Event("storage"), { key: eventKey }));
      storage.setItem(key, "rows");
      dispatch("another-view");
      assert.deepEqual(snapshots, []);
      assert.equal(otherCalls, 0);
      dispatch(key);
      assert.deepEqual(snapshots, ["rows"]);
      assert.equal(otherCalls, 1);
      storage.clear();
      dispatch(null);
      assert.deepEqual(snapshots, ["rows", "cards"]);
      assert.equal(otherCalls, 2);
      unsubscribe();
      unsubscribeOther();
      dispatch(key);
      assert.deepEqual(snapshots, ["rows", "cards"]);
      assert.equal(otherCalls, 2);
    } finally {
      if (previousWindow) Object.defineProperty(globalThis, "window", previousWindow);
      else Reflect.deleteProperty(globalThis, "window");
    }
  });
});

describe("saved view component wiring", () => {
  for (const [file, store, deferredView] of [
    ["AccountsWorkspace", "lookStore", /requestAnimationFrame|cancelAnimationFrame|setLook/],
    ["PlaybookList", "viewStore", /setViewState|setTimeout\([\s\S]*?, 0\)/],
  ] as const) {
    it(`${file} reads the store with a server snapshot and has no deferred view restore`, () => {
      const source = readFileSync(new URL(`../components/app/${file}.tsx`, import.meta.url), "utf8");
      assert.match(source, new RegExp(`useSyncExternalStore\\(${store}\\.subscribe, ${store}\\.getSnapshot, ${store}\\.getServerSnapshot\\)`));
      assert.match(source, new RegExp(`${store}\\.set\\(`));
      assert.doesNotMatch(source, deferredView);
    });
  }
});
