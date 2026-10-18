import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { describe, it } from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { formatQuantity } from "../lib/trading/formatting.ts";
import { projectTradeFills, projectTradeOverview } from "../lib/trading/trades-presentation.ts";
import type { Trade } from "../lib/trading/trades.ts";
import type { TradeIdentityView } from "../components/app/trades/TradeDetail.tsx";
import type { TradingAccount } from "../lib/trading/accounts.ts";
import { testAccount } from "./helpers/import-firestore.ts";
import { activeListTree, base, elements, renderComponent, row, trade } from "./helpers/trades-ux-behavior.ts";

const units = [["shares", "share"], ["contracts", "contract"], ["lots", "lot"], ["units", "unit"]];
const aboveOne = "1.000000000000000000000000000001";
const belowOne = "0.999999999999999999999999999999";
const account: TradingAccount = { ...testAccount, id: trade.accountId, category: "cash", capitalKind: "cash", markets: ["stocks"], status: "active" };
const native = createRequire(import.meta.url);

// Invoke the actual async route with owned reads at its repository seam. Its identity
// then renders through the actual header, so the assertion covers both production paths.
async function header(opened: string, remaining: string, unit: string, closed = false) {
  const owned: Trade = { ...trade, quantity: opened, remainingQuantity: remaining, quantityUnit: unit, status: closed ? "closed" : "open", setup: null };
  const before = JSON.stringify(owned);
  const source = readFileSync("app/app/trades/[tradeId]/page.tsx", "utf8");
  const stub = () => null;
  const unexpected = () => { throw Error("Unexpected quantity display port"); };
  const mocks: Record<string, unknown> = {};
  for (const [, id] of source.matchAll(/from "([^"]+)"/g)) {
    if (id.startsWith("@/components/") && !["@/components/app/trades/trades-ui", "@/components/ui/Button"].includes(id)) {
      mocks[id] = new Proxy({}, { get: (_target, name) => name === "__esModule" ? false : stub });
    }
    if (id.startsWith("@/lib/firestore/") || id === "@/app/app/trades/actions") {
      mocks[id] = new Proxy({}, { get: () => unexpected });
    }
  }
  mocks["@/lib/auth/session"] = { getSessionUser: async () => ({ uid: "owner" }), getRequestSessionUser: async () => ({ uid: "owner" }) };
  mocks["@/lib/firestore/trades"] = { MalformedTradeError: class extends Error {}, getTrade: async (uid: string, id: string) => { assert.equal(uid, "owner"); assert.equal(id, owned.id); return owned; } };
  mocks["@/lib/firestore/accounts"] = { getAccount: async (uid: string, id: string) => { assert.equal(uid, "owner"); assert.equal(id, owned.accountId); return account; } };
  mocks["@/lib/firestore/trades-view"] = { TradesQueryUnavailable: class extends Error {}, tradeNeighbours: async () => ({ state: "matched", previousId: null, nextId: null }) };
  mocks["@/components/app/workspace-theme"] = { workspaceTheme: async () => "dark" };
  mocks["next/navigation"] = { redirect: unexpected, notFound: unexpected };
  const cache = new Map<string, Record<string, unknown>>();
  function load(file: string): Record<string, unknown> {
    const path = [resolve(file), resolve(file) + ".tsx", resolve(file) + ".ts"].find(existsSync);
    assert.ok(path, file);
    if (cache.has(path)) return cache.get(path)!;
    const exports: Record<string, unknown> = {}; cache.set(path, exports);
    const code = ts.transpileModule(readFileSync(path, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
    runInNewContext(code, { exports, Intl, Date, URLSearchParams, TextEncoder, require(id: string) {
      if (Object.hasOwn(mocks, id)) return mocks[id];
      if (id === "next/link") return { __esModule: true, default: stub };
      if (id.startsWith("@/")) return load(id.slice(2));
      if (id.startsWith(".")) return load(resolve(dirname(path), id));
      assert.ok(["react", "react/jsx-runtime", "lucide-react"].includes(id), id);
      return native(id);
    } });
    return exports;
  }
  const page = load("app/app/trades/[tradeId]/page.tsx").default as (props: unknown) => Promise<unknown>;
  const tree = await page({ params: Promise.resolve({ tradeId: owned.id }), searchParams: Promise.resolve({ tab: "fills" }) });
  const navigation = elements(tree).find(element => Object.hasOwn(element.props, "identity"));
  assert.ok(navigation);
  const identity = navigation.props.identity as TradeIdentityView;
  const html = renderComponent("components/app/trades/TradeDetail.tsx", "TradeDetailShell", { base: navigation.props.base, identity, tab: "fills", pending: false, onNavigate() {}, children: null });
  assert.equal(JSON.stringify(owned), before, "quantity wording preserves the financial record");
  return { identity, html };
}

function summary(bought: string, sold: string, quantityUnit: string): [string, string] {
  const projected = projectTradeFills(trade, row, base, undefined);
  const view = { ...projected, summary: { ...projected.summary, totalBought: bought, totalSold: sold } };
  const before = JSON.stringify(view);
  const html = renderComponent("components/app/trades/TradeFills.tsx", "TradeFills", { view, market: row.market, quantityUnit, resultLabel: row.resultLabel });
  assert.equal(JSON.stringify(view), before);
  return ["Bought", "Sold"].map(label => {
    const value = html.match(new RegExp(`<p[^>]*>${label}</p><p[^>]*>(.*?)</p>`));
    assert.ok(value, label); return value[1];
  }) as [string, string];
}

function overview(opened: string, remaining: string, quantityUnit: string): [string, string] {
  const view = { ...projectTradeOverview(trade, row, account, base.tabHrefs.overview), openedQuantity: opened, remainingQuantity: remaining, quantityUnit, status: "open" as const };
  const before = JSON.stringify(view);
  const html = renderComponent("components/app/trades/TradeOverview.tsx", "TradeOverview", { view });
  assert.equal(JSON.stringify(view), before);
  return ["Total opened", "Current size"].map(label => {
    const value = html.match(new RegExp(`<dt[^>]*>${label}</dt><dd[^>]*>(.*?)</dd>`));
    assert.ok(value, label); return value[1];
  }) as [string, string];
}

describe("F12 shared quantity wording on actual Trades surfaces", () => {
  it("renders singular size in both desktop rows and mobile cards across list views", () => {
    const props = activeListTree().props;
    for (const [plural, singular] of units) {
      for (const view of ["log", "open", "closed"] as const) {
        const projected = { ...row, openedQuantity: "1.000", remainingQuantity: "1", quantityUnit: plural, status: view === "open" ? "open" as const : "closed" as const };
        const page = { ...props.page, context: { ...props.page.context, view }, rows: [projected] };
        const before = JSON.stringify(page);
        const html = renderComponent("components/app/trades/TradesList.tsx", "TradesListView", { ...props, page });
        const table = html.match(/<table[\s\S]*?<\/table>/)?.[0];
        const card = html.match(/<li[^>]*data-trade-id=[\s\S]*?<\/li>/)?.[0];
        assert.ok(table?.includes(`1 ${singular}`), `${view} desktop`);
        assert.ok(card?.includes(`1 ${singular} @`), `${view} mobile`);
        assert.ok(!html.includes(`1 ${plural}`));
        assert.equal(JSON.stringify(page), before);
      }
    }
  });
  it("keeps zero, fractions, multiple and exact near-one list sizes plural in both layouts", () => {
    const props = activeListTree().props;
    for (const quantity of ["0", "0.5", "2", aboveOne, belowOne]) {
      const page = { ...props.page, rows: [{ ...row, openedQuantity: quantity }] };
      const html = renderComponent("components/app/trades/TradesList.tsx", "TradesListView", { ...props, page });
      const size = `${formatQuantity(quantity)} shares`;
      assert.ok(html.match(/<table[\s\S]*?<\/table>/)?.[0].includes(size));
      assert.ok(html.match(/<li[^>]*data-trade-id=[\s\S]*?<\/li>/)?.[0].includes(`${size} @`));
    }
  });
  it("renders the approved header wording with its noun selected from total opened", async () => {
    for (const [plural, singular] of units) {
      for (const [opened, remaining, expected] of [["1.000", "1", `1 of 1 ${singular} open`], ["1", "0.5", `0.5 of 1 ${singular} open`], ["2", "1", `1 of 2 ${plural} open`], [aboveOne, "1", `1 of ${aboveOne} ${plural} open`]]) {
        const result = await header(opened, remaining, plural);
        assert.equal(result.identity.openSize, expected);
        assert.ok(result.html.includes(expected));
      }
    }
    const closed = await header("1", "0", "shares", true);
    assert.equal(closed.identity.openSize, null);
    assert.ok(!closed.html.includes("share open"));
  });
  it("selects Bought and Sold nouns independently for decimal one and plural quantities", () => {
    for (const [plural, singular] of units) {
      assert.deepEqual(summary("1.000", "2", plural), [`1 ${singular}`, `2 ${plural}`]);
      assert.deepEqual(summary("0", "1", plural), [`0 ${plural}`, `1 ${singular}`]);
      assert.deepEqual(summary("0.5", aboveOne, plural), [`0.5 ${plural}`, `${aboveOne} ${plural}`]);
    }
  });
  it("continues Overview independent singular and exact near-one wording through the shared helper", () => {
    for (const [plural, singular] of units) {
      assert.deepEqual(overview("1.000", "2", plural), [`1 ${singular}`, `2 ${plural}`]);
      assert.deepEqual(overview(aboveOne, belowOne, plural), [`${aboveOne} ${plural}`, `${belowOne} ${plural}`]);
    }
  });
  it("preserves ticker and base-currency denominations on every concrete quantity surface", async () => {
    const props = activeListTree().props;
    for (const unit of ["BTC", "USD", "constructor"]) {
      const html = renderComponent("components/app/trades/TradesList.tsx", "TradesListView", { ...props, page: { ...props.page, rows: [{ ...row, openedQuantity: "1", quantityUnit: unit }] } });
      assert.ok(html.includes(`1 ${unit} @`));
      assert.equal((await header("1", "1", unit)).identity.openSize, `1 of 1 ${unit} open`);
      assert.deepEqual(summary("1", "2", unit), [`1 ${unit}`, `2 ${unit}`]);
      assert.deepEqual(overview("1", "2", unit), [`1 ${unit}`, `2 ${unit}`]);
    }
  });
});
