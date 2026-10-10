import assert from "node:assert/strict";
import {test} from "node:test";
import {phase5RepositoryFixture,phase5Fixture,withFinancialWrites,ok} from "./helpers/import-phase-5.ts";
import {evaluateGenericImport} from "../lib/trading/import/generic-evaluation.ts";
import {validateHistoricalFinancialEvidence} from "../lib/trading/import/financial-plan.ts";
import {financialInterpretationDigest,isFinancialInterpretation,isTradeFinancialKnowledge,tradeFinancialSignature,type TradeFinancialKnowledge,type FinancialEvidenceEnvelope} from "../lib/trading/financial-knowledge.ts";
for(const kind of ["desktop","reversal"] as const)test(`F5-03 A4 ${kind} archive deletes draft/source while exact interpretation independently replays`,async()=>withFinancialWrites(async()=>{
 const f=await phase5RepositoryFixture(kind),linked=ok(await f.h.sessions.approveImportSessionPreview(f.uid,f.approvalRequest));
 assert.equal((await f.h.jobs.resumeImportJob(f.uid,"account",linked.jobId)).state,"completed");
 ok(await f.h.retention.archiveImportSessionSource(f.uid,{version:1,...f.request,expectedRevision:1,acknowledgeSourceRemoval:true}));
 assert.equal([...f.h.store.keys()].some(p=>p===f.path||p.startsWith(f.path+"/")),false);
 const stored=[...f.h.store].filter(([p])=>/^users\/owner\/trades\/[^/]+$/.test(p));assert.equal(stored.length,kind==="desktop"?1:2);
 const readStart=f.h.reads.length;
 for(const [path]of stored){const trade=await f.h.trades.getTrade(f.uid,path.split("/").at(-1)!);assert.ok(trade?.financial?.sourceEvidence);const evidence=trade.financial.sourceEvidence;assert.ok(validateHistoricalFinancialEvidence(evidence));assert.deepEqual(evidence.interpretation.specification,f.mapping.specification);assert.deepEqual(evidence.interpretation.confirmations,[...f.confirmations].sort((a,b)=>a.confirmationRef.localeCompare(b.confirmationRef)));assert.equal(evidence.interpretation.accountContext.accountId,"account");assert.equal(evidence.interpretation.specification.time.format,kind==="desktop"?"yyyy-MM-dd hh:mm:ss a":"dd.MM.yyyy  HH:mm:ss");assert.equal(evidence.interpretation.specification.entries.find(e=>e.target==="financial.reportedNetPnl")?.transforms[0].kind,"canonical-money");if(kind==="reversal")assert.equal(evidence.observations.length,0);}
 assert.equal(f.h.reads.slice(readStart).some(p=>p.startsWith(f.path)),false);
 if(kind==="reversal"){const group=[...f.h.store].find(([p])=>p.includes("/importFinancialGroups/"))![1];assert.ok(validateHistoricalFinancialEvidence((group.descriptor as {evidence:unknown}).evidence));}
}));
test("F5-03 A4 closed persisted interpretation refuses tampered bindings even with a recomputed outer signature",()=>{
 const result=evaluateGenericImport(phase5Fixture().input,2),financial=result.normalizedPlan![0].input;
 assert.ok("financial" in financial);const original=financial.financial.sourceEvidence!;
 const cases:((e:FinancialEvidenceEnvelope)=>void)[]=[
 e=>{e.interpretation.specification={...e.interpretation.specification,entries:e.interpretation.specification.entries.filter(v=>v.target!=="quantityUnit")};},
 e=>{e.interpretation.schema={...e.interpretation.schema,columns:e.interpretation.schema.columns.map((c,i)=>i===0?{...c,header:"Other"}:c)};},
 e=>{e.interpretation.confirmations[0]={...e.interpretation.confirmations[0],acceptedValue:"forged"};},
 e=>{e.interpretation.confirmations.push(structuredClone(e.interpretation.confirmations[0]));},
 e=>{e.interpretation.confirmations=e.interpretation.confirmations.slice(1);},
 e=>{e.interpretation.workflowContext={...e.interpretation.workflowContext,sourcePrecision:{pricesAreExact:true,priceScale:2}};},
 e=>{e.interpretation.accountContext={...e.interpretation.accountContext,currency:"EUR"};},
 e=>{e.provenance.find(p=>p.target==="financial.reportedNetPnl")!.sourceLexemes=["120.00 EUR"];},
 ];
 for(const change of cases){const evidence=structuredClone(original);change(evidence);evidence.interpretation.interpretationDigest=financialInterpretationDigest(evidence.interpretation);assert.equal(validateHistoricalFinancialEvidence(evidence),false);const f:TradeFinancialKnowledge={...structuredClone(financial.financial),sourceEvidence:evidence};f.signature=tradeFinancialSignature(f);assert.equal(validateHistoricalFinancialEvidence(f.sourceEvidence),false);}
 const missing={...original.interpretation};Reflect.deleteProperty(missing,"specification");assert.equal(isFinancialInterpretation(missing),false);assert.equal(isFinancialInterpretation({...original.interpretation,extra:true}),false);assert.equal(isFinancialInterpretation({...original.interpretation,version:2}),false);
});
test("F5-03 A4 preflight rejects hostile and oversized closure and complete active/original snapshot",()=>{
 const f=evaluateGenericImport(phase5Fixture().input,2).normalizedPlan![0].input;assert.ok("financial" in f);const i=f.financial.sourceEvidence!.interpretation;
 let called=false;const hostile=Object.defineProperty({},"schema",{enumerable:true,get(){called=true;throw Error("getter");}});assert.equal(isFinancialInterpretation(hostile),false);assert.equal(called,false);
 const cycle:Record<string,unknown>={};cycle.self=cycle;assert.equal(isFinancialInterpretation(cycle),false);
 assert.equal(isFinancialInterpretation({...i,confirmations:Array.from({length:1025},()=>i.confirmations[0])}),false);
 assert.equal(isFinancialInterpretation({...i,specification:{...i.specification,ignoredColumns:Array.from({length:16385},(_,n)=>n)}}),false);
 const oversized={...i,confirmations:i.confirmations.map(c=>({...c,acceptedValue:"x".repeat(80000)}))};assert.equal(isFinancialInterpretation(oversized),false);
 const financial=structuredClone(f.financial);financial.originalSourceEvidence=structuredClone(financial.sourceEvidence);financial.sourceEvidence!.provenance[0].sourceLexemes=["x".repeat(160000)];financial.signature=tradeFinancialSignature(financial);assert.equal(isTradeFinancialKnowledge(financial),false);
});
