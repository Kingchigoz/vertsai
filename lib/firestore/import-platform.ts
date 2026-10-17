import 'server-only';
import {getAdminDb} from '@/lib/firestore/admin';
import {decodeImportSessionRequest, type ImportSessionResult} from '@/lib/trading/import/session-contract';
import {decodeSetImportPlatformRequest, type ImportPlatformContext} from '@/lib/trading/import/platform-context';
import type {ImportSessionRecord} from '@/lib/trading/import/workflow-contract';
import {account, owned, refs, uidCheck, safe, fail, Refusal} from './import-session-internals';
function view(session: ImportSessionRecord): ImportPlatformContext {
  return {version:1,accountId:session.accountId,sessionId:session.sessionId,platformId:session.platformId??null,platformRevision:session.platformRevision??0};
}
export async function readImportPlatform(uid: string,input: unknown): Promise<ImportSessionResult<ImportPlatformContext>> {
  return safe(async()=>{
    uidCheck(uid);const request=decodeImportSessionRequest(input);if(!request.ok)throw new Refusal(request);
    return getAdminDb().runTransaction(async tx=>{
      await account(tx,uid,request.value.accountId,false);
      const session=await owned(tx,refs(uid).sessions.doc(request.value.sessionId),uid,request.value.accountId);
      if(!session)fail('session-not-found');
      return view(session);
    });
  });
}
export async function setImportPlatform(uid: string,input: unknown): Promise<ImportSessionResult<ImportPlatformContext>> {
  return safe(async()=>{
    uidCheck(uid);const decoded=decodeSetImportPlatformRequest(input);if(!decoded.ok)throw new Refusal(decoded);
    const request=decoded.value;
    return getAdminDb().runTransaction(async tx=>{
      await account(tx,uid,request.accountId,true);
      const ref=refs(uid).sessions.doc(request.sessionId),session=await owned(tx,ref,uid,request.accountId);
      if(!session)fail('session-not-found');
      if(!['awaiting-upload','reviewing','preview-ready'].includes(session.state))fail('session-state-conflict');
      const revision=session.platformRevision??0;
      if(revision!==request.expectedRevision)throw new Refusal({ok:false,code:'stale-revision',currentRevision:revision});
      if(session.platformId===request.platformId)return view(session);
      if(!Number.isSafeInteger(revision+1))fail('session-resource-limit');
      // Changing this revision invalidates private learning offers without altering trade interpretation.
      const next={...session,platformId:request.platformId,platformRevision:revision+1,updatedAt:new Date().toISOString()};
      tx.set(ref,next);
      return view(next);
    });
  });
}
