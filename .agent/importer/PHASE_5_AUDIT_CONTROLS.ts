import assert from 'node:assert/strict';
import {phase5RepositoryFixture,withFinancialWrites,ok} from '../../tests/helpers/import-phase-5.ts';
await withFinancialWrites(async()=>{
 const f=await phase5RepositoryFixture('reversal');const job=ok(await f.h.sessions.approveImportSessionPreview(f.uid,f.approvalRequest));await f.h.jobs.resumeImportJob(f.uid,'account',job.jobId);
 const p=[...f.h.store.keys()].find(p=>/^users\/owner\/trades\/[^/]+$/.test(p))!;const t=(await f.h.trades.getTrade(f.uid,p.split('/').at(-1)!))!;
 f.h.put('users/owner/accounts/destination',{...f.account});
 const input={accountId:'destination',setupId:null,market:t.market,symbol:t.symbol,instrument:structuredClone(t.instrument),executions:structuredClone(t.executions),otherFeesMinor:t.otherFeesMinor,journal:structuredClone(t.journal),pnlMethod:t.pnlMethod,financialMode:'preserve-unavailable' as const,financialEditAcknowledgment:true as const};
 await f.h.trades.updateTrade(f.uid,t.id,input,t.revision);const moved=(await f.h.trades.getTrade(f.uid,t.id))!;
 assert.ok(await f.h.financialGroups.readHistoricalFinancialGroup(f.uid,moved));
 f.h.put('users/owner/accounts/account',undefined);const start=f.h.reads.length;const historical=await f.h.financialGroups.readHistoricalFinancialGroup(f.uid,moved);
 console.log(JSON.stringify({control:'historical group after original account removal',returned:historical!==null,memberCount:historical?.descriptor.memberTradeIds.length,reads:f.h.reads.slice(start)}));
});
await withFinancialWrites(async()=>{
 const f=await phase5RepositoryFixture();const job=ok(await f.h.sessions.approveImportSessionPreview(f.uid,f.approvalRequest));await f.h.jobs.resumeImportJob(f.uid,'account',job.jobId);
 const ap='users/owner/accounts/account';const account={...f.h.store.get(ap)!};delete account.tradeFinancialMutationToken;f.h.put(ap,account);
 f.h.onRead(p=>{if(p==='users/owner/trades')f.h.put(ap,undefined);});
 console.log(JSON.stringify({control:'legacy-absent token account removed during aggregation',result:await f.h.trades.accountPerformanceTotals(f.uid,'account'),accountStillExists:f.h.store.has(ap)}));
});
