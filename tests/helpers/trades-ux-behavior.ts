import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve, relative } from "node:path";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { buildTrade, type Trade } from "../../lib/trading/trades.ts";
import { projectTradeRow, projectTradeBase, projectTradeOverview, projectTradeSetupLink } from "../../lib/trading/trades-presentation.ts";
import { parseTradesContext } from "../../lib/trades-navigation.ts";
import { emptyTradeEntry } from "../../lib/trading/trade-entry.ts";
import { testAccount } from "./import-firestore.ts";
import type { TradingAccount } from "../../lib/trading/accounts.ts";

type Props = Record<string, unknown>;
export interface Element { type: unknown; props: Props }
type Component = (props: Props) => Element;
const native = createRequire(import.meta.url);
const root = process.cwd();
export const elements = (tree: unknown): Element[] => {
  if (!tree || typeof tree !== "object" || !("props" in tree)) return [];
  const element = tree as Element;
  return [element, ...[element.props.children].flat(Infinity).flatMap(elements)];
};
const jsx = (type: unknown, props: Props): Element => ({ type, props });
const stub = (props: Props) => jsx("div", props);
const call = (value: unknown, ...args: unknown[]) => (value as (...args: unknown[]) => unknown)(...args);
function load(file: string, mocks: Record<string, unknown> = {}, cache = new Map<string, Props>()): Props {
  const path = [resolve(root, file), resolve(root, file) + ".tsx", resolve(root, file) + ".ts"].find(existsSync);
  assert.ok(path, file);
  const local = relative(root, path);
  assert.ok(/^(components\/(app|ui|layout)\/|app\/app\/trades\/|lib\/)/.test(local), `Unexpected UX source ${local}`);
  if (cache.has(path)) return cache.get(path)!;
  const exports: Props = {}; cache.set(path, exports);
  const code = ts.transpileModule(readFileSync(path, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
  runInNewContext(code, { exports, console, Intl, Date, URLSearchParams, TextEncoder, document: mocks.document, HTMLElement: class {}, require(id: string) {
    if (Object.hasOwn(mocks, id)) return mocks[id];
    if (id === "next/navigation") return { useRouter: () => ({ refresh: () => { throw Error("Unexpected route refresh"); } }), redirect: () => { throw Error("Unexpected redirect"); } };
    if (id === "next/link") return { __esModule: true, default: ({ children, ...props }: Props) => native("react").createElement("a", props, children) };
    if (id.startsWith("@/")) return load(id.slice(2), mocks, cache);
    if (id.startsWith(".")) return load(resolve(dirname(path), id), mocks, cache);
    assert.ok(["react", "react/jsx-runtime", "lucide-react"].includes(id), `Unexpected UX package ${id}`);
    return native(id);
  } }, { filename: path });
  return exports;
}
export function renderComponent(file: string, name: string, props: Props): string {
  return native("react-dom/server").renderToStaticMarkup(native("react").createElement(load(file)[name], props));
}
const account: TradingAccount = { ...testAccount, id: "account", name: "Owned", category: "cash", capitalKind: "cash", markets: ["stocks"], status: "active" };
const built = buildTrade({ accountId: account.id, market: "stocks", symbol: "ABC", instrument: { market: "stocks", settlementCurrency: "USD" }, executions: [
  { sequence: 0, side: "buy", quantity: "1", price: "10", at: "2026-10-08T12:00:00.000Z", feeMinor: 0, externalId: null, fingerprint: null },
  { sequence: 1, side: "sell", quantity: "1", price: "11", at: "2026-10-08T13:00:00.000Z", feeMinor: 0, externalId: null, fingerprint: null },
] }, account);
assert.ok(built.ok);
export const linked = { setupId: "setup_a", revision: 2, associatedAt: "2026-10-08T12:00:00.000Z" };
export const trade: Trade = { ...built.trade, id: "trade_a", setup: linked };
const context = parseTradesContext({ account: account.id }).context;
export const row = projectTradeRow(trade, account, context, "Frozen name");
export const base = projectTradeBase(trade, row, "overview", "/app/trades?account=account", { state: "matched", previousId: null, nextId: null });
export function overviewHtml(current: Parameters<typeof projectTradeSetupLink>[2], frozen: Parameters<typeof projectTradeSetupLink>[1] = { name: "Frozen name" }, assigned = true): string {
  const source = assigned ? trade : { ...trade, setup: null };
  const projectedRow = projectTradeRow(source, account, context, frozen?.name ?? null);
  const view = projectTradeOverview(source, projectedRow, account, base.tabHrefs.overview, projectTradeSetupLink(source.setup, frozen, current));
  return renderComponent("components/app/trades/TradeOverview.tsx", "TradeOverview", { view });
}

export function hookHarness(file: string) {
  let stateAt = 0, refAt = 0;
  const states: unknown[] = [], refs: { current: unknown }[] = [], effects: (() => void | (() => void))[] = [];
  const document = { documentElement: { style: { overflow: "auto" } }, body: { style: { overflow: "scroll" } } };
  const react = { useRef(value: unknown) { const at = refAt++; return refs[at] ?? (refs[at] = { current: value }); }, useState(value: unknown) { const at = stateAt++; if (!(at in states)) states[at] = value; return [states[at], (next: unknown) => { states[at] = typeof next === "function" ? next(states[at]) : next; }]; }, useEffect(effect: () => void | (() => void)) { effects.push(effect); }, useCallback: (fn: unknown) => fn };
  const exports = load(file, { react, "react/jsx-runtime": { jsx, jsxs: jsx, Fragment: "fragment" }, document });
  return { exports, effects, refs, states, document, render(fn: unknown, props: Props): Element { stateAt = refAt = 0; effects.length = 0; return (fn as Component)(props); } };
}
export const shots = [
  { id: "s1", previewUrl: "https://preview/1", width: 1200, height: 600, label: "First" },
  { id: "s2", previewUrl: "https://preview/2", width: 600, height: 1200, label: "Second" },
];
export async function assertPlaybookActivation() {
  const h = hookHarness("components/app/SetupScreenshotPreview.tsx");
  const signed: unknown[][] = [];
  const props = { setupId: "owned-setup", setupName: "My setup", shots, signOriginal: async (...args: unknown[]) => { signed.push(args); return "https://original"; } };
  const initial = h.render(h.exports.SetupScreenshotPreview, props);
  assert.equal(elements(initial).filter(e => typeof e.type === "function" && (e.type as { name: string }).name === "ScreenshotViewer").length, 0);
  assert.deepEqual(signed, []);
  const buttons = elements(initial).filter(e => e.type === "button");
  assert.equal(buttons.length, 2);
  const opener = { focus() {} };
  call(buttons[1].props.onClick, { currentTarget: opener });
  const opened = h.render(h.exports.SetupScreenshotPreview, props);
  const viewer = elements(opened).find(e => typeof e.type === "function" && (e.type as { name: string }).name === "ScreenshotViewer")!;
  assert.equal(viewer.props.index, 1);
  assert.equal((viewer.props.opener as { current: unknown }).current, opener);
  assert.equal(viewer.props.wrapNavigation, true);
  assert.deepEqual(signed, [], "opening only mounts the viewer; original demand belongs to its effect");
  await call(viewer.props.signOriginal, shots[1].id);
  assert.deepEqual(signed, [["owned-setup", "s2"]]);
  call(viewer.props.onClose);
  assert.equal(elements(h.render(h.exports.SetupScreenshotPreview, props)).filter(e => typeof e.type === "function" && (e.type as { name: string }).name === "ScreenshotViewer").length, 0);
}
export function assertViewerDismissal() {
  const h = hookHarness("components/app/media/ScreenshotViewer.tsx"); let closed = 0;
  const tree = h.render(h.exports.ScreenshotViewer, { label: "Setup screenshot", shots, index: 0, onIndex() {}, onClose() { closed++; }, signOriginal: async () => null, opener: { current: null }, fallback: { current: null } });
  let nativeCloses = 0;
  const dialog = { close() { nativeCloses++; call(tree.props.onClose); } };
  (tree.props.ref as { current: unknown }).current = dialog;
  const close = elements(tree).find(e => e.type === "button" && [e.props.children].flat().includes("Close"))!;
  call(close.props.onClick); assert.equal(nativeCloses, 1); assert.equal(closed, 1);
  call(tree.props.onClick, { target: {}, currentTarget: dialog }); assert.equal(nativeCloses, 1);
  call(tree.props.onClick, { target: dialog, currentTarget: dialog }); assert.equal(nativeCloses, 2); assert.equal(closed, 2);
  assert.equal(tree.type, "dialog"); assert.equal(tree.props.onCancel, undefined, "native Escape is not prevented");
}
export function assertViewerFocus() {
  for (const connected of [true, false]) {
    const h = hookHarness("components/app/media/ScreenshotViewer.tsx"); const focused: string[] = [];
    const opener = { isConnected: connected, focus: () => focused.push("opener") }, fallback = { isConnected: true, focus: () => focused.push("fallback") };
    const tree = h.render(h.exports.ScreenshotViewer, { label: "Setup screenshot", shots, index: 0, onIndex() {}, onClose() {}, signOriginal: async () => null, opener: { current: opener }, fallback: { current: fallback } });
    const dialog = { open: false, showModal() { this.open = true; }, close() { this.open = false; call(tree.props.onClose); } };
    (tree.props.ref as { current: unknown }).current = dialog;
    const cleanup = h.effects[0]()!;
    assert.equal(dialog.open, true); assert.equal(tree.props["aria-label"], "Setup screenshot");
    assert.equal(h.document.documentElement.style.overflow, "hidden");
    cleanup(); assert.equal(dialog.open, false);
    assert.equal(h.document.documentElement.style.overflow, "auto"); assert.equal(h.document.body.style.overflow, "scroll");
    assert.deepEqual(focused, [connected ? "opener" : "fallback"]);
  }
}
export function assertViewerFit() {
  const h = hookHarness("components/app/media/ScreenshotViewer.tsx");
  const tree = h.render(h.exports.ScreenshotViewer, { label: "Screenshot", shots, index: 0, onIndex() {}, onClose() {}, signOriginal: async () => null, opener: { current: null }, fallback: { current: null } });
  const child = elements(tree).find(e => typeof e.type === "function")!;
  const image = elements(h.render(child.type, child.props)).find(e => e.type === "img" && !e.props["aria-hidden"])!;
  assert.equal(image.props.src, shots[0].previewUrl); assert.equal(image.props.width, 1200); assert.equal(image.props.height, 600);
  assert.deepEqual({ ...(image.props.style as Props) }, { width: "auto", height: "auto", maxWidth: "100%", maxHeight: "100%", objectFit: "contain", aspectRatio: "1200 / 600" });
}

interface RouteOptions { tab?: string; show?: boolean; hasSetup?: boolean; user?: string; malformed?: boolean; failure?: unknown; review?: unknown; setupFailure?: unknown }
export async function detailRoute(options: RouteOptions = {}) {
  const reads: { kind: string; uid: string; id: string; revision?: number }[] = [];
  const source = readFileSync("app/app/trades/[tradeId]/page.tsx", "utf8");
  const mocks: Record<string, unknown> = { "react/jsx-runtime": { jsx, jsxs: jsx, Fragment: "fragment" } };
  for (const match of source.matchAll(/from "([^\"]+)"/g)) {
    if (match[1].startsWith("@/components/") && match[1] !== "@/components/app/trades/trades-ui" && match[1] !== "@/components/ui/Button") {
      mocks[match[1]] = new Proxy({}, { get: (_target, name) => name === "__esModule" ? false : stub });
    }
  }
  class MalformedReviewError extends Error {}
  class MalformedTradeError extends Error {}
  class TradesQueryUnavailable extends Error {}
  const ownedTrade = options.hasSetup === false ? { ...trade, setup: null } : trade;
  const uid = options.user ?? "owner";
  const record = (kind: string, owner: string, id: string, revision?: number) => reads.push({ kind, uid: owner, id, ...(revision === undefined ? {} : { revision }) });
  mocks["@/lib/auth/session"] = { getSessionUser: async () => ({ uid }), getRequestSessionUser: async () => ({ uid }) };
  mocks["next/navigation"] = { redirect: () => { throw Error("Unexpected redirect"); }, notFound: () => { throw Error("Unexpected notFound"); } };
  mocks["@/lib/firestore/trades"] = { MalformedTradeError, getTrade: async (owner: string, id: string) => { record("trade", owner, id); return ownedTrade; } };
  mocks["@/lib/firestore/accounts"] = { getAccount: async (owner: string, id: string) => { record("account", owner, id); return account; } };
  mocks["@/lib/firestore/setups"] = {
    getSetupRevision: async (owner: string, id: string, revision: number) => { record("frozen", owner, id, revision); if (options.setupFailure) throw options.setupFailure; return { name: "Frozen name" }; },
    getSetup: async (owner: string, id: string) => { record("current", owner, id); if (options.setupFailure) throw options.setupFailure; return { id, status: "active", revision: 3 }; },
  };
  mocks["@/lib/firestore/reviews"] = { MalformedReviewError, getReview: async (owner: string, id: string) => { record("review", owner, id); if (options.malformed) throw new MalformedReviewError("Corrupt review"); if (options.failure) throw options.failure; return options.review ?? null; } };
  mocks["@/lib/firestore/trades-view"] = { TradesQueryUnavailable, validateTradeOrigin: async () => null, tradeNeighbours: async () => ({ state: "matched", previousId: null, nextId: null }) };
  mocks["@/lib/firestore/trade-journals"] = {};
  mocks["@/lib/firestore/screenshots"] = {};
  mocks["@/lib/firestore/import-financial-groups"] = {};
  mocks["@/lib/firestore/import-enrichment-readers"] = {};
  mocks["@/app/app/trades/actions"] = new Proxy({}, { get: () => () => { throw Error("Unexpected mutation port"); } });
  mocks["@/components/app/workspace-theme"] = { workspaceTheme: async () => "dark" };
  const tree = await call(load("app/app/trades/[tradeId]/page.tsx", mocks).default, { params: Promise.resolve({ tradeId: trade.id }), searchParams: Promise.resolve({ tab: options.tab ?? "overview", ...(options.show === false ? {} : { legacy: "1" }) }) });
  assert.equal(reads.filter(r => r.kind === "review").length, 0, "base render never reads legacy review eagerly");
  const legacy = elements(tree).find(e => typeof e.type === "function" && (e.type as { name: string }).name === "Legacy");
  assert.equal(legacy,undefined,"legacy=1 cannot mount retired note/review UI");
  assert.equal(elements(tree).some(e=>["TradeNoteCard","TradeReview"].includes(typeof e.type==="function"?(e.type as {name:string}).name:"")),false);
  assert.ok(reads.every(r=>r.uid===uid));
  return {tree,reads,reviewProps:null};
}
export async function assertSetupRouteReads() {
  for (const uid of ["owner", "other-session"]) for (const tab of ["overview", "chart", "fills", "journal"]) {
    const result = await detailRoute({ user: uid, tab, show: false });
    assert.ok(result.reads.every(r => r.uid === uid));
    assert.deepEqual(result.reads.filter(r => r.kind === "frozen"), [{ kind: "frozen", uid, id: linked.setupId, revision: linked.revision }]);
    assert.deepEqual(result.reads.filter(r => r.kind === "current"), tab === "overview" ? [{ kind: "current", uid, id: linked.setupId }] : []);
  }
  const absent = await detailRoute({ hasSetup: false, show: false });
  assert.deepEqual(absent.reads.filter(r => ["frozen", "current"].includes(r.kind)), []);
  const failure = Error("Owned setup read failed");
  await assert.rejects(detailRoute({ setupFailure: failure }), error => error === failure);
}
export async function assertFrozenListJoin(missingFrozen = false, failure?: unknown) {
  const uid = "session-owner", reads: unknown[][] = [];
  const pageTrades = [trade, { ...trade, id: "trade_b" }, { ...trade, id: "trade_c", setup: { ...linked, revision: 3 } }, { ...trade, id: "trade_d", setup: null }];
  const source = readFileSync("app/app/trades/page.tsx", "utf8");
  const mocks: Record<string, unknown> = { "react/jsx-runtime": { jsx, jsxs: jsx, Fragment: "fragment" } };
  for (const match of source.matchAll(/from "([^\"]+)"/g)) if (match[1].startsWith("@/components/")) mocks[match[1]] = new Proxy({}, { get: (_target, name) => name === "__esModule" ? false : stub });
  mocks["@/components/app/workspace-theme"] = { workspaceTheme: async () => "dark" };
  mocks["@/lib/auth/session"] = { getSessionUser: async () => ({ uid }), getRequestSessionUser: async () => ({ uid }) };
  mocks["@/lib/presence-server"] = { presenceTag: () => "fixture" };
  mocks["@/app/app/trades/actions"] = { deleteTradesAction: () => { throw Error("Unexpected delete"); } };
  mocks["@/lib/firestore/accounts"] = { listAccounts: async (owner: string) => { assert.equal(owner, uid); return [account]; } };
  mocks["@/lib/firestore/setups"] = { getSetupRevision: async (owner: string, id: string, revision: number) => { reads.push([owner, id, revision]); if (failure) throw failure; return missingFrozen ? null : { name: revision === 2 ? "Original frozen" : "Later frozen" }; } };
  class TradesQueryUnavailable extends Error {}
  mocks["@/lib/firestore/trades-view"] = { TradesQueryUnavailable, validateTradesContext: async (_uid: string, value: unknown) => value, countTradesView: async () => ({ state: "known", total: 4 }), listTradesView: async (owner: string, value: unknown) => { assert.equal(owner, uid); return { trades: pageTrades, context: value, previousHref: null, nextHref: null, cursorReset: false }; } };
  const tree = await call(load("app/app/trades/page.tsx", mocks).default, { searchParams: Promise.resolve({ view: "closed" }) });
  const results = elements(tree).find(e => typeof e.type === "function" && (e.type as { name: string }).name === "Results")!;
  assert.ok(results);
  const rendered = await call(results.type, results.props);
  const controller = elements(rendered).find(e => Object.hasOwn(e.props, "page"))!;
  assert.ok(controller);
  const rows = (controller.props.page as { rows: typeof row[] }).rows;
  assert.deepEqual(reads, [[uid, linked.setupId, 2], [uid, linked.setupId, 3]]);
  assert.deepEqual([...rows].map(r => r.setup ? { ...r.setup } : null), [{ revision: 2, name: missingFrozen ? "Setup revision unavailable" : "Original frozen" }, { revision: 2, name: missingFrozen ? "Setup revision unavailable" : "Original frozen" }, { revision: 3, name: missingFrozen ? "Setup revision unavailable" : "Later frozen" }, null]);
  if (missingFrozen) {
    const props = { ...activeListTree().props, page: controller.props.page };
    const html = renderComponent("components/app/trades/TradesList.tsx", "TradesListView", props);
    assert.match(html, /Setup revision unavailable/);
    assert.match(html, /No setup/);
    assert.doesNotMatch(html, /Original frozen|Later frozen|Today's name/);
  }
}
export function activeListTree() {
  const h = hookHarness("components/app/trades/TradesList.tsx");
  const events: unknown[][] = [];
  const props = { containerRef: { current: null }, page: { rows: [row], context: { ...context, view: "closed" }, canonicalHref: "/app/trades?view=closed", previousHref: null, nextHref: null, cursorReset: false }, accounts: [{ id: account.id, name: account.name }], pending: false, actionPending: false, message: null, selected: new Set(), onToggle: (...args: unknown[]) => events.push(["toggle", ...args]), onSelectPage: () => events.push(["all"]), onClearSelection() {}, onDelete: () => events.push(["delete"]), onApplyFilters() {}, onNavigate() {}, onLinkClick: (...args: unknown[]) => events.push(["link", ...args]), onRowClick: (...args: unknown[]) => events.push(["row", ...args]) };
  return { tree: h.render(h.exports.TradesListView, props), events, props, h };
}
export function assertActiveSetupLayout() {
  const { tree } = activeListTree();
  const header = elements(tree).find(e => (e.props.column as { key?: string } | undefined)?.key === "setup")!;
  assert.ok(header);
  const setupHeader = call(header.type, header.props) as Element;
  assert.ok(setupHeader);
  assert.match(String(setupHeader.props.className), /hidden 2xl:table-cell/);
  const frozen = elements(tree).find(e => e.type === "span" && e.props.title === "Frozen name")!;
  assert.ok(frozen); assert.equal(frozen.props.children, "Frozen name");
  const setupCell = elements(tree).find(e => e.type === "td" && elements(e).includes(frozen))!;
  assert.ok(setupCell);
  assert.match(String(setupCell.props.className), /hidden 2xl:table-cell/);
  const narrowLabel = elements(tree).find(e => e.type === "span" && e.props.className === "2xl:hidden" && [e.props.children].flat().includes("Frozen name"))!;
  assert.ok(narrowLabel);
  const rendered = native("react-dom/server").renderToStaticMarkup(native("react").createElement(load("components/app/trades/TradesList.tsx").TradesListView, activeListTree().props));
  assert.match(rendered, /Frozen name/);
  assert.doesNotMatch(rendered, /href="\/app\/playbook\//);
}
export function assertActiveListInteraction() {
  const { tree, events, props, h } = activeListTree();
  const rowNode = elements(tree).find(e => e.type === "tr" && e.props["data-trade-id"] === row.id)!;
  assert.ok(rowNode); const click = { target: "fixture" }; call(rowNode.props.onClick, click);
  assert.deepEqual(events[0], ["row", click, row]);
  const selection = elements(rowNode).find(e => typeof e.props.onChange === "function")!;
  assert.ok(selection); call(selection.props.onChange, { target: { checked: true } });
  assert.deepEqual(events.at(-1), ["toggle", row.id, true]);
  const selectedTree = h.render(h.exports.TradesListView, { ...props, selected: new Set([row.id]) });
  const deletion = elements(selectedTree).find(e => e.props.children === "Delete selected")!;
  assert.ok(deletion); call(deletion.props.onClick); assert.deepEqual(events.at(-1), ["delete"]);
}
export function assertHeaderEdit() {
  const h = hookHarness("components/app/trades/TradeDetail.tsx"); const calls: unknown[][] = [];
  const identity = { ...row, accountName: row.account.name, currency: row.account.currency, capitalKind: row.account.capitalKind, timezone: row.account.timezone, setupName: row.setup?.name, result: row.net, resultLabel: row.resultLabel };
  const tree = h.render(h.exports.TradeDetailShell, { base, tab: "overview", identity, pending: false, onNavigate: (...args: unknown[]) => calls.push(args), children: null });
  const edit = elements(tree).find(e => e.props.href === base.editHref)!;
  assert.ok(edit); assert.match(String(edit.props.className), /inline-flex/);
  assert.equal(edit.props.prefetch, false);
  const event = {}; call(edit.props.onClick, event);
  assert.deepEqual(calls, [[event, base.editHref]]);
  const url = new URL(base.editHref, "https://example.test");
  assert.equal(url.searchParams.get("tab"), "overview"); assert.equal(url.searchParams.get("returnTo"), base.returnHref);
}

export function assertRetiredTradeFormProse() {
  for(const mode of ["create","edit"] as const) {
    const initial={...emptyTradeEntry(account.id,"stocks","USD"),symbol:"ABC",notes:"Old note",reflection:"Old reflection"};
    const html=renderComponent("components/app/TradeForm.tsx","TradeForm",{mode,initial,accounts:[account],setups:[],action:async()=>{throw Error("Unexpected action");},cancelHref:"/app/trades",submitLabel:"Save trade",...(mode==="create"?{createRequestId:"11111111-1111-4111-8111-111111111111"}:{revision:trade.revision})});
    assert.match(html,/<form/);assert.match(html,/name="symbol"/);assert.match(html,/name="fees"/);
    assert.doesNotMatch(html,/name="(?:notes|reflection)"|<textarea|Old note|Old reflection|Costs and notes/);
    assert.match(html,/name="(?:createRequestId|revision)"/);
  }
}
