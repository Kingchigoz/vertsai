import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import * as shots from "../lib/trading/screenshots.ts";

type Element = { type: string | ((props: Record<string, unknown>) => Element); props: Record<string, unknown> };
function children(element: Element): Element[] {
  const found: Element[] = [element];
  for (const child of [element.props.children].flat(Infinity)) {
    if (child && typeof child === "object" && "type" in child) found.push(...children(child as Element));
  }
  return found;
}

/** Runs the actual effect/event handlers with deterministic hooks and native-dialog seam. */
function viewerHarness() {
  const effects: Array<() => (() => void) | void> = [];
  const states: unknown[] = [];
  const refs: Array<{ current: unknown }> = [];
  let cursor = 0;
  let refCursor = 0;
  const root = { style: { overflow: "auto" } };
  const body = { style: { overflow: "scroll" } };
  const jsx = (type: Element["type"], props: Record<string, unknown>) => ({ type, props });
  const react = {
    useRef: (current: unknown) => {
      const at = refCursor++;
      if (!refs[at]) refs[at] = { current };
      return refs[at];
    },
    useEffect: (effect: () => void) => effects.push(effect),
    useState: (initial: unknown) => {
      const at = cursor++;
      if (!(at in states)) states[at] = initial;
      return [states[at], (value: unknown) => { states[at] = typeof value === "function" ? value(states[at]) : value; }];
    },
  };
  const exports: Record<string, unknown> = {};
  const code = ts.transpileModule(readFileSync("components/app/media/ScreenshotViewer.tsx", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  runInNewContext(code, { exports, document: { documentElement: root, body }, HTMLElement: class {}, require: (name: string) => name === "react" ? react : { jsx, jsxs: jsx } });
  let previousRender: unknown;
  const render = (fn: (props: Record<string, unknown>) => Element, props: Record<string, unknown>) => {
    if (previousRender !== fn) refs.length = 0;
    previousRender = fn;
    cursor = refCursor = 0;
    effects.length = 0;
    return fn(props);
  };
  const viewer = exports.ScreenshotViewer as (props: Record<string, unknown>) => Element;
  return { effects, states, root, body, render, viewer, step: exports.screenshotStep as (index: number, by: number, total: number, wrap: boolean) => number };
}
const shot = { id: "s1", previewUrl: "https://signed/preview.webp", label: "Screenshot", width: 1000, height: 500 };

describe("shared native screenshot viewer", () => {
  it("supports bounded Trades navigation and historical Playbook wrapping", () => {
    const h = viewerHarness();
    assert.equal(h.step(0, -1, 3, false), 0);
    assert.equal(h.step(2, 1, 3, false), 2);
    assert.equal(h.step(0, -1, 3, true), 2);
    assert.equal(h.step(2, 1, 3, true), 0);
    for (const file of ["TradeScreenshots", "SetupScreenshotPreview"]) {
      const source = readFileSync(`components/app/${file}.tsx`, "utf8");
      assert.match(source, /<ScreenshotViewer/);
      assert.doesNotMatch(source, /<dialog|role="dialog"/);
    }
  });
  it("opens a labeled native modal, locks/restores scrolling and returns focus to opener or removed-opener fallback", () => {
    for (const connected of [true, false]) {
      const h = viewerHarness();
      const focused: string[] = [];
      const source = { isConnected: connected, focus: () => focused.push("opener") };
      const fallback = { isConnected: true, focus: () => focused.push("parent") };
      let closed = 0;
      const tree = h.viewer({ label: "Trade screenshot", shots: [shot], index: 0, onIndex: () => {}, onClose: () => { closed++; }, signOriginal: () => Promise.resolve(null), opener: { current: source }, fallback: { current: fallback } });
      assert.equal(tree.type, "dialog");
      assert.equal(tree.props["aria-label"], "Trade screenshot");
      const dialog = { open: false, showModal() { this.open = true; }, close() { this.open = false; (tree.props.onClose as () => void)(); } };
      (tree.props.ref as { current: unknown }).current = dialog;
      const cleanup = h.effects[0]()!;
      assert.equal(dialog.open, true);
      assert.equal(h.root.style.overflow, "hidden");
      assert.equal(h.body.style.overflow, "hidden");
      cleanup();
      assert.equal(closed, 0, "cleanup close does not invoke parent navigation");
      assert.equal(h.root.style.overflow, "auto");
      assert.equal(h.body.style.overflow, "scroll");
      assert.deepEqual(focused, [connected ? "opener" : "parent"]);
    }
  });
  it("ignores the queued cleanup close after Strict Mode reopens, then delivers a real user close", () => {
    const h = viewerHarness();
    let closed = 0;
    const queue: Array<() => void> = [];
    const tree = h.viewer({ label: "Screenshot", shots: [shot], index: 0, onIndex: () => {}, onClose: () => { closed++; }, signOriginal: () => Promise.resolve(null), opener: { current: null }, fallback: { current: null } });
    const dialog = { open: false, showModal() { this.open = true; }, close() { this.open = false; queue.push(tree.props.onClose as () => void); } };
    (tree.props.ref as { current: unknown }).current = dialog;
    const effect = h.effects[0];
    const firstCleanup = effect()!;
    firstCleanup();
    const secondCleanup = effect()!;
    assert.equal(dialog.open, true);
    queue.shift()!();
    assert.equal(closed, 0);
    assert.equal(dialog.open, true);
    assert.equal(h.root.style.overflow, "hidden");
    dialog.close();
    queue.shift()!();
    assert.equal(closed, 1);
    secondCleanup();
    assert.equal(h.root.style.overflow, "auto");
  });
  it("shares original signing across Strict Mode effect replay and applies the live subscription", async () => {
    const h = viewerHarness();
    let requests = 0;
    let resolve!: (url: string) => void;
    const pending = new Promise<string>((done) => { resolve = done; });
    const tree = h.viewer({ label: "Screenshot", shots: [shot], index: 0, onIndex: () => {}, onClose: () => {}, signOriginal: () => { requests++; return pending; }, opener: { current: null }, fallback: { current: null } });
    const child = children(tree).find((node) => typeof node.type === "function")!;
    h.render(child.type as (props: Record<string, unknown>) => Element, child.props);
    const effect = h.effects[0];
    effect()!();
    const cleanup = effect()!;
    assert.equal(requests, 1);
    resolve("https://signed/original.png");
    await Promise.resolve();
    assert.equal(h.states[0], "https://signed/original.png");
    cleanup();
  });
  it("shows preview immediately, requests only the selected original on mount, and exposes failed-original retry", async () => {
    const h = viewerHarness();
    let requests = 0;
    const signing = () => { requests++; return Promise.resolve(null); };
    const tree = h.viewer({ label: "Screenshot", shots: [shot], index: 0, onIndex: () => {}, onClose: () => {}, signOriginal: signing, opener: { current: null }, fallback: { current: null } });
    const child = children(tree).find((node) => typeof node.type === "function")!;
    const image = h.render(child.type as (props: Record<string, unknown>) => Element, child.props);
    assert.equal(requests, 0);
    const preview = children(image).find((node) => node.type === "img")!;
    assert.equal(preview.props.src, shot.previewUrl);
    h.effects[0]();
    assert.equal(requests, 1);
    await Promise.resolve();
    const failed = h.render(child.type as (props: Record<string, unknown>) => Element, child.props);
    const retry = children(failed).find((node) => node.type === "button" && node.props.children === "Retry original")!;
    assert.ok(retry);
    (retry.props.onClick as () => void)();
    h.render(child.type as (props: Record<string, unknown>) => Element, child.props);
    h.effects[0]();
    assert.equal(requests, 2);
  });
  it("discards an original-signing result after viewer unmount", async () => {
    const h = viewerHarness();
    let resolve!: (url: string) => void;
    const pending = new Promise<string>((done) => { resolve = done; });
    const tree = h.viewer({ label: "Screenshot", shots: [shot], index: 0, onIndex: () => {}, onClose: () => {}, signOriginal: () => pending, opener: { current: null }, fallback: { current: null } });
    const child = children(tree).find((node) => typeof node.type === "function")!;
    h.render(child.type as (props: Record<string, unknown>) => Element, child.props);
    const cleanup = h.effects[0]()!;
    cleanup();
    resolve("https://signed/original.png");
    await Promise.resolve();
    assert.equal(h.states[0], null);
  });
});

function repositoryHarness(count: number, owner = "owner") {
  const reads: Array<{ path: string; maximum: number; filter: unknown }> = [];
  const signed: Array<{ path: string; expires: number }> = [];
  const docs = new Map<string, Record<string, unknown>>();
  docs.set("users/owner/trades/trade", {});
  for (let index = 0; index < count; index++) {
    const id = `s${index}`;
    const prefix = `users/owner/trades/trade/screenshots/${id}`;
    docs.set(prefix, { status: "ready", storagePath: `${prefix}/original.png`, previewPath: index === 0 ? null : `${prefix}/preview.webp`, contentType: "image/png", byteSize: 1, width: 100, height: 50, originalFilename: null, position: index, createdAt: "2026-10-09T00:00:00.000Z" });
  }
  docs.set("users/owner/trades/trade/screenshots/pending", { status: "pending" });
  const snapshot = (path: string, data?: Record<string, unknown>) => ({ exists: !!data, id: path.split("/").at(-1), data: () => data });
  function collection(path: string, maximum = Infinity, filter?: [string, unknown]) {
    return { doc: (id: string) => doc(`${path}/${id}`), where: (field: string, _: string, value: unknown) => collection(path, maximum, [field, value]), limit: (size: number) => collection(path, size, filter), get: async () => {
      reads.push({ path, maximum, filter });
      const rows = [...docs.entries()].filter(([key, data]) => key.startsWith(`${path}/`) && !key.slice(path.length + 1).includes("/") && (!filter || data[filter[0]] === filter[1])).slice(0, maximum);
      return { size: rows.length, docs: rows.map(([key, data]) => snapshot(key, data)) };
    } };
  }
  function doc(path: string) { return { collection: (name: string) => collection(`${path}/${name}`), get: async () => snapshot(path, docs.get(path)) }; }
  const exports = {};
  const code = ts.transpileModule(readFileSync("lib/firestore/screenshots.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  runInNewContext(code, { exports, Date, console, require: (name: string) => {
    if (name === "@/lib/trading/screenshots") return shots;
    if (name === "@/lib/firestore/admin") return { getAdminDb: () => ({ collection }) };
    if (name === "@/lib/firestore/storage") return { getAdminBucket: () => ({ file: (path: string) => ({ getSignedUrl: async ({ expires }: { expires: number }) => { signed.push({ path, expires }); return [`https://signed/${path}`]; } }) }) };
    return {};
  } });
  return { api: exports as typeof import("../lib/firestore/screenshots.ts"), reads, signed, owner };
}

describe("Chart screenshot payload", () => {
  it("reads up to 21 ready records and signs previews only, with safe projection and finite expiry", async () => {
    const h = repositoryHarness(20);
    const before = Date.now();
    const views = await h.api.getScreenshotPreviews("owner", "trade");
    assert.equal(views.length, 20);
    assert.equal(h.reads[0].maximum, 21);
    assert.deepEqual(Array.from(h.reads[0].filter as unknown[]), ["status", "ready"]);
    assert.equal(h.signed.length, 19);
    assert.equal(views[0].previewUrl, null);
    assert.equal(views[0].previewExpiresAt, null);
    for (const record of views) assert.equal(Object.hasOwn(record, "storagePath"), false);
    for (const record of h.signed) { assert.match(record.path, /preview.webp$/); assert.ok(record.expires >= before && record.expires <= Date.now() + 600_000); }
  });
  it("fails on overflow instead of silently truncating or signing excess images", async () => {
    const h = repositoryHarness(22);
    await assert.rejects(h.api.getScreenshotPreviews("owner", "trade"), /limit exceeded/);
    assert.equal(h.reads[0].maximum, 21);
    assert.equal(h.signed.length, 0);
  });
  it("refuses foreign and hostile parents before reading or signing their gallery", async () => {
    const h = repositoryHarness(20);
    await assert.rejects(h.api.getScreenshotPreviews("intruder", "trade"), /not found/);
    await assert.rejects(h.api.getScreenshotPreviews("owner", "../trade"), /Unsafe/);
    assert.equal(h.reads.length, 0);
    assert.equal(h.signed.length, 0);
  });
});
