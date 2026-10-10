import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe,it } from "node:test";
import ts from "typescript";
import * as navigation from "../lib/trades-navigation.ts";
import type { Trade } from "../lib/trading/trades.ts";
interface Stored {id:string;tradingDay:string;accountId:string;capitalKind:string;market:string;status:string;malformed?:boolean}
function harness(size=80){
  const records=new Map<string,Stored>();
  for(let i=0;i<size;i++)records.set(`t${String(i).padStart(5,"0")}`,{id:`t${String(i).padStart(5,"0")}`,tradingDay:`2026-10-${String(1+Math.floor(i/400)).padStart(2,"0")}`,accountId:i%2?"a":"b",capitalKind:i%3?"cash":"evaluation",market:i%5?"stocks":"futures",status:i%4?"closed":"open"});
  const reads:{cap:number;returned:number}[]=[],validated:string[]=[];let countCalls=0,failCount=false,queryError:unknown=null;
  const snapshot=(record:Stored|undefined,id:string)=>({id,exists:!!record,data:()=>record});
  type Q={filters:[string,string,unknown][];direction:string;cap:number;cursor:{day:string;id:string}|null};
  function query(uid:string,q:Q={filters:[],direction:"asc",cap:Infinity,cursor:null}){
    return {where:(field:string,operator:string,value:unknown)=>query(uid,{...q,filters:[...q.filters,[field,operator,value]]}),
      orderBy:(field:unknown,direction:string)=>query(uid,{...q,direction}),limit:(cap:number)=>query(uid,{...q,cap}),
      startAfter:(doc:unknown,id?:string)=>query(uid,{...q,cursor:typeof doc==="string"?{day:doc,id:id!}:{day:(doc as {data():Stored}).data().tradingDay,id:(doc as {id:string}).id}}),
      count:()=>({get:async()=>{countCalls++;if(failCount)throw Error("count offline");return {data:()=>({count:matching(uid,q).length})};}}),
      get:async()=>{if(queryError)throw queryError;let rows=matching(uid,q);const sign=q.direction==="desc"?-1:1;rows.sort((a,b)=>sign*((a.tradingDay<b.tradingDay?-1:a.tradingDay>b.tradingDay?1:0)||(a.id<b.id?-1:a.id>b.id?1:0)));if(q.cursor){const c=q.cursor;rows=rows.filter(r=>sign*((r.tradingDay<c.day?-1:r.tradingDay>c.day?1:0)||(r.id<c.id?-1:r.id>c.id?1:0))>0);}rows=rows.slice(0,q.cap);reads.push({cap:q.cap,returned:rows.length});return {docs:rows.map(r=>snapshot(r,r.id))};}};
  }
  function matching(uid:string,q:Q){return uid!=="owner"?[]:[...records.values()].filter(r=>q.filters.every(([field,op,v])=>op==="=="?r[field as keyof Stored]===v:op===">="?String(r[field as keyof Stored])>=String(v):String(r[field as keyof Stored])<=String(v)));}
  function filteredQuery(uid:string,filter:Record<string,unknown>){let q=query(uid);for(const [key,field] of [["accountId","accountId"],["capitalKind","capitalKind"],["market","market"],["status","status"],["fromTradingDay","tradingDay"],["toTradingDay","tradingDay"]])if(filter[key])q=q.where(field,key==="fromTradingDay"?">=":key==="toTradingDay"?"<=":"==",filter[key]);return q;}
  const modules:Record<string,unknown>={"server-only":{},"firebase-admin/firestore":{FieldPath:{documentId:()=>"__name__"}},"@/lib/trades-navigation":navigation,
    "@/lib/firestore/admin":{getAdminDb:()=>({collection:()=>({doc:(uid:string)=>({collection:()=>({doc:(id:string)=>({get:async()=>snapshot(uid==="owner"?records.get(id):undefined,id)})})})})})},
    "@/lib/firestore/accounts":{getAccount:async(uid:string,id:string)=>uid==="owner"&&["a","b"].includes(id)?{id}:null},
    "@/lib/firestore/trades":{filteredQuery,hydrate:async(_uid:string,docs:{id:string;data():Stored}[])=>docs.map(doc=>{const value=doc.data();if(value.malformed)throw Error("financial integrity");validated.push(doc.id);return {...value};})}};
  const exports:Record<string,unknown>={};runInNewContext(ts.transpileModule(readFileSync(new URL("../lib/firestore/trades-view.ts",import.meta.url),"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,require:(name:string)=>{assert.ok(name in modules,name);return modules[name];},URLSearchParams,console});
  return {repo:exports as typeof import("../lib/firestore/trades-view.ts"),records,reads,validated,countCalls:()=>countCalls,failCount:()=>{failCount=true;},failQuery:(error:unknown)=>{queryError=error;}};
}
const context=(values:Record<string,string>={})=>navigation.parseTradesContext(values).context;
describe("bounded Trades query service",()=>{
  it("traverses 8000 records beyond 200 pages exactly once, in either direction, without unbounded queries",async()=>{
    for(const sort of ["newest","oldest"]){const h=harness(8000);let c=context({sort}),pages=0;const seen:string[]=[];do{const page=await h.repo.listTradesView("owner",c);seen.push(...page.trades.map(t=>t.id));pages++;if(!page.nextHref)break;c=navigation.parseTradeReturnTo(page.nextHref)!;}while(pages<1000);assert.equal(pages,800);assert.equal(seen.length,8000);assert.equal(new Set(seen).size,8000);assert.equal(seen[0],sort==="newest"?"t07999":"t00000");assert.ok(h.reads.every(r=>r.cap<=11));}
  });
  it("supports 10/20/50, backwards pages and equal-day ties",async()=>{
    for(const size of [10,20,50])for(const sort of ["newest","oldest"]){const h=harness(80),first=await h.repo.listTradesView("owner",context({size:String(size),sort}));assert.equal(first.trades.length,size);assert.equal(first.previousHref,null);const second=await h.repo.listTradesView("owner",navigation.parseTradeReturnTo(first.nextHref)!);const previous=await h.repo.listTradesView("owner",navigation.parseTradeReturnTo(second.previousHref)!);assert.deepEqual([...previous.trades.map(t=>t.id)],[...first.trades.map(t=>t.id)]);assert.ok(h.reads.every(r=>r.cap<=size+1));}
  });
  it("resets missing, invalid, foreign and no-longer-matching anchors; integrity errors propagate",async()=>{
    for(const after of ["missing","foreign","bad/path"]){const h=harness();const page=await h.repo.listTradesView("owner",{...context(),after});assert.equal(page.context.after,null);assert.equal(page.trades.length,10);}
    const h=harness();const mismatch=await h.repo.listTradesView("owner",context({account:"a",after:"t00000"}));assert.equal(mismatch.cursorReset,true);
    h.records.get("t00001")!.malformed=true;await assert.rejects(h.repo.listTradesView("owner",context({after:"t00001"})),/financial integrity/);
  });
  it("intersects account/capital/market/status/account-day filters, forces positions status and validates account ownership",async()=>{
    const h=harness(800),c=context({view:"open",status:"closed",account:"b",capital:"cash",market:"stocks",from:"2026-10-02",to:"2026-10-02",size:"50"});const page=await h.repo.listTradesView("owner",c);assert.ok(page.trades.length);assert.ok(page.trades.every(t=>t.accountId==="b"&&t.capitalKind==="cash"&&t.market==="stocks"&&t.status==="open"&&t.tradingDay==="2026-10-02"));assert.equal((await h.repo.validateTradesContext("owner",context({account:"foreign"}))).account,null);assert.equal(await h.repo.validateTradeOrigin("owner",context({account:"foreign"})),null);await assert.rejects(h.repo.listTradesView("owner",context({from:"2026-10-02",to:"2026-10-01"})),/End day/);
  });
  it("count is one independent aggregation; a failure leaves valid paging",async()=>{const h=harness(),c=context({status:"open"}),count=await h.repo.countTradesView("owner",c);assert.equal(count.state,"known");assert.equal(h.countCalls(),1);assert.equal(h.reads.length,0);h.failCount();assert.equal((await h.repo.countTradesView("owner",c)).state,"unavailable");assert.equal((await h.repo.listTradesView("owner",c)).trades.length,10);});
  it("neighbours cross pages with exactly two one-result queries and preserve ends/context mismatch",async()=>{
    const h=harness(),c=context();const first=await h.repo.listTradesView("owner",c);h.reads.length=0;const lastOnPage=first.trades.at(-1)!;const n=await h.repo.tradeNeighbours("owner",lastOnPage,c);assert.equal(n.nextId,"t00069");assert.equal(n.previousId,"t00071");assert.deepEqual(h.reads.map(r=>r.cap),[1,1]);assert.equal((await h.repo.tradeNeighbours("owner",first.trades[0],c)).previousId,null);assert.equal((await h.repo.tradeNeighbours("owner",{...lastOnPage,status:"open"} as Trade,context({view:"closed"}))).state,"mismatch");assert.equal((await h.repo.listTradesView("foreign",context())).trades.length,0);
  });
});

it("supplies every equality subset/date direction index with implicit document-name ties",()=>{
  const indexes=JSON.parse(readFileSync(new URL("../firestore.indexes.json",import.meta.url),"utf8")).indexes as {collectionGroup:string;queryScope:string;fields:{fieldPath:string;order:string}[]}[];
  const equalities=["accountId","capitalKind","market","status"];
  for(let mask=1;mask<16;mask++)for(const order of ["ASCENDING","DESCENDING"]){
    const subset=equalities.filter((_,i)=>mask&(1<<i));
    assert.ok(indexes.some(index=>index.collectionGroup==="trades"&&index.queryScope==="COLLECTION"&&index.fields.length===subset.length+1&&index.fields.at(-1)?.fieldPath==="tradingDay"&&index.fields.at(-1)?.order===order&&subset.every(field=>index.fields.slice(0,-1).some(f=>f.fieldPath===field&&f.order==="ASCENDING"))),`${subset.join("+")} ${order}`);
  }
});


describe("exact query index failure classification",()=>{
 it("requires expected index diagnostics AND the exact failed-precondition code",()=>{
  const h=harness();
  for(const code of [9,"failed-precondition"])for(const diagnostic of ["The query requires an index. Create it here", "This query requires a composite index", "The index is not ready", "index xyz is currently building", "index abc is building"]){assert.equal(h.repo.isTradesIndexUnavailable({code,message:diagnostic}),true);assert.equal(h.repo.isTradesIndexUnavailable({code,details:diagnostic}),true);}
  for(const error of [{code:9,message:"arbitrary failed-precondition"},{code:9,message:"unavailable"},{code:7,message:"query requires an index"},{message:"query requires an index"},{code:9,message:"integrity failed"},{code:"9",message:"query requires an index"},null])assert.equal(h.repo.isTradesIndexUnavailable(error),false);
 });
 it("wraps only actual expected neighbour query failures preserving original cause",async()=>{
  const h=harness(),c=context(),first=await h.repo.listTradesView("owner",c);const error={code:9,message:"The query requires an index."};h.failQuery(error);
  await assert.rejects(h.repo.tradeNeighbours("owner",first.trades[0],c),failure=>failure instanceof h.repo.TradesQueryUnavailable&&failure.cause===error);
  for(const failure of [Object.assign(new Error("precondition"),{code:9}),Object.assign(new Error("permission"),{code:7}),new Error("unexpected")]){h.failQuery(failure);await assert.rejects(h.repo.tradeNeighbours("owner",first.trades[0],c),e=>e===failure);}
 });
 it("malformed anchor and neighbour financial validation remain integrity failures",async()=>{
  const h=harness(),c=context(),first=await h.repo.listTradesView("owner",c);h.records.get("t00078")!.malformed=true;await assert.rejects(h.repo.tradeNeighbours("owner",first.trades[0],c),/financial integrity/);h.records.get("t00079")!.malformed=true;await assert.rejects(h.repo.listTradesView("owner",context({after:"t00079"})),/financial integrity/);
 });
});
