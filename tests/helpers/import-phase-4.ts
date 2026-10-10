import {slice11Fixture,ok} from "./import-phase-3-slice-11.ts";
import {workerQueueId,sourceCleanupId} from "../../lib/trading/import/worker-contract.ts";
export {ok};
export const enabledWorkerConfig={IMPORT_WORKER_ENABLED:"true",IMPORT_WORKER_DEPLOYMENT_READY:"true",IMPORT_WORKER_SECRET:"a".repeat(64)};
export async function phase4Fixture(text?:string,beforeApprove?:(f:Awaited<ReturnType<typeof slice11Fixture>>)=>Promise<unknown>){const f=await slice11Fixture(undefined,text);await beforeApprove?.(f);const view=ok(await f.h.sessions.approveImportSessionPreview(f.uid,f.approvalRequest));return {...f,jobId:view.jobId,jobPath:`users/${f.uid}/imports/${view.jobId}`,queuePath:`_importWorkerQueue/${workerQueueId(f.uid,view.jobId)}`,cleanupPath:`_importSourceCleanup/${sourceCleanupId(f.uid,f.request.sessionId)}`,progressRequest:{version:1 as const,accountId:f.request.accountId,jobId:view.jobId}};}
/** Uses the real Date constructor for ISO parsing while controlling repository time. */
export async function withPhase4Clock<T>(start:string,work:(advance:(milliseconds:number)=>void,now:()=>number)=>Promise<T>):Promise<T>{const OriginalDate=Date;let time=OriginalDate.parse(start);class ClockDate extends OriginalDate{constructor(value?:string|number){super(value===undefined?time:value);}static now(){return time;}}globalThis.Date=ClockDate as DateConstructor;try{return await work(ms=>{time+=ms;},()=>time);}finally{globalThis.Date=OriginalDate;}}
export async function phase4Work(rounds=1,accountId="account"){
 const {reconstruct}=await import("../../lib/trading/import/reconstruct.ts");const base=Date.parse("2026-09-01T14:00:00.000Z");
 const rows=Array.from({length:rounds*2},(_,sequence)=>({sequence,symbol:"SYNTH",side:sequence%2?"sell" as const:"buy" as const,quantity:"1",price:sequence%2?"11":"10",at:new Date(base+sequence*60_000).toISOString(),feeMinor:0,externalId:null,orderId:null,reportedPnlMinor:null,sourceAccountRef:null,line:sequence+2,raw:{}}));
 return reconstruct(rows,accountId,"stocks",{}).trades.map(t=>({tradeId:t.tradeId,identities:t.sourceIdentities,input:{accountId,symbol:t.symbol,market:"stocks" as const,instrument:{market:"stocks" as const,settlementCurrency:"USD"},executions:t.executions,reportedNetPnlMinor:null,source:"import" as const,grouping:{strategy:"flat-to-flat" as const,version:1 as const}}}));
}
