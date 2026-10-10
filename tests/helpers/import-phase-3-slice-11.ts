import assert from "node:assert/strict";
import { slice10PublishedFixture,slice10RepositoryFixture,slice10Fixture } from "./import-phase-3-slice-10.ts";
import { shardRetainedImportSource } from "../../lib/trading/import/retained-source.ts";
import type { ImportMappingDraft } from "../../lib/trading/import/mapping-draft.ts";
export function ok<T>(result:{ok:true;value:T}|{ok:false;code:string}):T{assert.ok(result.ok,JSON.stringify(result));return result.value;}
export type Slice11Fixture=Awaited<ReturnType<typeof slice11Fixture>>;
export async function slice11Fixture(modify?:(draft:ImportMappingDraft)=>void,text?:string){
  const f=await slice10PublishedFixture(modify,text);
  const approvalRequest={version:1 as const,...f.request,expectedRevision:1,previewDigest:f.view.previewDigest,acknowledgeSourceCharacteristics:true as const};
  const handoffRequest={version:1 as const,...f.request};
  const saveRequest={version:1 as const,...f.request,expectedRevision:1,label:"Exact reusable draft"};
  return {...f,approvalRequest,handoffRequest,saveRequest};
}
export const slice11ReviewFixture=slice10RepositoryFixture;
export async function secondSession(f:Slice11Fixture,text?:string,accountId=f.request.accountId){
  if(accountId!==f.request.accountId)f.h.seed(f.uid,accountId);
  const begun=ok(await f.h.sessions.beginImportSession(f.uid,{accountId,requestId:"00000000-0000-4000-8000-000000000002"}));
  const fresh=slice10Fixture(text);const bundle=ok(shardRetainedImportSource(fresh.source));const request={accountId,sessionId:begun.sessionId};
  ok(await f.h.sessions.acceptImportSessionSource(f.uid,request,bundle));
  const path=`users/${f.uid}/importSessions/${begun.sessionId}`;
  f.h.put(`${path}/state/draft`,{...f.h.store.get(`${path}/state/draft`)!,draft:fresh.draft,confirmations:fresh.confirmations});
  return {request,path,source:fresh.source,buildRequest:{version:1,...request,expectedRevision:1},saveRequest:{version:1,...request,expectedRevision:1,label:"Second snapshot"}};
}
export async function confirmCurrent(f:Slice11Fixture,request=f.request){
  const read=ok(await f.h.sessions.readImportSessionReview(f.uid,request));
  const requests=read.report.review.evaluation.confirmationRequests;
  let revision=read.session.draftRevision;
  for(const confirmation of requests){
    const result=ok(await f.h.sessions.applyImportSessionReview(f.uid,{...request,command:{version:1,kind:"confirmation",expectedRevision:revision,command:{version:1,kind:"accept",confirmationRef:confirmation.confirmationRef,schemaFingerprint:confirmation.schemaFingerprint,mappingDigest:confirmation.mappingDigest,mappingRevision:confirmation.mappingRevision}}}));revision=result.session.draftRevision;
  }
  return revision;
}
export const storeSnapshot=(f:{h:Slice11Fixture["h"]})=>structuredClone([...f.h.store]);
export function assertNoExecutionWrites(paths:readonly string[]){assert.ok(paths.every(path=>!/(\/trades\/|\/items\/|\/executionClaims\/|\/rollups\/)/.test(path)),JSON.stringify(paths));}
