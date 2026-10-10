import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { aggregateTradesSummary, summarySetupReferences, summaryLabel, type ClosedPositionsSummaryView, type OpenPositionsSummaryView } from "../lib/trading/trades-summary.ts";
import { parseTradesContext } from "../lib/trades-navigation.ts";
import type { Trade } from "../lib/trading/trades.ts";

const context=(view:"open"|"closed"="closed")=>parseTradesContext({view}).context;
function trade(id:string,net:number|null=100, extra:Record<string,unknown>={}):Trade {
 return {id,accountId:"a",capitalKind:"cash",currency:"USD",status:"closed",direction:"long",market:"stocks",symbol:"AAPL",quantity:"1",remainingQuantity:"0",openedAt:"2026-01-01T12:00:00Z",closedAt:"2026-01-02T12:00:00Z",tradingDay:"2026-01-02",executions:[{}],setup:null,netPnlMinor:net,grossPnlMinor:net,feesTotalMinor:0,pnlSource:"derived",...extra} as unknown as Trade;
}
function closed(trades:Trade[]) {const r=aggregateTradesSummary(trades,context(),"2026-10-09T00:00:00Z");assert.equal(r.state,"ready");return (r as {summary:ClosedPositionsSummaryView}).summary;}
function open(trades:Trade[],names=new Map<string,string|null>()) {const r=aggregateTradesSummary(trades,context("open"),"2026-10-09T00:00:00Z",names);assert.equal(r.state,"ready");return (r as {summary:OpenPositionsSummaryView}).summary;}
const unknown=(reason:string)=>({state:"unavailable",reason,observationRefs:[]});
const known=(amountMinor:number,basis="source-reported")=>({state:"known",amountMinor,basis,observationRefs:[]});
describe("server recorded summary financial semantics",()=>{
 it("uses complete outcomes excluding breakeven, negative Math.round loss and helper expectancy",()=>{
  const g=closed([trade("a",100),trade("b",-2),trade("c",-3),trade("d",0)]).groups[0];
  assert.equal(g.closedTrades,4);assert.equal(g.wins,1);assert.equal(g.losses,2);assert.equal(g.breakeven,1);assert.equal(g.winRate.value,1/3);assert.equal(g.winRate.denominator,3);assert.equal(g.netPnl.amountMinor,95);assert.equal(g.averageLoss.amountMinor,-2);assert.equal(g.expectancy.amountMinor,24);assert.deepEqual(g.profitFactor,{status:"available",value:20,grossProfitMinor:100,grossLossMinor:5});
 });
 it("keeps no-decided/no-loss/no-qualifying states distinct",()=>{
  const zero=closed([trade("a",0)]).groups[0];assert.equal(zero.winRate.reason,"no-decided-trades");assert.equal(zero.averageWin.reason,"no-qualifying-trades");assert.equal(zero.averageLoss.amountMinor,null);
  assert.equal(closed([trade("a",10)]).groups[0].profitFactor.status,"no-losses");
 });
 it("preserves partial coverage, nonzero subtotal, bases and every unavailable reason",()=>{
  const reasons=["group-only","unresolved","invalidated","partial","not-provided"];
  const input=[trade("a",100,{financial:{effectiveNet:known(100)}}),trade("b",20,{financial:{effectiveNet:known(20,"historical")}}),...reasons.map((reason,i)=>trade(`x${i}`,null,{financial:{effectiveNet:unknown(reason)}}))];
  const g=closed(input).groups[0];assert.equal(g.netPnl.state,"partial");assert.equal(g.netPnl.amountMinor,null);assert.equal(g.netPnl.knownSubtotalMinor,120);assert.equal(g.netPnl.coverage.knownTrades,2);assert.equal(g.netPnl.coverage.unknownTrades,5);assert.equal(g.winRate.reason,"unknown-outcomes");assert.equal(g.averageWin.denominator,2);assert.equal(g.averageWin.amountMinor,null);assert.equal(g.profitFactor.status,"unavailable");assert.deepEqual(g.netPnl.coverage.bases,[{basis:"historical",trades:1},{basis:"source-reported",trades:1}]);assert.deepEqual(g.netPnl.coverage.reasons.map(r=>r.reason),[...reasons].sort());
 });
 it("never treats wholly unknown as zero or assigns group amounts",()=>{const g=closed([trade("a",null,{financial:{effectiveNet:unknown("group-only"),groupRef:"group",reportedNet:known(5000)}})]).groups[0];assert.equal(g.netPnl.state,"unavailable");assert.equal(g.netPnl.knownSubtotalMinor,null);assert.equal(g.unknownOutcome,1);});
 it("combines accounts only within currency AND capital",()=>{
  const s=closed([trade("a",100),trade("b",20,{accountId:"b"}),trade("c",30,{currency:"CAD"}),trade("d",40,{capitalKind:"funded"}),trade("e",50,{capitalKind:"evaluation"})]);
  assert.deepEqual(s.groups.map(g=>g.key),["CAD:cash","USD:cash","USD:evaluation","USD:funded"]);assert.equal(s.groups[1].accountCount,2);assert.equal(s.groups[1].netPnl.amountMinor,120);assert.equal("netPnl" in s,false);
 });
 it("refuses ninth group instead of dropping it",()=>{const r=aggregateTradesSummary(Array.from({length:9},(_,i)=>trade(String(i),1,{currency:`C${i}`})),context(),null);assert.equal(r.state,"unavailable");if(r.state === "unavailable")assert.equal(r.reason,"resource-limit");});
 it("marks net/winner/loss and helper chronological overflow unavailable even with safe final sum",()=>{
  for(const values of [[Number.MAX_SAFE_INTEGER,1],[Number.MAX_SAFE_INTEGER,1,-1],[-Number.MAX_SAFE_INTEGER,-1,1],[Number.MAX_SAFE_INTEGER,-Number.MAX_SAFE_INTEGER,Number.MAX_SAFE_INTEGER]]){
   const g=closed(values.map((n,i)=>trade(String(i),n,{closedAt:`2026-01-02T12:00:0${i}Z`}))).groups[0];assert.equal(g.netPnl.state,"unavailable");assert.equal(g.netPnl.reason,"unsafe-total");assert.equal(g.netPnl.coverage.state,"known");assert.equal(g.expectancy.amountMinor,null);assert.equal(g.profitFactor.status,"unavailable");
  }
 });
 it("open reports exact partial close, fills/side facts, gross and costs independently without financial valuations",()=>{
  const s=open([trade("a",null,{status:"open",quantity:"0.3",remainingQuantity:"0.2",grossPnlMinor:40,feesTotalMinor:5}),trade("b",null,{status:"open",direction:"short",quantity:"2",remainingQuantity:"2",executions:[{},{},{}],financial:{computedGross:unknown("unresolved"),totalCost:known(7,"user-confirmed")}})]);
  assert.equal(s.long,1);assert.equal(s.short,1);assert.equal(s.partiallyClosed,1);assert.equal(s.fills,4);assert.equal(s.groups[0].realizedGrossToDate.knownSubtotalMinor,40);assert.equal(s.groups[0].realizedGrossToDate.amountMinor,null);assert.equal(s.groups[0].recordedCosts.amountMinor,12);assert.equal(s.groups[0].oldestOpen.symbol,"AAPL");assert.match(s.groups[0].oldestOpen.detailHref,/returnTo=/);
  const serialized=JSON.stringify(s);for(const prohibited of ["currentPrice","unrealized","marketValue","dayChange","notional","rMultiple","remainingQuantity","executions"])assert.ok(!serialized.includes(prohibited));
 });
 it("bounds symbols by market+symbol identity, shares and deterministic count ties",()=>{
  const input=Array.from({length:9},(_,i)=>trade(String(i),0,{status:"open",remainingQuantity:"1",symbol:i<2?"SAME":`S${i}`,market:i===0?"futures":"stocks"}));const s=open(input);
  assert.equal(s.bySymbol.length,6);assert.equal(s.bySymbol[0].market,"futures");assert.equal(s.otherSymbols.symbols,3);assert.equal(s.otherSymbols.positions,3);assert.equal(s.bySymbol.reduce((n,x)=>n+x.share,0)+s.otherSymbols.share,1);
 });
 it("keeps setup revisions distinct and no-setup/other in complete denominator, frozen name only",()=>{
  const input=[trade("none",0,{status:"open",remainingQuantity:"1"}),...Array.from({length:7},(_,i)=>trade(String(i),0,{status:"open",remainingQuantity:"1",setup:{setupId:"same",revision:i+1}}))];
  const s=open(input,new Map([["same:1","Frozen name"],["same:2",null]]));assert.equal(s.bySetup.items.length,5);assert.equal(s.bySetup.items[0].name,"Frozen name");assert.equal(s.bySetup.items[1].name,"Setup revision unavailable");assert.equal(s.bySetup.items[1].labelState,"unavailable");assert.equal(s.bySetup.other.revisions,2);assert.equal(s.bySetup.noSetup.trades,1);assert.equal(s.bySetup.items.reduce((n,x)=>n+x.share,0)+s.bySetup.other.share+s.bySetup.noSetup.share,1);assert.equal(summarySetupReferences(input,"open").size,5);
 });
 it("closed top setup stats stay in their financial group and frozen revision",()=>{const s=closed([trade("a",100,{setup:{setupId:"s",revision:1}}),trade("b",-50,{setup:{setupId:"s",revision:2}}),trade("c",null,{setup:{setupId:"s",revision:1}})]);const d=s.groups[0].bySetup;assert.equal(d.items[0].revision,1);assert.equal(d.items[0].net.state,"partial");assert.equal(d.items[0].winRate.value,null);assert.equal(d.items[1].net.amountMinor,-50);});
 it("empty ready scope has no groups, symbols/setups or false monetary zeros",()=>{const s=open([]);assert.equal(s.scope.asOf,"2026-10-09T00:00:00Z");assert.equal(s.positions,0);assert.deepEqual(s.groups,[]);assert.equal(s.bySetup.noSetup.share,0);assert.equal(closed([]).groups.length,0);});
});
describe("bounded trading-day series",()=>{
 it("uses each granularity and occupied buckets only with deterministic calendar boundaries",()=>{
  for(const [days,bucket] of [ [["2024-02-28","2024-02-29"],"day"],[["2024-02-01","2024-03-01"],"month"],[["2020-01-01","2024-01-01"],"year"],[["1900-01-01","2026-01-01"],"year-block"] ] as const){const s=closed(days.map((day,i)=>trade(String(i),10,{tradingDay:day}))).groups[0].series;assert.equal(s.bucket,bucket);assert.equal(s.points.length,2);assert.ok(s.points[0].start<s.points[1].start);assert.equal(s.points[1].cumulativeMinor,20);if(bucket === "month")assert.equal(s.points[0].end,"2024-02-29");if(bucket === "year-block")assert.equal(s.bucketYears,6);}
 });
 it("bounds >24 years to24 points and caps final year9999, supports early calendar years",()=>{const s=closed(Array.from({length:49},(_,i)=>trade(String(i),1,{tradingDay:`${9951+i}-01-01`}))).groups[0].series;assert.equal(s.bucketYears,3);assert.ok(s.points.length<=24);assert.equal(s.points.at(-1)!.end,"9999-12-31");const early=closed([trade("a",1,{tradingDay:"0001-02-01"}),trade("b",1,{tradingDay:"0001-03-01"})]).groups[0].series;assert.equal(early.points[0].end,"0001-02-28");});
 it("partial buckets/prefix remain unknown after later known data and reset at filtered start",()=>{
  const s=closed([trade("a",10,{tradingDay:"2026-01-01"}),trade("b",null,{tradingDay:"2026-01-01"}),trade("c",20,{tradingDay:"2026-01-02"})]).groups[0].series;assert.equal(s.points[0].state,"partial");assert.equal(s.points[0].knownSubtotalMinor,10);assert.equal(s.points[0].netMinor,null);assert.equal(s.points[1].netMinor,20);assert.equal(s.points[1].cumulativeMinor,null);assert.equal(s.points[1].cumulativeState,"partial");assert.equal(closed([trade("c",20,{tradingDay:"2026-01-02"})]).groups[0].series.points[0].cumulativeMinor,20);
 });
 it("uses recorded tradingDay across accounts/timezones and aggregates same-day ties",()=>{const g=closed([trade("a",10,{accountId:"east",tradingDay:"2026-01-01",closedAt:"2026-01-02T01:00:00Z"}),trade("b",20,{accountId:"west",tradingDay:"2026-01-01",closedAt:"2026-01-02T01:00:00Z"})]).groups[0];assert.equal(g.series.points.length,1);assert.equal(g.series.points[0].start,"2026-01-01");assert.equal(g.series.points[0].netMinor,30);});
 it("overflow never yields Infinity or restores cumulative after overflow",()=>{const s=closed([trade("a",Number.MAX_SAFE_INTEGER,{tradingDay:"2026-01-01"}),trade("b",1,{tradingDay:"2026-01-02"}),trade("c",-1,{tradingDay:"2026-01-03"})]).groups[0].series;assert.equal(s.points[1].cumulativeMinor,null);assert.equal(s.points[2].cumulativeMinor,null);assert.equal(s.points[2].cumulativeState,"unavailable");});
 it("bounds labels by Unicode code points and refuses oversized serialized scope without raw bodies",()=>{assert.equal(Array.from(summaryLabel("😀".repeat(161))).length,160);const c={...context(),account:"x".repeat(70000)};const r=aggregateTradesSummary([],c,null);assert.equal(r.state,"unavailable");if(r.state === "unavailable")assert.equal(r.reason,"payload-limit");const s=closed(Array.from({length:1000},(_,i)=>trade(String(i),i)));assert.ok(Buffer.byteLength(JSON.stringify(s))<=65536);assert.ok(!JSON.stringify(s).includes('"executions"'));});
});
