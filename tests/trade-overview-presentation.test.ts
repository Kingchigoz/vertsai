import assert from "node:assert/strict";
import {existsSync,readFileSync} from "node:fs";
import {createRequire} from "node:module";
import {dirname,relative,resolve} from "node:path";
import {runInNewContext} from "node:vm";
import {describe,it} from "node:test";
import {createElement} from "react";
import {jsx} from "react/jsx-runtime";
import {renderToStaticMarkup} from "react-dom/server";
import ts from "typescript";
import type {TradeOverviewView,TradeDetailBaseView,TradeMoneyView} from "../lib/trading/trades-presentation.ts";
import type {TradeIdentityView} from "../components/app/trades/TradeDetail";
import {formatPnl} from "../lib/trading/money.ts";

// Render the actual presentation components and their real formatting dependencies.
// Only Next's browser navigation wrapper becomes an ordinary anchor for static SSR.
const root=process.cwd(),native=createRequire(import.meta.url),cache=new Map<string,Record<string,unknown>>();
function load(file:string):Record<string,unknown>{
 const path=[resolve(root,file),resolve(root,file)+".tsx",resolve(root,file)+".ts"].find(existsSync);assert.ok(path,file);
 assert.match(relative(root,path),/^(components\/(app|ui)\/|lib\/)/,"actual local presentation dependency");
 if(cache.has(path))return cache.get(path)!;const exports:Record<string,unknown>={};cache.set(path,exports);
 const code=ts.transpileModule(readFileSync(path,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;
 runInNewContext(code,{exports,Intl,Date,console,require(id:string){
  if(id==="next/link")return {__esModule:true,default:({children,prefetch,scroll,...props}:Record<string,unknown>)=>{void prefetch;void scroll;return createElement("a",props,children as import("react").ReactNode);}};
  if(id.startsWith("@/"))return load(id.slice(2));if(id.startsWith("."))return load(resolve(dirname(path),id));
  assert.ok(["react","react/jsx-runtime","lucide-react"].includes(id),id);return native(id);
 }},{filename:path});return exports;
}
const {TradeOverview}=load("components/app/trades/TradeOverview.tsx") as typeof import("../components/app/trades/TradeOverview");
const {TradeDetailShell}=load("components/app/trades/TradeDetail.tsx") as typeof import("../components/app/trades/TradeDetail");
const {priceText}=load("components/app/trades/trades-ui.tsx") as typeof import("../components/app/trades/trades-ui");
const known=(amountMinor:number):TradeMoneyView=>({state:"known",amountMinor,currency:"USD",basis:"calculated"});
const unknown=(reason="not-provided"):TradeMoneyView=>({state:"unavailable",currency:"USD",reason});
function view():TradeOverviewView{return {
 id:"trade",account:{id:"owned",name:"Owned account",currency:"USD",capitalKind:"cash",timezone:"America/New_York"},symbol:"SYNA",market:"stocks",direction:"long",status:"open",tradingDay:"2026-10-08",
 openedAt:"2026-10-08T14:00:00.000Z",closedAt:null,openedQuantity:"100",remainingQuantity:"100",quantityUnit:"shares",entryBasis:"20",exitBasis:null,fillCount:3,setup:null,setupLink:null,source:"manual",gross:known(0),net:known(-200),commission:known(200),otherCosts:unknown(),totalCosts:unknown(),reportedNet:unknown(),resultLabel:"Realized to date",coverage:"Some financial values unavailable.",
 instrument:{market:"stocks",settlementCurrency:"USD"},openTradingDay:"2026-10-08",dayBoundaryMinutes:0,createdAt:"2026-10-08T14:01:00.000Z",updatedAt:"2026-10-08T14:02:00.000Z",importId:null,grouping:{strategy:"manual",version:1},auditHref:"/app/trades/trade?tab=overview&audit=1",
};}
function render(v:TradeOverviewView){const before=JSON.stringify(v);const html=renderToStaticMarkup(createElement(TradeOverview,{view:v}));assert.equal(JSON.stringify(v),before,"render leaves server financial projection unchanged");return html;}
function figure(html:string,label:string){
 const escaped=label.replace(/[.*+?^${}()|[\]\\]/g,"\\$&");
 // Statement amounts are semantic dt/dd pairs. Source-reported money is the quiet
 // line below the statement, outside its dl, and has its own label/value pair.
 const pattern=label==="Reported by source"
  ? `<span>${escaped}</span>(.*?)</p>`
  : `<dt[^>]*>${escaped}</dt><span[^>]*></span><dd[^>]*>(.*?)</dd>`;
 const match=html.match(new RegExp(pattern));assert.ok(match,`Missing figure ${label}`);return match[1];
}

describe("R3 Overview presents the recorded financial facts without duplicate header facts",()=>{
 it("open positions without exits say No exits yet rather than display a gross zero, retaining costs and audit access",()=>{
  const v=view(),html=render(v);assert.match(figure(html,"Realized gross to date"),/>No exits yet</);assert.doesNotMatch(html,/Gross P&amp;L/);assert.doesNotMatch(figure(html,"Realized gross to date"),/\$0/);
  assert.match(figure(html,"Commission"),/\$2\.00/);assert.match(figure(html,"Other costs"),/Not provided/);assert.match(figure(html,"Total costs"),/Not provided/);assert.match(figure(html,"Reported by source"),/Not provided/);assert.match(html,/Some financial values unavailable\./);assert.match(html,/href="\/app\/trades\/trade\?tab=overview&amp;audit=1"/);
 });
 it("partial exits retain positive, negative and known-zero realized gross under the open label",()=>{
  for(const amount of [12438,-12438,0]){const v=view();v.exitBasis="21";v.remainingQuantity="50";v.gross=known(amount);const html=render(v),gross=figure(html,"Realized gross to date");assert.ok(gross.includes(formatPnl({minor:amount,currency:"USD"})));assert.doesNotMatch(gross,/No exits yet/);assert.doesNotMatch(html,/Gross P&amp;L/);if(amount===0)assert.doesNotMatch(gross,/text-accent-ink|text-error/);}
 });
 it("partial exits preserve unavailable gross and source-reported and cost reasons without substituting zero",()=>{
  const v=view();v.exitBasis="21";v.remainingQuantity="50";v.gross=unknown("group-only");v.commission=unknown("not-provided");v.otherCosts=unknown("invalidated");v.totalCosts=unknown("unresolved");v.reportedNet=unknown("partial");const html=render(v);
  for(const [label,reason]of [["Realized gross to date","Combined with other trades"],["Commission","Not provided"],["Other costs","No longer valid after an edit"],["Total costs","Unresolved"],["Reported by source","Partly known"]]){const content=figure(html,label);assert.ok(content.includes(reason),`${label}: ${content}`);assert.doesNotMatch(content,/\$0|No exits yet|text-accent-ink|text-error/);}
 });
 it("closed trades retain Gross P&L and both known-zero and unavailable financial behavior",()=>{
  for(const gross of [known(12438),known(0),unknown("group-only")]){const v=view();v.status="closed";v.closedAt="2026-10-08T15:00:00.000Z";v.remainingQuantity="0";v.exitBasis="21";v.gross=gross;const html=render(v),content=figure(html,"Gross P&amp;L");assert.doesNotMatch(html,/Realized gross to date|No exits yet/);if(gross.state==="known")assert.ok(content.includes(formatPnl({minor:gross.amountMinor,currency:gross.currency})));else{assert.match(content,/Combined with other trades/);assert.doesNotMatch(content,/\$0/);}}
 });
 it("direction, account, market and fills remain in the shared header across all tabs after duplicate Overview rows are removed",()=>{
  const v=view(),overview=render(v);for(const label of ["Direction","Fills","Account","Market"])assert.doesNotMatch(overview,new RegExp(`<dt[^>]*>${label}(?:<|$)`));
  for(const label of ["Total opened","Current size","Entry basis","Capital","Currency","Trading day","Source","Fill grouping","Created","Last edited"])assert.ok(overview.includes(label),label);
  assert.match(overview,/No exits yet/);assert.doesNotMatch(overview,/Exit average/);
  const partial=view();partial.exitBasis="21";partial.remainingQuantity="50";
  const position=render(partial).match(/<section aria-labelledby="overview-position"[^>]*>([\s\S]*?)<\/section>/);assert.ok(position,"Position section");
  assert.match(position[1],/Exit average/);assert.ok(position[1].includes(priceText("21","stocks")),"Position shows the recorded exit average price");
  const base:TradeDetailBaseView={id:v.id,revision:1,symbol:v.symbol,status:v.status,direction:v.direction,account:v.account,returnHref:"/app/trades",editHref:"/app/trades/trade/edit",tabHrefs:{overview:"/app/trades/trade",chart:"/app/trades/trade?tab=chart",fills:"/app/trades/trade?tab=fills",journal:"/app/trades/trade?tab=journal"},neighbours:{state:"matched",previousHref:null,nextHref:null}};
  const identity:TradeIdentityView={symbol:v.symbol,market:v.market,direction:v.direction,status:v.status,tradingDay:v.tradingDay,openedAt:v.openedAt,closedAt:v.closedAt,timezone:v.account.timezone,accountName:v.account.name,capitalKind:v.account.capitalKind,currency:v.account.currency,setupName:null,result:v.net,resultLabel:v.resultLabel,fillCount:v.fillCount};
  for(const tab of ["overview","chart","fills","journal"] as const){const before=JSON.stringify({base,identity});const shellProps:Parameters<typeof TradeDetailShell>[0]={base,identity,tab,pending:false,onNavigate:()=>{},children:createElement(TradeOverview,{view:v})};const html=renderToStaticMarkup(jsx(TradeDetailShell,shellProps));assert.match(html,/>Long</);assert.match(html,/Stocks/);assert.match(html,/Owned account/);assert.match(html,/Fills<span[^>]*>3<\/span><span class="sr-only">\(3\)<\/span>/);assert.equal(JSON.stringify({base,identity}),before);}
 });
});
