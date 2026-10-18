import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe,it } from "node:test";
import ts from "typescript";
import { projectTradeSetupLink } from "../lib/trading/trades-presentation.ts";
import * as navigation from "../lib/trades-navigation.ts";
const link={setupId:"setup_a",revision:2,associatedAt:"2026-01-01T00:00:00Z"};
describe("frozen setup navigation projection",()=>{
 it("absent link is null; active/archived navigation preserves frozen name and edited notice",()=>{
  assert.equal(projectTradeSetupLink(null,null,null),null);
  for(const status of ["active","archived"] as const)for(const revision of [2,3]){
   const p=projectTradeSetupLink(link,{name:"Old name"},{id:link.setupId,status,revision});assert.deepEqual(p,{setupId:"setup_a",revision:2,frozenName:"Old name",href:"/app/playbook/setup_a",state:status,currentRevision:revision,editedSince:revision>2});
  }
 });
 it("missing current setup cannot navigate,missing frozen name never uses today's name",()=>{
  assert.deepEqual(projectTradeSetupLink(link,{name:"Frozen"},null),{setupId:"setup_a",revision:2,frozenName:"Frozen",href:null,state:"missing",currentRevision:null,editedSince:null});
  const p=projectTradeSetupLink(link,null,{id:link.setupId,status:"active",revision:3});assert.equal(p?.frozenName,null);assert.equal(p?.editedSince,true);
 });
 it("rejects backwards revision and foreign linked identity",()=>{assert.throws(()=>projectTradeSetupLink(link,null,{id:link.setupId,status:"active",revision:1}),/integrity/);assert.throws(()=>projectTradeSetupLink(link,null,{id:"foreign",status:"active",revision:3}),/integrity/);});
});
function routeHarness(neighbourFailure:unknown=null){
 const source=readFileSync(new URL("../app/app/trades/[tradeId]/page.tsx",import.meta.url),"utf8");
 const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;
 const modules:Record<string,unknown>={};for(const match of compiled.matchAll(/require\("([^"]+)"\)/g))modules[match[1]]={};
 const reads:{uid:string;kind:string;id:string}[]=[],projections:unknown[]=[];
 const trade={id:"t",accountId:"a",setup:link,executions:[]};
 class TradesQueryUnavailable extends Error {}
 class MalformedTradeError extends Error {}
 const row={symbol:"AAPL",market:"stocks",direction:"long",status:"closed",tradingDay:"2026-10-08",openedAt:"2026-10-08T12:00:00Z",closedAt:"2026-10-08T12:01:00Z",account:{name:"Owned",timezone:"UTC",currency:"USD",capitalKind:"cash"},setup:{name:"Frozen",revision:2},net:{state:"known",amountMinor:10,currency:"USD",basis:"calculated"},resultLabel:"Net P&L",fillCount:0};
 const jsx=(type:unknown,props:unknown)=>({type,props});modules["react/jsx-runtime"]={jsx,jsxs:jsx};
 modules["@/lib/auth/session"]={getSessionUser:async()=>({uid:"owner"}),getRequestSessionUser:async()=>({uid:"owner"})};
 modules["@/lib/firestore/trades"]={MalformedTradeError,getTrade:async(uid:string,id:string)=>{reads.push({uid,kind:"trade",id});return trade;}};
 modules["@/lib/firestore/accounts"]={getAccount:async(uid:string,id:string)=>{reads.push({uid,kind:"account",id});return {id};}};
 modules["@/lib/firestore/setups"]={getSetupRevision:async(uid:string,id:string)=>{reads.push({uid,kind:"frozen",id});return {name:"Frozen"};},getSetup:async(uid:string,id:string)=>{reads.push({uid,kind:"current",id});return {id,status:"archived",revision:3};}};
 modules["@/lib/firestore/trades-view"]={TradesQueryUnavailable,validateTradeOrigin:async()=>null,tradeNeighbours:async()=>{if(neighbourFailure === "expected-index")throw new TradesQueryUnavailable("expected index");if(neighbourFailure)throw neighbourFailure;return {state:"matched",previousId:null,nextId:null};}};
 modules["@/lib/trading/trades-presentation"]={projectTradeSetupLink,projectTradeRow:()=>row,projectTradeBase:()=>({tabHrefs:{overview:"/overview"}}),projectTradeOverview:(_t:unknown,_r:unknown,_a:unknown,_h:unknown,setupLink:unknown)=>{projections.push(setupLink);return {setupLink};},assertPresentationBudget:()=>{}};
 modules["@/lib/trades-navigation"]=navigation;modules["@/lib/trading/formatting"]={describeTradeVolume:()=>"one trade"};modules["@/components/app/workspace-theme"]={workspaceTheme:async()=>"dark"};
 const exports:Record<string,unknown>={};runInNewContext(compiled,{exports,require:(name:string)=>modules[name],console});
 const run=(tab="overview")=>(exports.default as (v:unknown)=>Promise<unknown>)({params:Promise.resolve({tradeId:"t"}),searchParams:Promise.resolve({tab})});
 return {run,reads,projections,TradesQueryUnavailable};
}
describe("detail route exact boundaries",()=>{
 it("reads one additional owned current setup ONLY on Overview and projects frozen revision",async()=>{
  for(const tab of ["overview","chart","fills","journal"]){const h=routeHarness();await h.run(tab);assert.equal(h.reads.filter(r=>r.kind === "current").length,tab === "overview"?1:0);assert.ok(h.reads.every(r=>r.uid === "owner"));if(tab === "overview")assert.deepEqual(h.projections,[{setupId:"setup_a",revision:2,frozenName:"Frozen",href:"/app/playbook/setup_a",state:"archived",currentRevision:3,editedSince:true}]);}
 });
 it("catches only the typed expected neighbour failure and exposes unavailable state",async()=>{
  const h=routeHarness("expected-index");const output=await h.run();
  const serialized=JSON.stringify(output);assert.match(serialized,/"neighboursUnavailable":true/);
 });
 it("unexpected/precondition/ownership/integrity/permission neighbour failures propagate",async()=>{
  for(const error of [new Error("unexpected"),Object.assign(new Error("arbitrary failed-precondition"),{code:9}),Object.assign(new Error("permission"),{code:7}),new Error("ownership"),new Error("enrichment-proof-invalid")]){const h=routeHarness(error);await assert.rejects(h.run(),e=>e===error);}
 });
});
