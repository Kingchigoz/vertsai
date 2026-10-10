import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { runInNewContext } from "node:vm";
import { describe, it } from "node:test";
import ts from "typescript";
import { projectTradeOverview } from "../lib/trading/trades-presentation.ts";
import type { TradingAccount } from "../lib/trading/accounts.ts";
import { testAccount } from "./helpers/import-firestore.ts";
import { base, row, trade, renderComponent } from "./helpers/trades-ux-behavior.ts";
import { emptyTradeJournal, journalDraft, type TradeJournalView } from "../lib/trading/trade-journal.ts";

const native = createRequire(import.meta.url);
function journalHtml(updatedAt: string | null, timezone: string): string {
  const saved: TradeJournalView = { ...emptyTradeJournal(), revision: updatedAt ? 1 : null, createdAt: updatedAt, updatedAt };
  const state = { saved, draft: journalDraft(saved), dirty: false, pending: false, result: null, latest: null };
  const cache = new Map<string, Record<string, unknown>>();
  function load(file: string): Record<string, unknown> {
    const path = [resolve(file), resolve(file)+".tsx", resolve(file)+".ts"].find(existsSync)!;
    assert.ok(path, file);
    if (cache.has(path)) return cache.get(path)!;
    const exports: Record<string, unknown> = {}; cache.set(path, exports);
    const code = ts.transpileModule(readFileSync(path, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;
    runInNewContext(code, { exports, Intl, Date, require(id: string) {
      if (id === "@/components/app/trades/JournalController") return { JournalController: ({children}: {children: (state: unknown) => unknown}) => children(state) };
      if (id === "next/link") return {__esModule:true,default:({children,...props}:Record<string,unknown>)=>native("react").createElement("a",props,children)};
      if (id.startsWith("@/")) return load(id.slice(2));
      if (id.startsWith(".")) return load(resolve(dirname(path), id));
      assert.ok(["react", "react/jsx-runtime", "lucide-react"].includes(id), id);
      return native(id);
    } });
    return exports;
  }
  const before = JSON.stringify(saved);
  const html = native("react-dom/server").renderToStaticMarkup(native("react").createElement(load("components/app/trades/TradeJournalForm.tsx").TradeJournalForm, {tradeId:trade.id,initial:saved,timezone}));
  assert.equal(JSON.stringify(saved), before, "timestamp display preserves Journal payload");
  return html;
}

describe("R8 Journal account time zone", () => {
  it("renders the same saved instant in each supplied account zone across day boundaries", () => {
    const iso = "2026-10-09T02:30:00.000Z";
    for (const [zone, expected] of [["America/Edmonton", "Oct 8, 2026, 8:30 PM"], ["Asia/Tokyo", "Oct 9, 2026, 11:30 AM"], ["UTC", "Oct 9, 2026, 2:30 AM"]]) {
      const html = journalHtml(iso, zone);
      assert.ok(html.includes(`Last edited ${expected}`), `${zone}: ${html}`);
    }
  });
  it("uses account daylight saving offsets consistently for a saved revision", () => {
    assert.ok(journalHtml("2026-11-01T07:30:00.000Z", "America/New_York").includes("Last edited Nov 1, 2026, 2:30 AM"));
  });
  it("omits Last edited for a never-saved Journal and plumbs the owned account zone from the detail route", () => {
    assert.doesNotMatch(journalHtml(null, "Asia/Tokyo"), /Last edited/);
    const route = readFileSync("app/app/trades/[tradeId]/page.tsx", "utf8");
    assert.match(route, /<Journal uid=\{user.uid\} trade=\{trade\} timezone=\{account.timezone\}/);
    assert.match(route, /<TradeJournalForm[^>]+timezone=\{timezone\}/);
  });
});

function quantities(openedQuantity: string, remainingQuantity: string, quantityUnit: string, closed = false): [string,string] {
  const account: TradingAccount = {...testAccount,id:trade.accountId,category:"cash",capitalKind:"cash",markets:["stocks"],status:"active"};
  const view = { ...projectTradeOverview(trade,row,account,base.tabHrefs.overview,null), openedQuantity, remainingQuantity, quantityUnit, status:closed?"closed" as const:"open" as const };
  const before=JSON.stringify(view);
  const html=renderComponent("components/app/trades/TradeOverview.tsx","TradeOverview",{view});
  assert.equal(JSON.stringify(view),before,"unit grammar leaves recorded quantities unchanged");
  return ["Total opened",closed?"Remaining":"Current size"].map(label=>{
    const value=html.match(new RegExp(`<dt[^>]*>${label}</dt><dd[^>]*>(.*?)</dd>`));assert.ok(value,label);return value[1];
  }) as [string,string];
}
describe("R8 Overview quantity unit grammar",()=>{
  it("renders one contract, share or lot and pluralizes zero, fractional and multiple quantities independently",()=>{
    for(const [plural,singular] of [["contracts","contract"],["shares","share"],["lots","lot"]]){
      assert.deepEqual(quantities("1","1.000",plural),[`1 ${singular}`,`1 ${singular}`]);
      assert.deepEqual(quantities("2","1",plural),[`2 ${plural}`,`1 ${singular}`]);
      assert.deepEqual(quantities("1","0",plural,true),[`1 ${singular}`,`0 ${plural}`]);
      assert.deepEqual(quantities("1.5","0.5",plural),[`1.5 ${plural}`,`0.5 ${plural}`]);
    }
  });
  it("uses exact normalized decimal equality for one without rounding near-one quantities",()=>{
    for(const [plural,singular] of [["contracts","contract"],["shares","share"],["lots","lot"]]){
      assert.deepEqual(quantities("1.000000000000000000000000000000","1",plural),[`1 ${singular}`,`1 ${singular}`]);
      const above="1.000000000000000000000000000001",below="0.999999999999999999999999999999";
      assert.deepEqual(quantities(above,below,plural),[`${above} ${plural}`,`${below} ${plural}`]);
    }
  });
  it("preserves asset denomination units verbatim for one and multiple units",()=>{
    assert.deepEqual(quantities("1","2","BTC"),["1 BTC","2 BTC"]);
    assert.deepEqual(quantities("1","1","units"),["1 units","1 units"]);
  });
});
