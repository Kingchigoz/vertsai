import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import * as symbols from "../lib/trading/tradingview-symbols.ts";
import { elements, hookHarness, renderComponent } from "./helpers/trades-ux-behavior.ts";
import type { Instrument } from "../lib/trading/instruments.ts";

const resolve = (symbol: string, currency = "USD") => symbols.resolveTradingViewSymbol({ symbol, instrument: { market: "stocks", settlementCurrency: currency } });

const instrumentFor = (market: Instrument["market"], currency: string): Instrument => {
  switch (market) {
    case "stocks": return { market, settlementCurrency: currency };
    case "options": return { market, settlementCurrency: currency, underlying: "DIFFERENT", right: "put", strike: "10", expiry: "2026-12-18", multiplier: "100" };
    case "futures": return { market, settlementCurrency: currency, root: "DIFFERENT", contractMonth: "2026-12", tickSize: "0.25", tickValue: "12.5" };
    case "cfds": return { market, settlementCurrency: currency, underlyingKind: "index", underlyingSymbol: "DIFFERENT", contractSize: "1" };
    case "forex": return { market, base: "EUR", quote: currency, lotSize: "100000", pipSize: "0.0001" };
    case "crypto": return { market, base: "BTC", quote: currency, settlement: "spot" };
  }
};

describe("initial raw trade symbol and unrestricted TradingView search", () => {
  it("requests the trade's exact raw symbol across every market and currency without prefixes or substitutions", () => {
    for (const market of ["stocks", "options", "futures", "cfds", "forex", "crypto"] as const) for (const currency of ["USD", "CAD", "EUR"]) for (const symbol of ["AAPL", "UNKNOWN", "NASDAQ:AAPL", "ESZ2026", "EURUSD", "BINANCE:BTCUSDT", "aapl"]) {
      const request = symbols.resolveTradingViewSymbol({ symbol, instrument: instrumentFor(market, currency) });
      assert.deepEqual(request, { symbol });
      assert.equal(symbols.tradingViewWidgetConfig(request, "dark").symbol, symbol);
    }
  });
  it("the actual Chart panel mounts for every market and noncatalog symbol and labels only the initial request", () => {
    for (const market of ["stocks", "options", "futures", "cfds", "forex", "crypto"] as const) for (const symbol of ["NOT-IN-CATALOG", "CAD:PRIVATE", "ESZ2026", "EURUSD"]) {
      const request = symbols.resolveTradingViewSymbol({ symbol, instrument: instrumentFor(market, "CAD") });
      const html = renderComponent("components/app/trades/TradeChartPanel.tsx", "TradeChartPanel", { resolution: request, symbol, theme: "dark", openedAt: "2026-10-08T12:00:00Z", closedAt: null, timezone: "UTC", screenshots: "Trader evidence" });
      assert.match(html, /aria-label="TradingView chart"/);
      assert.ok(html.includes(`Opens on ${symbol}.`));
      assert.match(html, /search any symbol or market/);
      assert.match(html, /market data is separate from your trade record/);
      assert.ok(html.includes(symbols.tradingViewHref(symbol).replaceAll("&", "&amp;")));
      assert.match(html, /Loading TradingView chart/);
      assert.match(html, /Screenshots/); assert.match(html, /Trader evidence/);
      assert.doesNotMatch(html, /No verified|listing unavailable|unresolved|NASDAQ:|DIFFERENT|The chart did not load/);
    }
  });
  it("allows only symbol/settings across the widget boundary, with UTC,candles,theme and free toolbar searches", () => {
    for (const theme of ["dark", "light"] as const) {
      const config = symbols.tradingViewWidgetConfig(resolve("UNKNOWN", "CAD"), theme);
      assert.deepEqual(config, { autosize: true, symbol: "UNKNOWN", interval: "D", timezone: "Etc/UTC", theme, style: "1", locale: "en", allow_symbol_change: true, save_image: false, hide_side_toolbar: false, support_host: "https://www.tradingview.com" });
      for (const privateField of ["tradeId", "accountId", "uid", "journal", "notes", "executions", "currency", "capitalKind", "instrument"]) assert.equal(Object.hasOwn(config, privateField), false);
    }
  });
  it("encodes exact external-link requests and safely embeds symbols without script or URL parameter injection", () => {
    for (const symbol of ["__proto__", "<script>", "AAPL?symbol=IBM", "</script><script>alert(1)</script>"]) {
      assert.deepEqual(resolve(symbol), { symbol });
      const url = new URL(symbols.tradingViewHref(symbol));
      assert.equal(url.origin, "https://www.tradingview.com");
      assert.deepEqual([...url.searchParams], [["symbol", symbol]]);
      const h = widgetHarness();
      const dispose = h.mount(h.host, symbols.tradingViewWidgetConfig(resolve(symbol), "dark"), () => {});
      assert.doesNotMatch(h.frames[0].srcdoc, /<script>alert\(1\)<\/script>/);
      dispose();
    }
  });
});

function generatedUrl(config: NonNullable<ReturnType<typeof symbols.tradingViewWidgetConfig>>) {
  const settings = Object.fromEntries(Object.entries(config).filter(([key]) => key !== "locale"));
  return `https://www.tradingview-widget.com/embed-widget/advanced-chart/?locale=en#${encodeURIComponent(JSON.stringify({ ...settings, width: "100%", height: "100%", utm_source: "", utm_medium: "widget_new", utm_campaign: "advanced-chart", "page-uri": "__NHTTP__" }))}`;
}

function widgetHarness(hooks: Record<string, unknown> = {}) {
  const frames: Array<{ contentWindow: object; srcdoc: string; src?: string; removed: boolean; events: Map<string, () => void>; attrs: Map<string, string>; style: { cssText: string }; title?: string; addEventListener: (event: string, callback: () => void) => void; remove: () => void }> = [];
  const listeners = new Set<(event: unknown) => void>();
  const timers = new Map<number, () => void>();
  let clock = 0;
  const host = { appendChild: (frame: typeof frames[number]) => frames.push(frame) };
  const window = {
    setTimeout: (callback: () => void) => { timers.set(++clock, callback); return clock; },
    clearTimeout: (id: number) => timers.delete(id),
    addEventListener: (_: string, callback: (event: unknown) => void) => listeners.add(callback),
    removeEventListener: (_: string, callback: (event: unknown) => void) => listeners.delete(callback),
  };
  const document = { createElement: () => {
    const frame = { contentWindow: {}, srcdoc: "", removed: false, events: new Map<string, () => void>(), attrs: new Map<string, string>(), style: { cssText: "" }, addEventListener: (event: string, callback: () => void) => frame.events.set(event, callback), remove: () => { frame.removed = true; }, setAttribute: (name: string, value: string) => frame.attrs.set(name, value) };
    return frame;
  } };
  const exports: Record<string, unknown> = {};
  const code = ts.transpileModule(readFileSync("components/app/trades/TradingViewChart.tsx", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  runInNewContext(code, { exports, document, window, URL, crypto: { randomUUID: () => "test-token" }, require: (name: string) => name.includes("tradingview-symbols") ? symbols : name === "react" ? hooks : name === "react/jsx-runtime" ? { jsx: (type: unknown, props: Record<string, unknown>, key?: string) => ({ type, props, key }), jsxs: (type: unknown, props: Record<string, unknown>, key?: string) => ({ type, props, key }) } : {} });
  const mount = exports.mountTradingViewWidget as (host: unknown, config: unknown, onState: (value: string) => void) => () => void;
  const send = (source: object, state: string, token = "test-token", url?: string) => { for (const listener of listeners) listener({ source, data: { type: "vertsai-tradingview", state, token, url } }); };
  return { exports, frames, listeners, timers, mount, host, send, validate: exports.validateGeneratedTradingViewUrl as (url: unknown, config: unknown) => string | null };
}

describe("hosted widget lifecycle", () => {
  it("creates assets only on mount and isolates URL override while keeping official attribution", () => {
    const h = widgetHarness();
    assert.equal(h.frames.length, 0);
    const dispose = h.mount(h.host, symbols.tradingViewWidgetConfig(resolve("IBM"), "dark"), () => {});
    const frame = h.frames[0];
    assert.match(frame.srcdoc, /s3\.tradingview\.com\/external-embedding\/embed-widget-advanced-chart\.js/);
    assert.match(frame.srcdoc, /IBM/);
    assert.match(frame.srcdoc, /tradingview-widget-copyright/);
    assert.doesNotMatch(frame.srcdoc, /tvwidgetsymbol|tradeId|journal/);
    assert.equal(frame.attrs.get("sandbox")?.includes("allow-same-origin"), false);
    dispose();
  });
  it("validates frame source/token, reports shell embedding, and cleans listeners/timers/windows", () => {
    const h = widgetHarness();
    const states: string[] = [];
    const config = symbols.tradingViewWidgetConfig(resolve("AAPL"), "dark")!;
    const dispose = h.mount(h.host, config, (state) => states.push(state));
    h.send({}, "configured", "test-token", generatedUrl(config));
    h.send(h.frames[0].contentWindow, "configured", "hostile", generatedUrl(config));
    assert.deepEqual(states, []);
    h.send(h.frames[0].contentWindow, "configured", "test-token", generatedUrl(config));
    assert.equal(h.frames.length, 2);
    assert.equal(h.frames[0].removed, true);
    assert.equal(h.frames[1].src, generatedUrl(config));
    assert.equal(h.frames[1].attrs.get("sandbox")?.includes("allow-same-origin"), true);
    assert.equal(h.frames[1].srcdoc, "");
    assert.deepEqual(states, [], "frame creation is not evidence of data delivery");
    h.frames[1].events.get("load")!();
    assert.deepEqual(states, ["embedded"]);
    assert.equal(h.timers.size, 0);
    dispose();
    assert.equal(h.listeners.size, 0);
    assert.equal(h.frames[0].removed, true);
    assert.equal(h.frames[1].removed, true);
    h.send(h.frames[0].contentWindow, "failed");
    assert.deepEqual(states, ["embedded"]);
  });
  it("rejects malformed URLs, private extras, wrong origin, symbol and current theme before renderer creation", () => {
    const h = widgetHarness();
    const config = symbols.tradingViewWidgetConfig(resolve("IBM"), "light")!;
    const valid = generatedUrl(config);
    assert.equal(h.validate(valid, config), valid);
    for (const invalid of ["javascript:alert(1)", valid.replace("www.tradingview-widget.com", "tradingview-widget.com.attacker.test"), valid.replace("advanced-chart/", "symbol-info/"), generatedUrl({ ...config, symbol: "NASDAQ:AAPL" }), generatedUrl({ ...config, theme: "dark" }), valid.replace("?locale=en", "?locale=en&tvwidgetsymbol=NASDAQ:AAPL")]) assert.equal(h.validate(invalid, config), null);
    const privateUrl = new URL(valid);
    const settings = JSON.parse(decodeURIComponent(privateUrl.hash.slice(1)));
    settings.journal = "private";
    privateUrl.hash = encodeURIComponent(JSON.stringify(settings));
    assert.equal(h.validate(privateUrl.href, config), null);
    const states: string[] = [];
    const dispose = h.mount(h.host, config, (state) => states.push(state));
    h.send(h.frames[0].contentWindow, "configured", "test-token", generatedUrl({ ...config, theme: "dark" }));
    assert.deepEqual(states, ["failed"]);
    assert.equal(h.frames.length, 1);
    dispose();
  });
  it("times out honestly, and supports Strict Mode cleanup then retry/theme remount", () => {
    const h = widgetHarness();
    const states: string[] = [];
    const first = h.mount(h.host, symbols.tradingViewWidgetConfig(resolve("AAPL"), "dark"), (state) => states.push(state));
    first();
    const second = h.mount(h.host, symbols.tradingViewWidgetConfig(resolve("IBM"), "light"), (state) => states.push(state));
    assert.equal(h.listeners.size, 1);
    assert.equal(h.timers.size, 1);
    assert.match(h.frames[1].srcdoc, /light/);
    [...h.timers.values()][0]();
    assert.deepEqual(states, ["failed"]);
    h.send(h.frames[1].contentWindow, "configured", "test-token", generatedUrl(symbols.tradingViewWidgetConfig(resolve("IBM"), "light")!));
    assert.equal(h.frames.length, 2, "a failed mount cannot be revived by a late builder message");
    second();
    assert.equal(h.timers.size, 0);
  });
});

it("component effects retain an identical fresh configuration across refreshes, but replace symbol/theme and Retry", () => {
  type Effect = { deps: unknown[]; cleanup?: () => void; run?: () => void | (() => void) };
  type HookState = { refs: { current: unknown }[]; states: unknown[]; memos: { deps: unknown[]; value: unknown }[]; effects: Effect[] };
  const empty = (): HookState => ({ refs: [], states: [], memos: [], effects: [] });
  let hooks = empty(), at = 0, theme = "dark";
  const same = (a: unknown[], b: unknown[]) => a.length === b.length && a.every((value, index) => Object.is(value, b[index]));
  const react = {
    useRef(value: unknown) { const index = at++; return hooks.refs[index] ?? (hooks.refs[index] = { current: value }); },
    useState(value: unknown) { const index = at++, target = hooks; if (!(index in target.states)) target.states[index] = value; return [target.states[index], (next: unknown) => { target.states[index] = typeof next === "function" ? next(target.states[index]) : next; }]; },
    useMemo(factory: () => unknown, deps: unknown[]) { const index = at++; if (!hooks.memos[index] || !same(hooks.memos[index].deps, deps)) hooks.memos[index] = { deps, value: factory() }; return hooks.memos[index].value; },
    useEffect(run: () => void | (() => void), deps: unknown[]) { const index = at++, previous = hooks.effects[index]; if (!previous || !same(previous.deps, deps)) hooks.effects[index] = { deps, cleanup: previous?.cleanup, run }; },
    useSyncExternalStore: () => theme,
  };
  const h = widgetHarness(react);
  type Node = { type: unknown; props: Record<string, unknown>; key?: string };
  const children = (tree: Node): Node[] => [tree, ...[tree.props.children].flat(Infinity).filter((v): v is Node => !!v && typeof v === "object" && "props" in v).flatMap(children)];
  let child = empty(), previousKey: string | undefined;
  const render = (symbol = "AAPL"): Node => {
    hooks = empty(); at = 0;
    const parent = (h.exports.TradingViewChart as (props: unknown) => Node)({ resolution: { ...resolve(symbol) }, theme });
    if (previousKey !== parent.key) {
      for (const effect of child.effects) effect?.cleanup?.();
      child = empty(); previousKey = parent.key;
    }
    hooks = child; at = 0;
    const tree = (parent.type as (props: unknown) => Node)(parent.props);
    const host = children(tree).find(node => node.props.ref)!;
    (host.props.ref as { current: unknown }).current = h.host;
    for (const effect of child.effects) if (effect?.run) { effect.cleanup?.(); effect.cleanup = effect.run() ?? undefined; effect.run = undefined; }
    return tree;
  };
  render(); assert.equal(h.frames.length, 1);
  const first = h.frames[0];
  h.send(first.contentWindow, "configured", "test-token", generatedUrl(symbols.tradingViewWidgetConfig(resolve("AAPL"), "dark")!));
  h.frames[1].events.get("load")!();
  render(); render();
  assert.equal(h.frames.length, 2, "equivalent newly allocated resolution does not reinitialize the mounted chart");
  assert.equal(h.frames[1].removed, false);
  // Toolbar selection stays inside the official renderer; a server refresh must
  // retain that window and its selected symbol rather than reset the initial request.
  const selectedUrl = generatedUrl({ ...symbols.tradingViewWidgetConfig(resolve("AAPL"), "dark"), symbol: "FOREXCOM:EURUSD" });
  h.frames[1].src = selectedUrl;
  render();
  assert.equal(h.frames[1].src, selectedUrl); assert.equal(h.frames[1].removed, false);
  assert.equal(h.frames.length, 2);
  assert.equal(h.listeners.size, 1);
  theme = "light"; render();
  assert.equal(h.frames.length, 3); assert.equal(h.frames[1].removed, true);
  assert.match(h.frames[2].srcdoc, /light/);
  render("IBM"); assert.equal(h.frames.length, 4); assert.equal(h.frames[2].removed, true);
  assert.match(h.frames[3].srcdoc, /IBM/);
  [...h.timers.values()][0]();
  const failed = render("IBM");
  const retry = children(failed).find(node => node.type === "button" && [node.props.children].flat().includes("Retry chart"))!;
  assert.ok(retry); (retry.props.onClick as () => void)();
  render("IBM"); assert.equal(h.frames.length, 5); assert.equal(h.frames[3].removed, true);
  h.send(h.frames[3].contentWindow, "configured", "test-token", generatedUrl(symbols.tradingViewWidgetConfig(resolve("IBM"), "light")!));
  assert.equal(h.frames.length, 5, "disposed chart ignores late builder events");
  for (const effect of child.effects) effect?.cleanup?.();
  assert.equal(h.listeners.size, 0); assert.equal(h.timers.size, 0);
  assert.equal(h.frames[4].removed, true);
});


type ChartElement = { type: unknown; props: Record<string, unknown> };
const chartText = (value: unknown): string => typeof value === "string" ? value : Array.isArray(value) ? value.map(chartText).join("") : value && typeof value === "object" && "props" in value ? chartText((value as ChartElement).props.children) : "";
function persistentActionPanel(symbol: string, state: "loading" | "embedded" | "failed", displaySymbol = "DISPLAY-ONLY") {
  const panel = hookHarness("components/app/trades/TradeChartPanel.tsx");
  const request = { symbol };
  const tree = panel.render(panel.exports.TradeChartPanel, { resolution: request, symbol: displaySymbol, theme: "dark", openedAt: "2026-10-08T12:00:00Z", closedAt: null, timezone: "UTC", screenshots: "Evidence" });
  const live = elements(tree).find(node => node.props.title === "Live chart")!;
  assert.ok(live);
  assert.equal(live.props.action, undefined, "external action is absent from the header");
  const content = [live.props.children].flat() as ChartElement[];
  const chart = content[0];
  assert.equal((chart.type as { name: string }).name, "TradingViewChart");
  assert.equal(chart.props.resolution, request, "chart and action share the exact resolution request");
  const widget = widgetHarness({ useSyncExternalStore: () => "dark", useMemo: (factory: () => unknown) => factory(), useRef: () => ({ current: null }), useEffect: () => {}, useState: (initial: unknown) => [initial === "loading" ? state : initial, () => {}] });
  const parent = (widget.exports.TradingViewChart as (props: unknown) => ChartElement)(chart.props);
  const rendered = (parent.type as (props: unknown) => ChartElement)(parent.props);
  const composed = { ...live, props: { ...live.props, children: [rendered, ...content.slice(1)] } };
  const actions = elements(composed).filter(node => node.type === "a" && chartText(node).startsWith("Open in TradingView"));
  return { actions, content, composed, rendered, widget };
}

describe("King F1-a persistent under-chart TradingView action", () => {
  it("has exactly one accessible under-chart action in loading, embedded and failed states with no failure duplicate", () => {
    for (const state of ["loading", "embedded", "failed"] as const) {
      const { actions, content, rendered } = persistentActionPanel("CME_MINI:ES1!", state);
      assert.equal(actions.length, 1, state);
      const action = actions[0];
      assert.equal(content[1].type, "div");
      assert.equal(elements(content[1]).includes(action), true, "action follows the chart directly");
      assert.equal(content[2].type, "dl", "recorded timestamps follow the action");
      assert.equal(elements(rendered).includes(action), false, "action is outside provider/loading/failure overlays");
      assert.equal(action.props.href, "https://www.tradingview.com/chart/?symbol=CME_MINI%3AES1!");
      assert.equal(action.props.target, "_blank");
      assert.equal(action.props.rel, "noopener noreferrer");
      assert.equal(chartText(action).trim(), "Open in TradingView (opens in a new tab)");
      const icon = elements(action).find(node => node.props["aria-hidden"] === "true");
      assert.ok(icon);
      assert.match(String(action.props.className), /min-h-11/);
      assert.equal(elements(rendered).filter(node => node.props.role === "status").length, state === "loading" ? 1 : 0);
      assert.equal(elements(rendered).filter(node => node.props.role === "alert").length, state === "failed" ? 1 : 0);
      assert.equal(elements(rendered).filter(node => node.type === "button" && chartText(node) === "Retry chart").length, state === "failed" ? 1 : 0);
    }
  });
  it("offers the resolved futures/unknown symbol with King F08 ES qualification despite provider unrenderability or a different display label", () => {
    for (const symbol of ["UNKNOWN", "ES", "NQ", "CL", "GC", "ES1!", "CME_MINI:ES1!"]) for (const state of ["loading", "embedded", "failed"] as const) {
      const request = symbols.resolveTradingViewSymbol({ symbol, instrument: instrumentFor("futures", "USD") });
      const expected = symbol === "ES1!" ? "CME_MINI:ES1!" : symbol;
      assert.deepEqual(request, { symbol: expected });
      assert.equal(symbols.tradingViewWidgetConfig(request, "dark").symbol, expected);
      const { actions } = persistentActionPanel(request.symbol, state, "DIFFERENT-DISPLAY");
      assert.equal(actions.length, 1);
      const url = new URL(String(actions[0].props.href));
      assert.equal(url.origin, "https://www.tradingview.com");
      assert.equal(url.pathname, "/chart/");
      assert.deepEqual([...url.searchParams], [["symbol", expected]]);
      assert.equal(url.hash, "");
    }
  });
  it("preserves literal punctuation and URL-looking input as one exact encoded symbol parameter", () => {
    for (const symbol of ["ES1!", "CME_MINI:ES1!", " AAPL ", "A&B=IBM?symbol=NQ#fragment", "ES+NQ/%:!()'", "</script><script>alert(1)</script>"]) {
      const { actions } = persistentActionPanel(symbol, "embedded");
      assert.equal(actions.length, 1);
      assert.equal(actions[0].props.href, `https://www.tradingview.com/chart/?symbol=${encodeURIComponent(symbol)}`);
      const url = new URL(String(actions[0].props.href));
      assert.deepEqual([...url.searchParams], [["symbol", symbol]]);
      assert.equal(url.hash, "");
    }
  });
  it("hides only blank/whitespace requests even when a usable display symbol exists", () => {
    for (const symbol of ["", " ", "\t\n "]) for (const state of ["loading", "embedded", "failed"] as const) {
      const { actions, content, rendered } = persistentActionPanel(symbol, state, "AAPL");
      assert.equal(actions.length, 0);
      assert.equal(content[1], null);
      assert.equal(rendered.props["aria-label"], "TradingView chart");
    }
  });
});
