import assert from "node:assert/strict";
import {test} from "node:test";
import {phase5RepositoryFixture,withFinancialWrites,ok} from "./helpers/import-phase-5.ts";
import {digest} from "../lib/trading/import/event-identity.ts";
test("F5-10.01 both current acknowledgments and exact cross-session summary binding precede all publication",async()=>withFinancialWrites(async()=>{
 const f=await phase5RepositoryFixture(),before=digest([...f.h.store]);
 for(const request of [{...f.approvalRequest,acknowledgeSourceCharacteristics:false},{...f.approvalRequest,financialAcknowledgment:undefined},{...f.approvalRequest,financialAcknowledgment:{...f.approvalRequest.financialAcknowledgment,confirmed:false}},{...f.approvalRequest,financialAcknowledgment:{...f.approvalRequest.financialAcknowledgment,financialSummaryDigest:"a".repeat(64)}},{...f.approvalRequest,previewDigest:"b".repeat(64)},{...f.approvalRequest,sessionId:"00000000-0000-4000-8000-000000000006"}]){
  const result=await f.h.sessions.approveImportSessionPreview(f.uid,request);assert.equal(result.ok,false);assert.equal(digest([...f.h.store]),before);
 }
 const result=ok(await f.h.sessions.approveImportSessionPreview(f.uid,f.approvalRequest));assert.equal(result.version,2);assert.equal(result.committed,0);assert.equal([...f.h.store.keys()].some(p=>p.includes("/trades/")),false);
}));
test("F5-09.01 exact financial rollout flag refuses approval and later item writes while stored v2 replay remains readable",async()=>withFinancialWrites(async()=>{
 const f=await phase5RepositoryFixture();for(const flag of [undefined,"true","0"," 1","1 "]){if(flag===undefined)delete process.env.IMPORT_FINANCIAL_V2_WRITES_ENABLED;else process.env.IMPORT_FINANCIAL_V2_WRITES_ENABLED=flag;const before=digest([...f.h.store]);assert.equal((await f.h.sessions.approveImportSessionPreview(f.uid,f.approvalRequest)).ok,false);assert.equal(digest([...f.h.store]),before);}
 process.env.IMPORT_FINANCIAL_V2_WRITES_ENABLED="1";const linked=ok(await f.h.sessions.approveImportSessionPreview(f.uid,f.approvalRequest));const plan=digest([...f.h.store].filter(([p])=>p.includes("/plan/")));delete process.env.IMPORT_FINANCIAL_V2_WRITES_ENABLED;await assert.rejects(()=>f.h.jobs.resumeImportJob(f.uid,"account",linked.jobId),e=>e instanceof Error&&"code" in e&&e.code==="financial-writes-disabled");assert.equal([...f.h.store.keys()].some(p=>p.includes("/trades/")),false);assert.equal(digest([...f.h.store].filter(([p])=>p.includes("/plan/"))),plan);process.env.IMPORT_FINANCIAL_V2_WRITES_ENABLED="1";assert.equal((await f.h.jobs.resumeImportJob(f.uid,"account",linked.jobId)).state,"completed");
}));
test("F5-10.02 original snapshot recovery retains USD during current account drift and cannot authorize mutation",async()=>withFinancialWrites(async()=>{
 const f=await phase5RepositoryFixture(),accountPath="users/owner/accounts/account";f.h.put(accountPath,{...f.h.store.get(accountPath)!,currency:"EUR"});const before=digest([...f.h.store]);const recovered=await f.h.recoveryWorkflow.getImportSessionPreviewRecoveryForUser(f.uid,{version:1,...f.request});assert.ok(recovered.ok,JSON.stringify(recovered));if(recovered.ok){assert.equal(recovered.value.displayCurrency,"USD");assert.equal(recovered.value.preview.version,2);}assert.equal((await f.h.sessions.approveImportSessionPreview(f.uid,f.approvalRequest)).ok,false);assert.equal(digest([...f.h.store]),before);f.h.put(accountPath,{...f.h.store.get(accountPath)!,currency:"USD"});assert.equal((await f.h.sessions.approveImportSessionPreview(f.uid,f.approvalRequest)).ok,true);
}));
test("F5-10.05 v2 global summary covers more than100 trades while each public display page remains bounded",async()=>withFinancialWrites(async()=>{
 const header="Date/Time;Symbol;Side;Quantity;Net P/L;Price;";
 const rows=Array.from({length:102},(_,i)=>["2026-09-18 9:31:00 AM;SYM"+i+";Buy;1,100;120.00 USD;4.00;","2026-09-18 9:30:00 AM;SYM"+i+";Sell;1,100;-5.50 USD;4.11;"]).flat();
 const f=await phase5RepositoryFixture("desktop",undefined,"\uFEFF"+header+"\r\n"+rows.join("\r\n")+"\r\n");
 assert.equal(f.preview.version,2);assert.equal(f.preview.receipt.evaluatorVersion,2);if(f.preview.receipt.evaluatorVersion!==2)return;
 assert.equal(f.preview.receipt.counts.reconstructedTrades,102);assert.equal(f.preview.receipt.financialSummary.knownIndividualNet,102);assert.equal(f.preview.receipt.financialSummary.unknownTotalCost,102);assert.equal(f.preview.pageCount,2);
 const first=ok(await f.h.sessions.readImportSessionPreviewPage(f.uid,{version:1,...f.request,previewDigest:f.preview.previewDigest,pageIndex:0})),last=ok(await f.h.sessions.readImportSessionPreviewPage(f.uid,{version:1,...f.request,previewDigest:f.preview.previewDigest,pageIndex:1}));assert.equal(first.trades.length,100);assert.equal(last.trades.length,2);assert.ok(Buffer.byteLength(JSON.stringify(first))<=256000);assert.ok(Buffer.byteLength(JSON.stringify(last))<=256000);assert.equal([...f.h.store.keys()].some(p=>p.includes("/trades/")),false);
}));
