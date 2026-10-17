import assert from "node:assert/strict";
import {readFileSync,existsSync} from "node:fs";
import {createHash} from "node:crypto";
import {createRequire} from "node:module";
import {resolve,dirname,relative} from "node:path";
import {runInThisContext} from "node:vm";
import ts from "typescript";
import * as React from "react";
import * as jsx from "react/jsx-runtime";
import {parseRetainedImportSource,shardRetainedImportSource} from "../../lib/trading/import/retained-source.ts";
import {createEmptyImportMappingDraft,type ImportMappingDraft} from "../../lib/trading/import/mapping-draft.ts";
import {evaluateImportMappingDraft} from "../../lib/trading/import/mapping-workflow.ts";
import type {MappingEntry} from "../../lib/trading/import/mapping-spec.ts";
import type {TradingAccount} from "../../lib/trading/accounts.ts";
import {testAccount,importHarness} from "./import-firestore.ts";
export const P5_NOW="2026-10-07T12:00:00.000Z";
export function ok<T>(result:{ok:true;value:T}|{ok:false;code:string}):T{if(!result.ok)assert.fail(JSON.stringify(result));return result.value;}
export function phase5Fixture(kind:"desktop"|"reversal"="desktop",modify?:(draft:ImportMappingDraft)=>void,text?:string){
 const bytes=readFileSync(new URL(`../fixtures/import-phase-5-${kind}.csv`,import.meta.url));
 const source=ok(parseRetainedImportSource({text:text??bytes.toString("utf8"),filename:`${kind}.csv`,delimiter:null}));
 const column=(target:MappingEntry["target"],ordinal:number,transforms:MappingEntry["transforms"]=[]):MappingEntry=>({target,input:{kind:"column",ordinal,header:source.headers[ordinal]!},transforms,optional:false});
 const constant=(target:MappingEntry["target"],value:string):MappingEntry=>({target,input:{kind:"constant",value,confirmationRef:`constant:${target}`},transforms:[],optional:false});
 const money={kind:"canonical-money" as const,decimalSeparator:"." as const,groupingSeparator:"," as const,currency:"USD"};
 const draft:ImportMappingDraft={...createEmptyImportMappingDraft(),entries:[column("timestamp",0),constant("instrument.market","stocks"),column("instrument.symbol",1),constant("instrument.settlementCurrency","USD"),column("action",2),column("quantity",3,[{kind:"canonical-decimal",decimalSeparator:".",groupingSeparator:","}]),constant("quantityUnit","shares"),column("price",kind==="desktop"?5:4),column("financial.reportedNetPnl",kind==="desktop"?4:5,[money])],ignoredColumns:source.headers.flatMap((_,i)=>i>=6?[i]:[]),action:{mappings:[{sourceValue:"Buy",side:"buy",positionEffect:"unspecified"},{sourceValue:"Sell",side:"sell",positionEffect:"unspecified"}],quantitySign:"unsigned"},time:{format:kind==="desktop"?"yyyy-MM-dd hh:mm:ss a":"dd.MM.yyyy  HH:mm:ss",timezone:{kind:"confirmed",value:"America/New_York"},dstFold:"require-per-value"},currency:{source:"file",value:"USD",allowMixed:false},feeSemantics:{sign:"cost-positive",includes:"total-execution-cost"},financialSemantics:[{target:"financial.reportedNetPnl",scope:"execution",basis:"source-reported",authority:"authoritative",completeness:"complete"}],workflowContext:{version:1,rowGranularity:"execution",sourcePrecision:{pricesAreExact:false,priceScale:2},reportedPnlSplit:"unavailable"}};
 modify?.(draft);const pending=ok(evaluateImportMappingDraft({version:1,source,draft,confirmations:[]}));const confirmations=pending.confirmationRequests.map(r=>({...r,confirmedAt:P5_NOW}));
 const mapping=ok(evaluateImportMappingDraft({version:1,source,draft,confirmations}));assert.equal(mapping.readiness,"executable-mapping",JSON.stringify(mapping));
 const account={...structuredClone(testAccount),id:"account"} as TradingAccount;
 return {bytes,source,draft,confirmations,mapping,account,input:{version:1 as const,source,mapping,confirmations,workflowContext:draft.workflowContext!,account,knownFingerprints:[] as readonly(readonly[string,string])[],now:P5_NOW}};
}
export async function withFinancialWrites<T>(work:()=>Promise<T>):Promise<T>{const previous=process.env.IMPORT_FINANCIAL_V2_WRITES_ENABLED;process.env.IMPORT_FINANCIAL_V2_WRITES_ENABLED="1";try{return await work();}finally{if(previous===undefined)delete process.env.IMPORT_FINANCIAL_V2_WRITES_ENABLED;else process.env.IMPORT_FINANCIAL_V2_WRITES_ENABLED=previous;}}
export async function phase5RepositoryFixture(kind:"desktop"|"reversal"="desktop",modify?:(draft:ImportMappingDraft)=>void,text?:string,existing?:ReturnType<typeof importHarness>){
 const fixture=phase5Fixture(kind,modify,text),h=existing??importHarness(),uid="owner";if(!h.store.has("users/owner/accounts/account"))h.seed();const session=ok(await h.sessions.beginImportSession(uid,{accountId:"account",requestId:existing?"00000000-0000-4000-8000-000000000006":"00000000-0000-4000-8000-000000000005"}));const request={accountId:"account",sessionId:session.sessionId};const path=`users/${uid}/importSessions/${session.sessionId}`;
 ok(await h.sessions.acceptImportSessionSource(uid,request,ok(shardRetainedImportSource(fixture.source))));h.put(path+"/state/draft",{...h.store.get(path+"/state/draft")!,draft:fixture.draft,confirmations:fixture.confirmations});
 const preview=ok(await h.sessions.buildImportSessionPreview(uid,{version:1,...request,expectedRevision:1}));assert.equal(preview.version,2);assert.equal(preview.receipt.evaluatorVersion,2);if(preview.receipt.evaluatorVersion!==2)throw new Error("financial evaluator");
 const approvalRequest={version:1 as const,...request,expectedRevision:1,previewDigest:preview.previewDigest,acknowledgeSourceCharacteristics:true as const,financialAcknowledgment:{version:1 as const,financialSummaryDigest:preview.receipt.financialSummaryDigest,confirmed:true as const}};
 return {...fixture,h,uid,path,request,preview,approvalRequest};
}

/** Browser fixture data is produced solely by the real in-memory source/preview/engine path. */
export async function phase5BrowserModel(kind:"desktop"|"reversal",text?:string){
 const f=await phase5RepositoryFixture(kind,undefined,text),{realPort,controllerFor}=await import("./import-phase-3-slice-12.ts"),p=realPort(f.h,f.uid),c=controllerFor(p.port,f.request.sessionId);await c.initialize();assert.equal(c.getSnapshot().error,null,"initial preview recovery");let preview=structuredClone(c.getSnapshot());await c.returnToReview();assert.equal(c.getSnapshot().error,null,"return to review");const reviewing=structuredClone(c.getSnapshot());await c.preview();assert.equal(c.getSnapshot().error,null,"rebuilt preview");preview=structuredClone(c.getSnapshot());c.acknowledge(true);c.acknowledgeFinancial(true);await c.approve();assert.equal(c.getSnapshot().error,null,"approval");const completed=structuredClone(c.getSnapshot()),trades=[];
 for(const path of [...f.h.store.keys()].filter(path=>/^users\/owner\/trades\/[^/]+$/.test(path))){const trade=await f.h.trades.getTrade(f.uid,path.split("/").at(-1)!);assert.ok(trade?.financial);trades.push(trade);}
 const joined=await f.h.financialGroups.readFinancialGroups(f.uid,trades);assert.equal(joined.status,"available");
 const {tradeFinancialCoverage}=await import("../../lib/trading/financial-coverage.ts"),{monthStats}=await import("../../lib/trading/calendar-stats.ts"),{buildDataset}=await import("../../lib/insights/dataset.ts"),{runInsights}=await import("../../lib/insights/orchestrator.ts"),{memorySheet}=await import("../../lib/coach-memory.ts"),{tradeToEntryInput}=await import("../../lib/trading/trade-entry.ts");
 const coverage=tradeFinancialCoverage(trades,{currency:"USD",accountId:"account",scope:"lifetime",groups:joined.groups}),calendarStats=monthStats("2026-09",trades,{groups:joined.groups}),dataset=buildDataset(trades,[f.account],{},{truncated:false}),report=runInsights(dataset,{scope:{kind:"account",accountId:"account"},datasetVersion:"fixture-financial-v2",now:new Date(P5_NOW),previouslySeen:{}}),coachSheet=memorySheet({account:f.account,request:{analysis:"summary",period:{from:"2026-01-01",to:"2026-12-31",unit:"range",label:"retained fixture history",ongoing:false},symbol:null,setup:null},reads:[{trades,complete:true,total:trades.length,groups:joined.groups}],reviews:new Map(),reviewsRead:true,setupNames:new Map()}),editInput=tradeToEntryInput(trades[0],f.account.timezone,"USD");
 return{coverage,calendarStats:{...calendarStats,days:[...calendarStats.days]},report,coachSheet,editInput,preview,reviewing,completed,trades,groups:[...joined.groups.values()],account:f.account,operationProof:p.calls.map(call=>({method:call.method,fileFree:call.method==="upload"?false:!call.args.some(v=>v instanceof File||v instanceof FormData)})),sourceBytesSha:f.source.artifactDigest};
}
export type Phase5BrowserModels=Record<"desktop"|"reversal"|"crossDay",Awaited<ReturnType<typeof phase5BrowserModel>>>;

/** Test-only renderer: closed pure/UI graph, never action/auth/repository modules. */
export function loadPhase5Ui() {
 const root=process.cwd(),cache=new Map<string,unknown>(),require=createRequire(import.meta.url);
 const components=new Set(["CalendarStats","CalendarMonthStats","AccountProPanels","AccountMicroCharts","TradeForm"].map(n=>`components/app/${n}.tsx`));
 function load(name:string,parent=root):unknown {
  if(name==="react")return React;if(name==="react/jsx-runtime")return jsx;if(name==="lucide-react")return require(name);
  if(name==="next/link")return {__esModule:true,default:({children,...props}:React.AnchorHTMLAttributes<HTMLAnchorElement>)=>React.createElement("a",props,children)};
  if(name==="next/navigation")return {useRouter:()=>({push(){},refresh(){}})};
  const base=name.startsWith("@/")?resolve(root,name.slice(2)):resolve(parent,name),path=[base,base+".tsx",base+".ts"].find(p=>{try{return readFileSync(p).length>0;}catch{return false;}});assert.ok(path);
  const local=relative(root,path);assert.ok(components.has(local)||/^components\/ui\/(Button|Checkbox|Field|SectionLabel)\.tsx$/.test(local)||/^lib\/trading\/(?!import\/)([a-z-]+)\.ts$/.test(local)||/^lib\/trading\/import\/(canonical|contract-runtime|financial-observations)\.ts$/.test(local)||["lib/cn.ts","lib/trade-draft.ts","app/app/accounts/[accountId]/top-setups.ts"].includes(local),`Unsafe financial UI dependency ${local}`);
  if(cache.has(path))return cache.get(path);const exports={};cache.set(path,exports);const code=ts.transpileModule(readFileSync(path,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;runInThisContext(`(function(exports,require){${code}\n})`,{filename:path})(exports,(n:string)=>load(n,dirname(path)));return exports;
 }
 return {Calendar:load("@/components/app/CalendarStats") as typeof import("../../components/app/CalendarStats.tsx"),Form:load("@/components/app/TradeForm") as typeof import("../../components/app/TradeForm.tsx")};
}

export interface Phase5HashManifest {
 version:1;status:string;contract:{path:string;sha256:string};allowlist:{path:string;sha256:string};
 accepted_phase4_union:Record<string,string>;explicit_supersessions:Record<string,{old:string;new:string;reason:string}>;
 candidate_files:Record<string,string>;unchanged:Record<string,string>;source_baseline:{path:string;sha256:string};frozen_manifests:Record<string,string>;existing_changes:Record<string,{old:string;accepted_sha256:string|null;pre_definition_sha256:string;definition_implementation_base_sha256:string;current_implementation_base_sha256:string;new:string;reason:string}>;retired_historical:Record<string,{sha256:string;reason:string}>;
 scope_addenda:{id:string;addendum:{path:string;sha256:string};authorization:{path:string;sha256:string}}[];self_hash_excluded:true;
 administrative_scope_exceptions:{authorization:{path:string;sha256:string}}[];
}
export function phase5HashAuthority(){
 const hash=(path:string)=>createHash("sha256").update(readFileSync(path)).digest("hex");
 const contract=".agent/importer/PHASE_5_CONTRACT.md",allowlist=".agent/importer/PHASE_5_ALLOWLIST.json";
 assert.equal(hash(contract),"8eb4e3a3a1aec87dc5decc62a3d9e9ec7ce0499ecadff34303ee8876b9a2c55f");assert.equal(hash(allowlist),"a01bd9d25a4a4787cade0ea3ab16058b167d35deabb01a3121888041a604c148");
 const base=JSON.parse(readFileSync(allowlist,"utf8")) as {existing:{path:string}[];new:{path:string}[]},existing=new Set(base.existing.map(x=>x.path)),fresh=new Set(base.new.map(x=>x.path));
 const pins=[
 ["P5-A1","TEST_NARROWING","251f857eb230a205cf4b399389884c13b1bd5aff8e772f28dd5d89149191c312","e32c8a5e78cb14859235b585bfb55af2d04957f42aa1a2fa3662a5e90e825d42"],
 ["P5-A2","DESKTOP_INTERPRETATION","a7b0d69b982c29ababa53970bd0decb668313059fcdd21622849e9a61b11941c","5bd3e2504c0ab72da9b1f245c41843285915240ef2cfe3a87c4f6472fa5c9fb6"],
 ["P5-A3","REVERSAL_INTERPRETATION","10b6afb870b741035e22502b5ecb250721ee05f0c47759c98245fe8ea658a2db","1f850db8290bac90a485c779ae366169cb15576e7d6b980580451d4c521b84da"],
 ["P5-A4","INTERPRETATION_CLOSURE","b8b2aebf63c6b5dc6cbabdb2b2161caa3731dd38125716c453bc0efe6fc1b72b","5e5ff8a55f6316a3c19d3376d900aafcc6e34bde13f35582dae35bd4d7b68345"],
 ["P5-A5","COACH_MEMORY","bea025d819d2242cc041e814524292873ce9136ec82e410f1f64c242a325c434","4568f8dfcc48783de1b4992471bd6b64bb154f4acc5d2719bef89e992891802e"]
 ];
 const scope_addenda=pins.map(([id,name,addSha,authSha])=>{const addendum={path:`.agent/importer/PHASE_5_${name}_ADDENDUM.md`,sha256:addSha},authorization={path:`.agent/importer/PHASE_5_${name}_AUTHORIZATION.json`,sha256:authSha};assert.equal(hash(addendum.path),addSha);assert.equal(hash(authorization.path),authSha);const auth=JSON.parse(readFileSync(authorization.path,"utf8")) as {path?:string;additional_existing_paths?:{path:string}[];additional_new_paths?:{path:string}[];paths?:{path:string;additional_file_scope:boolean}[]};if(id==="P5-A1")existing.add(auth.path!);for(const p of auth.additional_existing_paths??[])existing.add(p.path);for(const p of auth.additional_new_paths??[])fresh.add(p.path);for(const p of auth.paths??[])if(p.additional_file_scope)existing.add(p.path);return{id,addendum,authorization};});
 const wiringPath=".agent/importer/PHASE_5_MECHANICAL_TEST_WIRING_AUTHORIZATION.json";
 const wiringSha="4c2207baa23659db745a3ba1091433cdbe07ed80559e1dbbfc2524c992f415f6";
 assert.equal(hash(wiringPath),wiringSha);
 const wiring=JSON.parse(readFileSync(wiringPath,"utf8")) as {extra_existing_path:string;paths:{path:string;patch:string;patch_sha256:string}[]};
 assert.equal(wiring.extra_existing_path,"tests/trade-paging.test.ts");
 assert.deepEqual(wiring.paths.map(p=>p.path),["tests/trade-paging.test.ts","tests/trade-validation.test.ts"]);
 for(const p of wiring.paths)assert.equal(hash(p.patch),p.patch_sha256);
 existing.add(wiring.extra_existing_path);
 const administrative_scope_exceptions=[{authorization:{path:wiringPath,sha256:wiringSha}}];
 const followonPath=".agent/importer/PHASE_5_FULL_MECHANICAL_TEST_FOLLOWON_AUTHORIZATION.json",followonSha="b87250a2168a4137f455bb115a97dd3b31b9f689ddc7d7c7883542580f24c946";
 assert.equal(hash(followonPath),followonSha);
 const followon=JSON.parse(readFileSync(followonPath,"utf8")) as {extra_existing_paths:string[];paths:{path:string;patch:string;patch_sha256:string}[]};
 assert.deepEqual(followon.extra_existing_paths,["tests/trade-review-repository.test.ts","tests/trade-setup-link.test.ts","tests/trade-playbook-ux.test.ts","tests/trades-ux.test.ts"]);
 assert.deepEqual(followon.paths.map(p=>p.path),followon.extra_existing_paths);
 for(const p of followon.paths){existing.add(p.path);assert.equal(hash(p.patch),p.patch_sha256);}
 administrative_scope_exceptions.push({authorization:{path:followonPath,sha256:followonSha}});
 return{hash,existing,fresh,scope_addenda,administrative_scope_exceptions};
}
/** Invert only exact pinned test hunks; never waive old source or assertion hashes. */
export function preFullMechanicalTestFollowonText(path:string,text:string):string {
 phase5HashAuthority();
 const authorization=JSON.parse(readFileSync(".agent/importer/PHASE_5_FULL_MECHANICAL_TEST_FOLLOWON_AUTHORIZATION.json","utf8")) as {paths:{path:string;patch:string;patch_sha256:string;pre_edit_sha256:string;proposed_post_sha256:string}[]};
 const record=authorization.paths.find(p=>p.path===path);assert.ok(record,path);
 const hashText=(value:string)=>createHash("sha256").update(value).digest("hex");assert.equal(hashText(text),record.proposed_post_sha256);
 const patch=readFileSync(record.patch,"utf8");assert.equal(hashText(patch),record.patch_sha256);
 const lines=patch.split("\n"),hunks:{start:number;old:string[];current:string[]}[]=[];
 for(let i=0;i<lines.length;){const header=/^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(lines[i]);if(!header){i++;continue;}const hunk={start:Number(header[1])-1,old:[] as string[],current:[] as string[]};i++;while(i<lines.length&&!lines[i].startsWith("@@ ")){const line=lines[i++];if(line.startsWith(" ")){hunk.old.push(line.slice(1));hunk.current.push(line.slice(1));}else if(line.startsWith("-"))hunk.old.push(line.slice(1));else if(line.startsWith("+"))hunk.current.push(line.slice(1));}hunks.push(hunk);}
 const prior=text.split("\n");for(const hunk of hunks.reverse()){assert.deepEqual(prior.slice(hunk.start,hunk.start+hunk.current.length),hunk.current);prior.splice(hunk.start,hunk.current.length,...hunk.old);}
 const result=prior.join("\n");assert.equal(hashText(result),record.pre_edit_sha256);return result;
}
/** Reverse only the pinned nine-line closed-loader patch; all prior test bytes remain authoritative. */
export function preMechanicalTestWiringText(path:string,text:string):string {
 const {hash}=phase5HashAuthority(),wiring=JSON.parse(readFileSync(".agent/importer/PHASE_5_MECHANICAL_TEST_WIRING_AUTHORIZATION.json","utf8")) as {paths:{path:string;current_sha256:string;proposed_post_sha256:string;patch:string;patch_sha256:string;added_lines:number}[]};
 const record=wiring.paths.find(p=>p.path===path);assert.ok(record,path);
 assert.equal(createHash("sha256").update(text).digest("hex"),record.proposed_post_sha256);
 assert.equal(hash(record.patch),record.patch_sha256);
 const lines=readFileSync(record.patch,"utf8").split("\n").filter(line=>line.startsWith("+")&&!line.startsWith("+++"));
 assert.equal(lines.length,9);assert.equal(record.added_lines,9);
 let prior=text;for(const line of lines){const insert=line.slice(1)+"\n";assert.equal(prior.split(insert).length,2);prior=prior.replace(insert,"");}
 assert.equal(createHash("sha256").update(prior).digest("hex"),record.current_sha256);
 return prior;
}
/** Explicit old→accepted Phase4→authorized Phase5 chain. No arbitrary hash override. */
export function currentPhase5Hash(path:string,prior:unknown):unknown {
 const manifestPath="tests/fixtures/import-phase-5-hashes.json";
 if(!existsSync(manifestPath))return prior;
 const authority=phase5HashAuthority(),manifest=JSON.parse(readFileSync(manifestPath,"utf8")) as Phase5HashManifest;
 assert.deepEqual(manifest.scope_addenda,authority.scope_addenda);assert.deepEqual(manifest.administrative_scope_exceptions,authority.administrative_scope_exceptions);assert.equal(manifest.accepted_phase4_union[path],prior,path);
 const record=manifest.explicit_supersessions[path];if(!record)return currentPhase6Hash(path,prior);
 assert.ok(authority.existing.has(path),path);assert.equal(record.old,prior,path);assert.match(record.new,/^[a-f0-9]{64}$/);assert.ok(record.reason.length>0);assert.equal(record.new,manifest.candidate_files[path],path);assert.equal(authority.hash(path),currentPhase6Hash(path,record.new),path);return currentPhase6Hash(path,record.new);
}

/** Actual financial edit Server Action + pure parser + actual in-memory repository; no live boundary. */
export function loadFinancialEditAction(h:ReturnType<typeof importHarness>){
 const root=process.cwd(),cache=new Map<string,unknown>(),native=createRequire(import.meta.url),revalidated:string[]=[];let signedIn=true;
 const forbidden=()=>{throw Error("Unrelated action boundary was invoked");};
 const mocks:Record<string,unknown>={"next/cache":{revalidatePath:(p:string)=>revalidated.push(p)},"next/navigation":{redirect:(p:string)=>{throw Error("redirect:"+p);}},"@/lib/auth/session":{getSessionUser:async()=>signedIn?{uid:"owner"}:null},"@/lib/billing/access":{requirePaidAccess:async()=>{},paidAccessRefusal:async()=>null},"@/lib/firestore/trades":h.trades,"@/lib/firestore/accounts":h.accounts,"@/lib/firestore/reviews":{MalformedReviewError:class extends Error{},ReviewConflictError:class extends Error{},ReviewTradeMissingError:class extends Error{},saveReview:forbidden},"@/lib/firestore/screenshots":{ScreenshotStorageError:class extends Error{},abandonScreenshotUpload:forbidden,deleteScreenshot:forbidden,finalizeScreenshotUpload:forbidden,purgeTradeScreenshots:forbidden,reserveScreenshotUpload:forbidden,signScreenshot:forbidden}};
 function load(name:string,parent=root):unknown{if(Object.hasOwn(mocks,name))return mocks[name];if(name.startsWith("node:"))return native(name);const base=name.startsWith("@/")?resolve(root,name.slice(2)):resolve(parent,name),path=[base,base+".ts"].find(p=>existsSync(p));assert.ok(path);const local=relative(root,path);assert.ok(local==="app/app/trades/actions.ts"||local.startsWith("lib/trading/"),`Unsafe financial edit dependency ${local}`);if(cache.has(path))return cache.get(path);const exports={};cache.set(path,exports);const code=ts.transpileModule(readFileSync(path,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;runInThisContext(`(function(exports,require){${code}\n})`,{filename:path})(exports,(n:string)=>load(n,dirname(path)));return exports;}
 return {actions:load("@/app/app/trades/actions") as typeof import("../../app/app/trades/actions.ts"),revalidated,signOut(){signedIn=false;}};
}

/** Only this exact approved record can supersede the foundations authorization. */
const PHASE6_UNION_RECORD={
 path:"lib/trading/import/workflow-contract.ts",
 source:"tests/fixtures/import-phase-6-hashes.json",
 field:"accepted_phase5_union",
 old:"e29775fbdd24b8a707508e988d70a182e858609a2b4682ad96aa26b397965bbb",
 new:"a5ac5d4f718e9c3cd5e00c030c9209d352557068978f9c5d046d73c906c8cd7a",
 reason:"King option A"
};

const PHASE6_SUPERSESSION_RECORD={
 path:"lib/trading/import/mapping-draft.ts",
 source:"tests/fixtures/import-phase-6-hashes.json",
 field:"explicit_supersessions.new",
 old:"535a61550a1b42b4edaf47cdf24bfa2ed501e2fac16360cee3061462ee903cd5",
 new:"f5c7fd1177c2f60f5e54481f46937a06f663a801b0e8c74cfe4bca9f456aa399",
 reason:"King option A"
};

export function phase6FoundationsExpectedHash(input:{path:string;source:string;authorized:string;actual:string;supersessions:unknown}):string {
 const record={
  path:"tests/import-phase-3-session-repository.test.ts",
  source:".agent/importer/PHASE_6_MECHANICAL_FOUNDATIONS_HASH_AUTHORIZATION.json",
  field:"expected_post_sha256",
  old:"bbed41ec07847e45cd5a17f4b41383c0a967c8f797ed4b37c4b2207af8636530",
  new:"692adce6208b7fbb23140f5423be6d2b9405c7c08e864e93d5980d1d681d8e70",
  reason:"IMP-V6-FIX: workflow-contract re-pin at line 381 approved by King under option A (Oct 16, 2026)"
 };
 assert.deepEqual(input.supersessions,[record,PHASE6_UNION_RECORD,PHASE6_SUPERSESSION_RECORD]);
 if(input.actual===input.authorized)return input.authorized;
 assert.equal(input.path,record.path);
 assert.equal(input.source,record.source);
 assert.equal(input.authorized,record.old);
 assert.equal(input.actual,record.new);
 return record.new;
}

/** Only this exact approved record can supersede the sealed Phase6 accepted_phase5_union entry. */
export function phase6AcceptedUnionHash(input:{path:string;source:string;accepted:unknown;prior:unknown;supersessions:unknown}):unknown {
 const [foundations]=Array.isArray(input.supersessions)?input.supersessions:[];
 assert.deepEqual(input.supersessions,[foundations,PHASE6_UNION_RECORD,PHASE6_SUPERSESSION_RECORD]);
 assert.equal((foundations as {field?:unknown}|undefined)?.field,"expected_post_sha256");
 if(input.accepted===input.prior)return input.prior;
 assert.equal(input.path,PHASE6_UNION_RECORD.path);
 assert.equal(input.source,PHASE6_UNION_RECORD.source);
 assert.equal(input.accepted,PHASE6_UNION_RECORD.old);
 assert.equal(input.prior,PHASE6_UNION_RECORD.new);
 return PHASE6_UNION_RECORD.new;
}

/** Only this exact approved record can advance a sealed Phase6 explicit_supersessions "new" hash. */
export function phase6SupersededFileHash(input:{path:string;source:string;sealed:unknown;actual:unknown;supersessions:unknown}):unknown {
 const [foundations]=Array.isArray(input.supersessions)?input.supersessions:[];
 assert.deepEqual(input.supersessions,[foundations,PHASE6_UNION_RECORD,PHASE6_SUPERSESSION_RECORD]);
 assert.equal((foundations as {field?:unknown}|undefined)?.field,"expected_post_sha256");
 if(input.actual===input.sealed)return input.sealed;
 assert.equal(input.path,PHASE6_SUPERSESSION_RECORD.path);
 assert.equal(input.source,PHASE6_SUPERSESSION_RECORD.source);
 assert.equal(input.sealed,PHASE6_SUPERSESSION_RECORD.old);
 assert.equal(input.actual,PHASE6_SUPERSESSION_RECORD.new);
 return PHASE6_SUPERSESSION_RECORD.new;
}

/** The next accepted baseline is immutable; only individually authorized Phase6
 * old→new records can advance a historical hash. No historical guard is waived. */
export function currentPhase6Hash(path:string,prior:unknown):unknown {
 const target="tests/fixtures/import-phase-6-hashes.json";if(!existsSync(target))return prior;
 const hash=(p:string)=>createHash("sha256").update(readFileSync(p)).digest("hex"),authorityPath=".agent/importer/PHASE_6_ALLOWLIST.json",adminPath=".agent/importer/PHASE_6_MECHANICAL_READER_POLICY_AUTHORIZATION.json",admin2Path=".agent/importer/PHASE_6_MECHANICAL_FOUNDATIONS_HASH_AUTHORIZATION.json";
 assert.equal(hash(authorityPath),"010b9238643fb21f2d32590b4f4ce4448dc228d3f230323aebd6bb4d228f8997");assert.equal(hash(adminPath),"6446c3cd8524754784e2db8ccd04746378369d54f5b0e7aa996289930ba8a33f");assert.equal(hash(admin2Path),"2190aba69cbbdbcacb0725c8c1a2e59d1afd0b0b2991c928a7e2615e8041bd53");
 const authority=JSON.parse(readFileSync(authorityPath,"utf8")) as {existing:{path:string}[]},admin=JSON.parse(readFileSync(adminPath,"utf8")) as {additional_existing_paths:{path:string}[]},admin2=JSON.parse(readFileSync(admin2Path,"utf8")) as {additional_existing_paths:{path:string}[];expected_post_sha256:string},allowed=new Set([...authority.existing,...admin.additional_existing_paths,...admin2.additional_existing_paths].map(value=>value.path));assert.equal(allowed.size,53);assert.deepEqual(admin.additional_existing_paths.map(value=>value.path),["lib/server/import-financial-policy.ts"]);assert.deepEqual(admin2.additional_existing_paths.map(value=>value.path),["tests/import-phase-3-session-repository.test.ts"]);assert.equal(hash("lib/server/import-financial-policy.ts"),"cc627a44eb9ae0782d3ecd9c4d2ba8db460933e6064d77d12a4946699f7186a9");assert.equal(hash(admin2.additional_existing_paths[0]!.path),phase6FoundationsExpectedHash({path:admin2.additional_existing_paths[0]!.path,source:admin2Path,authorized:admin2.expected_post_sha256,actual:hash(admin2.additional_existing_paths[0]!.path),supersessions:JSON.parse(readFileSync("tests/fixtures/imp-v6-fix-supersessions.json","utf8"))}));
 const manifest=JSON.parse(readFileSync(target,"utf8")) as {accepted_phase5_union:Record<string,string>;explicit_supersessions:Record<string,{old:string;new:string;reason:string}>;candidate_files:Record<string,string>};assert.equal(Object.keys(manifest.accepted_phase5_union).length,256);assert.equal(phase6AcceptedUnionHash({path,source:target,accepted:manifest.accepted_phase5_union[path],prior,supersessions:JSON.parse(readFileSync("tests/fixtures/imp-v6-fix-supersessions.json","utf8"))}),prior,path);
 const record=manifest.explicit_supersessions[path];if(!record)return prior;
 assert.ok(allowed.has(path),path);assert.equal(record.old,prior,path);assert.match(record.new,/^[a-f0-9]{64}$/);assert.notEqual(record.new,record.old,path);assert.ok(record.reason.length>0);assert.equal(record.new,manifest.candidate_files[path],path);const actual=hash(path);assert.equal(actual,phase6SupersededFileHash({path,source:target,sealed:record.new,actual,supersessions:JSON.parse(readFileSync("tests/fixtures/imp-v6-fix-supersessions.json","utf8"))}),path);return actual;
}
