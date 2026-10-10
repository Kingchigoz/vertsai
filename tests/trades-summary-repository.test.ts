import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { Readable } from "node:stream";
import { describe, it } from "node:test";
import ts from "typescript";
import * as navigation from "../lib/trades-navigation.ts";
import * as aggregation from "../lib/trading/trades-summary.ts";
import type { Trade } from "../lib/trading/trades.ts";

const ctx=(values:Record<string,string>={})=>navigation.parseTradesContext({view:"closed",...values}).context;
const epoch="2026-10-09T03:00:00.000Z";
const time=(nanoseconds=0,seconds=Date.parse(epoch)/1000)=>({seconds,nanoseconds,toDate:()=>new Date(seconds*1000+Math.floor(nanoseconds/1000000))});
const record=(i:number,extra:Record<string,unknown>={})=>({id:`t${i}`,accountId:i%2?"a":"b",currency:"USD",capitalKind:i%3?"cash":"funded",market:i%5?"stocks":"futures",status:i%4?"closed":"open",direction:"long",quantity:"1",remainingQuantity:i%4?"0":"1",symbol:"AAPL",openedAt:epoch,closedAt:epoch,tradingDay:i%2?"2026-10-08":"2026-10-09",netPnlMinor:i,grossPnlMinor:i,feesTotalMinor:0,pnlSource:"derived",setup:null,executions:[{}],...extra});
function load(source:string,modules:Record<string,unknown>) {
 const exports:Record<string,unknown>={};runInNewContext(ts.transpileModule(readFileSync(new URL(source,import.meta.url),"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,require:(name:string)=>{assert.ok(name in modules,name);return modules[name];},URLSearchParams,TextEncoder,Buffer,console});return exports;
}
class EnrichmentReadError extends Error {code:string;constructor(code:string){super(code);this.code=code;}}
const classifier=(error:unknown)=>!!error&&typeof error === "object"&&"code" in error&&error.code===9&&"message" in error&&String(error.message).includes("query requires an index");
function harness(size=80){
 const records=Array.from({length:size},(_,i)=>record(i));
 const probes:number[]=[],limits:number[]=[],scopes:unknown[]=[],hydrations:{uid:string;size:number}[]=[],labelReads:string[]=[];
 let countError:unknown=null,streamError:unknown=null,hydrateError:unknown=null,labelError:unknown=null,active=0,maxActive=0,destroyed=0,delivered=0,countOverride:number|null=null;
 function query(uid:string,filter:Record<string,unknown>,limit=Infinity){
  const matching=()=>uid!=="owner"?[]:records.filter(t=>(!filter.accountId||t.accountId===filter.accountId)&&(!filter.capitalKind||t.capitalKind===filter.capitalKind)&&(!filter.market||t.market===filter.market)&&(!filter.status||t.status===filter.status)&&(!filter.fromTradingDay||t.tradingDay>=String(filter.fromTradingDay))&&(!filter.toTradingDay||t.tradingDay<=String(filter.toTradingDay))).slice(0,limit);
  return {orderBy:()=>query(uid,filter,limit),limit:(n:number)=>{limits.push(n);return query(uid,filter,n);},count:()=>({get:async()=>{probes.push(limit);if(countError)throw countError;return {data:()=>({count:countOverride??matching().length})};}}),stream:()=>{
    const rows=matching();let index=0;
    return new Readable({objectMode:true,read(){if(streamError){this.destroy(streamError as Error);return;}if(index>=rows.length){this.push(null);return;}const value=rows[index++];delivered++;this.push({id:value.id,data:()=>value,readTime:time()});},destroy(error,callback){destroyed++;callback(error);}});
  }};
 }
 const repo=load("../lib/firestore/trades-summary.ts",{
  "server-only":{},"firebase-admin/firestore":{FieldPath:{documentId:()=>"__name__"}},"node:stream":{Readable},"@/lib/trades-navigation":navigation,"@/lib/trading/trades-summary":aggregation,
  "@/lib/firestore/accounts":{getAccount:async(uid:string,id:string)=>uid==="owner"&&["a","b"].includes(id)?{id}:null},
  "@/lib/firestore/trades-view":{isTradesIndexUnavailable:classifier,tradesViewQuery:(c:navigation.TradesListContext)=>({accountId:c.account,capitalKind:c.capital,market:c.market,status:c.view,fromTradingDay:c.from,toTradingDay:c.to})},
  "@/lib/firestore/import-enrichment-readers":{EnrichmentReadError},
  "@/lib/firestore/trades":{filteredQuery:(uid:string,filter:Record<string,unknown>)=>{scopes.push(filter);return query(uid,filter);},hydrate:async(uid:string,docs:{data():Trade}[])=>{hydrations.push({uid,size:docs.length});if(hydrateError)throw hydrateError;return docs.map(doc=>doc.data());}},
  "@/lib/firestore/setups":{getSetupRevision:async(uid:string,id:string,revision:number)=>{assert.equal(uid,"owner");labelReads.push(`${id}:${revision}`);active++;maxActive=Math.max(maxActive,active);await new Promise(resolve=>setImmediate(resolve));active--;if(labelError)throw labelError;return id==="missing"?null:{name:`Frozen ${id}:${revision}`};}}
 }) as typeof import("../lib/firestore/trades-summary.ts");
 return {repo,records,probes,limits,scopes,hydrations,labelReads,counts:()=>({destroyed,delivered,maxActive}),errors:(e:{count?:unknown;stream?:unknown;hydrate?:unknown;label?:unknown})=>{countError=e.count??null;streamError=e.stream??null;hydrateError=e.hydrate??null;labelError=e.label??null;},overrideCount:(n:number)=>{countOverride=n;}};
}
describe("complete snapshot summary repository budgets",()=>{
 it("admits exactly1000 with one capped count and one hydration;1001/8000 read no raw trade or join",async()=>{
  for(const n of [1000,1001,8000]){const h=harness(n);h.records.forEach(t=>t.status="closed");const r=await h.repo.getTradesSummary("owner",ctx());assert.deepEqual(h.probes,[1001]);assert.deepEqual(h.limits,[1001]);if(n===1000){assert.equal(r.state,"ready");if(r.state === "ready"){assert.equal(r.summary.scope.matchingTrades,1000);assert.equal(r.summary.scope.asOf,epoch);}assert.deepEqual(h.hydrations,[{uid:"owner",size:1000}]);}else{assert.equal(r.state,"unavailable");if(r.state === "unavailable")assert.equal(r.reason,"scope-too-large");assert.equal(h.counts().delivered,0);assert.equal(h.hydrations.length,0);assert.equal(h.labelReads.length,0);}}
 });
 it("snapshot membership wins over count disagreement and overflow destroys consumer before hydration",async()=>{
  const h=harness(1001);h.records.forEach(t=>t.status="closed");h.overrideCount(1000);const r=await h.repo.getTradesSummary("owner",ctx());assert.equal(r.state,"unavailable");assert.equal(h.hydrations.length,0);assert.ok(h.counts().destroyed);assert.equal(h.counts().delivered,1001);
  const small=harness(12);small.records.forEach(t=>t.status="closed");small.overrideCount(1000);const ready=await small.repo.getTradesSummary("owner",ctx());assert.equal(ready.state,"ready");if(ready.state === "ready")assert.equal(ready.summary.scope.matchingTrades,12);
 });
 it("enforces byte and execution admission while cancelling/releasing rejected scopes",async()=>{
  for(const extra of [{executions:Array.from({length:20001},()=>({}))},{evidence:"x".repeat(17*1024*1024)}]){const h=harness(1);Object.assign(h.records[0],extra,{status:"closed"});const r=await h.repo.getTradesSummary("owner",ctx());assert.equal(r.state,"unavailable");if(r.state === "unavailable")assert.equal(r.reason,"resource-limit");assert.equal(h.hydrations.length,0);assert.ok(h.counts().destroyed);}
 });
 it("complete snapshot has no cursor/sort/size membership and is different from visible10",async()=>{
  const h=harness(80);h.records.forEach(t=>t.status="closed");const a=await h.repo.getTradesSummary("owner",ctx());const b=await h.repo.getTradesSummary("owner",ctx({sort:"oldest",size:"50",after:"foreign"}));assert.equal(a.state,"ready");assert.equal(b.state,"ready");if(a.state === "ready"&&b.state === "ready"){assert.equal(a.summary.scope.includedTrades,80);assert.equal(JSON.stringify(a),JSON.stringify(b));}assert.ok(h.scopes.every(scope=>!("after" in (scope as object))));
 });
 it("intersects every account/capital/market/date/openclosed filter without summary widening",async()=>{
  const h=harness(160);
  for(const view of ["open","closed"])for(const account of ["a","b"])for(const capital of ["cash","funded"])for(const market of ["stocks","futures"])for(const day of ["2026-10-08","2026-10-09"]){const expected=h.records.filter(t=>t.status===view&&t.accountId===account&&t.capitalKind===capital&&t.market===market&&t.tradingDay===day).length;const r=await h.repo.getTradesSummary("owner",ctx({view,account,capital,market,from:day,to:day}));assert.equal(r.state,"ready");if(r.state === "ready")assert.equal(r.summary.scope.matchingTrades,expected);}
 });
 it("refuses foreign/missing account, invalid range and Log before any query; empty asOf null",async()=>{
  const h=harness();for(const c of [ctx({account:"foreign"}),ctx({account:"missing"}),{...ctx(),account:"bad/path"},ctx({from:"2026-10-09",to:"2026-10-08"}),ctx({view:"log"})])await assert.rejects(h.repo.getTradesSummary("owner",c));assert.equal(h.scopes.length,0);const r=await h.repo.getTradesSummary("foreign",ctx());assert.equal(r.state,"ready");if(r.state === "ready"){assert.equal(r.summary.scope.asOf,null);assert.equal(r.summary.scope.matchingTrades,0);}
 });
 it("index and recognized query transport failures degrade only at query await",async()=>{
  for(const error of [{code:9,message:"query requires an index"},{code:14},{code:"deadline-exceeded"}])for(const location of ["count","stream"]){const h=harness();h.errors({[location]:error});const r=await h.repo.getTradesSummary("owner",ctx());assert.equal(r.state,"unavailable");assert.equal(h.hydrations.length,0);assert.equal(h.counts().delivered,0);}
  for(const error of [Object.assign(new Error("other precondition"),{code:9}),Object.assign(new Error("permission"),{code:7}),new Error("unexpected")]){const h=harness();h.errors({count:error});await assert.rejects(h.repo.getTradesSummary("owner",ctx()),e=>e===error);}
 });
 it("one request-wide hydrate retains all integrity/security/proof failures as errors",async()=>{
  for(const error of [new Error("malformed account"),new Error("foreign association"),new Error("invalid day"),new EnrichmentReadError("enrichment-proof-invalid"),Object.assign(new Error("hydrate permission"),{code:7}),Object.assign(new Error("hydrate index"),{code:9})]){const h=harness();h.errors({hydrate:error});await assert.rejects(h.repo.getTradesSummary("owner",ctx()),e=>e===error);assert.equal(h.hydrations.length,1);}
  const h=harness();h.errors({hydrate:new EnrichmentReadError("enrichment-resource-limit")});const r=await h.repo.getTradesSummary("owner",ctx());assert.equal(r.state,"unavailable");if(r.state === "unavailable")assert.equal(r.reason,"resource-limit");
 });
 it("reads only deduplicated top frozen revisions,at most40/concurrency4; missing label stays explicit",async()=>{
  const h=harness(80);h.records.forEach((t,i)=>Object.assign(t,{status:"closed",currency:`C${Math.floor(i/10)}`,capitalKind:"cash",setup:{setupId:`s${i%10}`,revision:1}}));const r=await h.repo.getTradesSummary("owner",ctx());assert.equal(r.state,"ready");assert.equal(h.labelReads.length,5);assert.equal(h.counts().maxActive,4);
  const forty=harness(40);forty.records.forEach((t,i)=>Object.assign(t,{status:"closed",currency:`C${Math.floor(i/5)}`,capitalKind:"cash",setup:{setupId:`s${i}`,revision:1}}));assert.equal((await forty.repo.getTradesSummary("owner",ctx())).state,"ready");assert.equal(forty.labelReads.length,40);assert.equal(forty.counts().maxActive,4);
  const missing=harness(1);Object.assign(missing.records[0],{status:"closed",setup:{setupId:"missing",revision:1}});const m=await missing.repo.getTradesSummary("owner",ctx());assert.equal(m.state,"ready");if(m.state === "ready"&&m.summary.kind === "closed")assert.equal(m.summary.groups[0].bySetup.items[0].labelState,"unavailable");
  const malformed=harness(1);Object.assign(malformed.records[0],{status:"closed",setup:{setupId:"s",revision:1}});const error=new Error("malformed revision");malformed.errors({label:error});await assert.rejects(malformed.repo.getTradesSummary("owner",ctx()),e=>e===error);
 });
 it("refuses more than eight financial groups and never fans out setup histories",async()=>{const h=harness(9);h.records.forEach((t,i)=>Object.assign(t,{status:"closed",currency:`C${i}`}));const r=await h.repo.getTradesSummary("owner",ctx());assert.equal(r.state,"unavailable");assert.equal(h.labelReads.length,0);});
 it("stream prematurely closing/errors settles, destroys consumer,late delivery cannot recover",async()=>{
  const h=harness();const stream=new Readable({objectMode:true,read(){this.destroy();}});await assert.rejects(h.repo.readSummaryStream(stream),/aborted/);
  const error=new Error("broken stream");const broken=new Readable({objectMode:true,read(){this.destroy(error);}});await assert.rejects(h.repo.readSummaryStream(broken),e=>e===error);assert.equal(broken.destroyed,true);
 });
 it("accepts equal or increasing exact readTimes and exposes the latest admitted document ISO",async()=>{
  const h=harness(),seconds=Date.parse(epoch)/1000;
  for(const timestamps of [[time(0),time(0)],[time(0),time(100)],[time(999999),time(1000000)],[time(999999999),time(0,seconds+1)],[time(0),time(0,seconds+3)]]){
   const stream=Readable.from(timestamps.map((readTime,i)=>({id:String(i),data:()=>record(i),readTime})));
   const result=await h.repo.readSummaryStream(stream);assert.equal(result.state,"admitted");
   if(result.state === "admitted"){assert.equal(result.docs.length,2);assert.equal(result.asOf,timestamps.at(-1)!.toDate().toISOString());}
  }
 });
 it("rejects exact timestamp regressions within one millisecond and across seconds",async()=>{
  const h=harness(),seconds=Date.parse(epoch)/1000;
  for(const timestamps of [[time(200),time(100)],[time(0,seconds+1),time(999999999,seconds)],[time(0,seconds+3),time(0,seconds)]]){
   const stream=Readable.from(timestamps.map((readTime,i)=>({id:String(i),data:()=>record(i),readTime})));
   await assert.rejects(h.repo.readSummaryStream(stream),/read time regressed/);assert.equal(stream.destroyed,true);
  }
 });
});
