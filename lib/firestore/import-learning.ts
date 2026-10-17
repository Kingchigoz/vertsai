import 'server-only';
import {createHmac,randomUUID} from 'node:crypto';
import {FieldPath} from 'firebase-admin/firestore';
import {getAdminDb} from '@/lib/firestore/admin';
import {hasOnlyKeys,inspectBoundedJson,isPlainRecord} from '@/lib/trading/import/contract-runtime';
import {decodeOfferSharedImportLayoutRequest,type SharedImportLayoutOffer} from '@/lib/trading/import/learning-contract';
import {ImportLearningCapacityError,createImportLearningTally,decodeImportLearningTally,currentSharedImportLayout,recordImportLearningExposure,updateImportLearningTally,type ImportLearningTally} from '@/lib/trading/import/learning-tally';
import {decodeSharedImportLayout,projectSharedImportLayout,sharedImportChangedColumns,sharedImportCohortId,sharedImportVariantId,type SharedImportLayout} from '@/lib/trading/import/shared-layout';
import type {ImportSessionResult,LoadedImportSession} from '@/lib/trading/import/session-contract';
import type {GenericImportEvaluation} from '@/lib/trading/import/generic-evaluation';
import type {ImportSessionRecord} from '@/lib/trading/import/workflow-contract';
import {account,owned,refs,uidCheck,safe,fail,Refusal} from './import-session-internals';
type Tx=FirebaseFirestore.Transaction;
type Write={ref:FirebaseFirestore.DocumentReference;data:FirebaseFirestore.DocumentData};
const hex=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
function exact(v:unknown,keys:readonly string[]):v is Record<string,unknown>{return !inspectBoundedJson(v)&&isPlainRecord(v)&&hasOnlyKeys(v,keys)&&Object.keys(v).length===keys.length;}
function cohortRef(id:string){return getAdminDb().collection('importLearningCohorts').doc(id);}
function privateRecords(uid:string,kind:'votes'|'exposures'){return getAdminDb().collection('users').doc(uid).collection('importLearningPrivate').doc(kind).collection('cohorts');}
function offerRef(uid:string,sessionId:string){return refs(uid).sessions.doc(sessionId).collection('learningOffers').doc('current');}
function readTally(value:unknown,cohortId:string):ImportLearningTally {
  const decoded=decodeImportLearningTally(value);if(!decoded||decoded.cohortId!==cohortId)fail('session-record-invalid');return decoded;
}
interface PrivateOffer {version:1;platformRevision:number;artifactDigest:string;retainedDigest:string;cohortId:string;epoch:number;layout:SharedImportLayout}
function decodePrivateOffer(input:unknown):PrivateOffer|null {
  if(!exact(input,['version','platformRevision','artifactDigest','retainedDigest','cohortId','epoch','layout'])||input.version!==1||!Number.isSafeInteger(input.platformRevision)||Number(input.platformRevision)<1||!Number.isSafeInteger(input.epoch)||Number(input.epoch)<1||!hex(input.artifactDigest)||!hex(input.retainedDigest)||!hex(input.cohortId))return null;
  const layout=decodeSharedImportLayout(input.layout);return layout&&sharedImportCohortId(layout)===input.cohortId?{version:1,platformRevision:Number(input.platformRevision),artifactDigest:input.artifactDigest,retainedDigest:input.retainedDigest,cohortId:input.cohortId,epoch:Number(input.epoch),layout}:null;
}
function exposure(value:unknown):{version:1;corrected:boolean;columns:readonly number[]}|null {
  if(!exact(value,['version','corrected','columns'])||value.version!==1||typeof value.corrected!=='boolean'||!Array.isArray(value.columns)||value.columns.length>128||value.columns.some(n=>!Number.isSafeInteger(n)||Number(n)<0||Number(n)>=128)||new Set(value.columns).size!==value.columns.length||!value.corrected&&value.columns.length>0)return null;
  return value as unknown as {version:1;corrected:boolean;columns:readonly number[]};
}
function transitionWrites(before:ImportLearningTally,after:ImportLearningTally):Write[] {
  if(before.status===after.status)return [];
  // Count-only logs deliberately contain no cohort, platform, header, identity, or marker.
  return [{ref:getAdminDb().collection('importLearningTransitions').doc(randomUUID()),data:{version:1,from:before.status,to:after.status,voters:after.voters,offered:after.offered,corrected:after.corrected,maxColumnCorrections:Math.max(0,...after.columnCorrections)}}];
}
/** Serving an offer is a paid, authenticated write. It never mutates the mapping or confirms it. */
export async function offerSharedImportLayout(uid:string,input:unknown):Promise<ImportSessionResult<SharedImportLayoutOffer|null>> {
  return safe(async()=>{
    uidCheck(uid);const decoded=decodeOfferSharedImportLayoutRequest(input);if(!decoded.ok)throw new Refusal(decoded);const request=decoded.value;
    return getAdminDb().runTransaction(async tx=>{
      await account(tx,uid,request.accountId,true);const ref=refs(uid).sessions.doc(request.sessionId),session=await owned(tx,ref,uid,request.accountId);
      if(!session)fail('session-not-found');if(!['reviewing','preview-ready'].includes(session.state))fail('session-state-conflict');
      if((session.platformRevision??0)!==request.platformRevision)throw new Refusal({ok:false,code:'stale-revision',currentRevision:session.platformRevision??0});
      if(!session.platformId||!session.source)return null;
      const cohortId=sharedImportCohortId({platformId:session.platformId,structuralSchemaFingerprint:session.source.fingerprint.structural}),target=cohortRef(cohortId),doc=await tx.get(target);
      if(!doc.exists)return null;const tally=readTally(doc.data(),cohortId),layout=currentSharedImportLayout(tally);if(!layout)return null;
      // Exact structural match and platform are rechecked, never a matching/fuzzy fingerprint.
      if(layout.platformId!==session.platformId||layout.structuralSchemaFingerprint!==session.source.fingerprint.structural)fail('session-record-invalid');
      const servedRef=privateRecords(uid,'exposures').doc(`${cohortId}-${tally.epoch}`),served=await tx.get(servedRef),receiptRef=offerRef(uid,session.sessionId);
      const oldReceipt=await tx.get(receiptRef);if(oldReceipt.exists&&!decodePrivateOffer(oldReceipt.data()))fail('session-record-invalid');
      if(served.exists&&!exposure(served.data()))fail('session-record-invalid');
      let next:ImportLearningTally;try{next=served.exists?tally:recordImportLearningExposure(tally);}catch(error){if(!(error instanceof ImportLearningCapacityError))throw error;const stopped={...tally,saturated:true,status:'collecting' as const};tx.set(target,stopped);for(const item of transitionWrites(tally,stopped))tx.set(item.ref,item.data);return null;}
      const receipt:PrivateOffer={version:1,platformRevision:session.platformRevision!,artifactDigest:session.source.artifactDigest,retainedDigest:session.source.retainedDigest,cohortId,epoch:tally.epoch,layout};
      const writes=[...(!served.exists?[{ref:target,data:next},{ref:servedRef,data:{version:1,corrected:false,columns:[]}}]:[]),{ref:receiptRef,data:receipt},...transitionWrites(tally,next)];
      for(const item of writes)tx.set(item.ref,item.data);
      return {version:1,status:next.status==='official'?'official':'suggested',layout,agreeingTraders:next.voters,confirmationRequired:true,columnSuggestionsOnly:true};
    });
  });
}
/** Pure snapshot after actual server replay. No reads or side effects in the approval transaction. */
export function approvedImportLearningLayout(session:ImportSessionRecord,loaded:LoadedImportSession,evaluation:GenericImportEvaluation,workCount:number):SharedImportLayout|null {
  if(!session.platformId||!session.source||!loaded.source||!loaded.draft||workCount<1||evaluation.importEligibility!=='confirmable'||evaluation.mappingReadiness!=='executable-mapping'||evaluation.canonicalStatus!=='valid'||evaluation.reconstructionStatus!=='complete'||evaluation.duplicateCheckStatus!=='checked'||evaluation.financialCompleteness!=='complete'||evaluation.counts.rejectedEvents!==0||evaluation.counts.blockingDiagnostics!==0||evaluation.counts.suppressedDiagnostics!==0||evaluation.trades.some(trade=>trade.problem!==null))return null;
  return projectSharedImportLayout(session.platformId,loaded.source,loaded.draft.draft);
}
/** Server-only; caller re-verifies immutable handoff proof after successful import approval. */
export async function prepareApprovedLayoutLearningWrites(tx:Tx,uid:string,session:ImportSessionRecord,layout:SharedImportLayout):Promise<readonly Write[]> {
  if(!session.platformId||!session.source||layout.platformId!==session.platformId||layout.structuralSchemaFingerprint!==session.source.fingerprint.structural)fail('session-record-invalid');
  const cohortId=sharedImportCohortId(layout),target=cohortRef(cohortId),doc=await tx.get(target),tally=doc.exists?readTally(doc.data(),cohortId):createImportLearningTally(layout);
  if(tally.saturated)return [];
  const voteRef=privateRecords(uid,'votes').doc(cohortId),vote=await tx.get(voteRef),receiptDoc=await tx.get(offerRef(uid,session.sessionId));
  let previousVariantId:string|null=null;
  if(vote.exists){const value=vote.data();if(!exact(value,['version','variantId'])||value.version!==1||!hex(value.variantId))fail('session-record-invalid');previousVariantId=value.variantId;}
  const receipt=receiptDoc.exists?decodePrivateOffer(receiptDoc.data()):null;if(receiptDoc.exists&&!receipt)fail('session-record-invalid');
  let correction:{any:boolean;columns:readonly number[];previouslyCorrected?:boolean}|undefined;let correctionWrite:Write|null=null;
  if(receipt&&receipt.platformRevision===session.platformRevision&&receipt.artifactDigest===session.source.artifactDigest&&receipt.retainedDigest===session.source.retainedDigest&&receipt.cohortId===cohortId&&receipt.epoch===tally.epoch){
    const servedRef=privateRecords(uid,'exposures').doc(`${cohortId}-${tally.epoch}`),served=await tx.get(servedRef),value=served.exists?exposure(served.data()):null;if(!value)fail('session-record-invalid');
    const columns=sharedImportChangedColumns(receipt.layout,layout),any=sharedImportVariantId(receipt.layout)!==sharedImportVariantId(layout),newColumns=columns.filter(column=>!value.columns.includes(column));
    if(any&&(!value.corrected||newColumns.length)){correction={any,columns:newColumns,previouslyCorrected:value.corrected};correctionWrite={ref:servedRef,data:{version:1,corrected:true,columns:[...new Set([...value.columns,...columns])].sort((a,b)=>a-b)}};}
  }
  if(previousVariantId===sharedImportVariantId(layout)&&!correction)return [];
  let next:ImportLearningTally;try{next=updateImportLearningTally(tally,{layout,previousVariantId,...(correction?{correction}:{})});}catch(error){if(!(error instanceof ImportLearningCapacityError))throw error;const stopped={...tally,saturated:true,status:'collecting' as const};return [{ref:target,data:stopped},...transitionWrites(tally,stopped)];}
  return [{ref:target,data:next},{ref:voteRef,data:{version:1,variantId:sharedImportVariantId(layout)}},...(correctionWrite?[correctionWrite]:[]),...transitionWrites(tally,next)];
}

/** Manual admin operation; deliberately has no app action or lifecycle hook. */
export async function deleteImportLearningUserData(uid:string,{dryRun=false}:{dryRun?:boolean}={}):Promise<{votes:number;exposures:number;seed:number;legacyVoters:number;legacyExposures:number}> {
  uidCheck(uid);
  if(typeof dryRun!=='boolean')throw new TypeError('dryRun must be a boolean');
  const db=getAdminDb(),seedRef=db.collection('users').doc(uid).collection('importLearningPrivate').doc('seed'),seedDoc=await seedRef.get();
  let seed:string|null=null;
  if(seedDoc.exists){
    const value=seedDoc.data();
    if(!exact(value,['version','seed'])||value.version!==1||!hex(value.seed))fail('session-record-invalid');
    seed=value.seed;
  }
  const counts={votes:0,exposures:0,seed:seedDoc.exists?1:0,legacyVoters:0,legacyExposures:0};
  async function deleteRecords(collection:FirebaseFirestore.CollectionReference,matches:(id:string)=>boolean=()=>true):Promise<number> {
    let count=0;
    let cursor:string|null=null;
    for(;;){
      let query=collection.orderBy(FieldPath.documentId()).limit(250);
      if(cursor!==null)query=query.startAfter(cursor);
      const {page,matched}=await db.runTransaction(async tx=>{
        const page=await tx.get(query),docs=page.docs.filter(doc=>matches(doc.id));
        if(!dryRun)for(const doc of docs)tx.delete(doc.ref);
        return {page,matched:docs.length};
      });
      if(page.empty)break;
      count+=matched;
      cursor=page.docs[page.docs.length-1]!.id;
    }
    return count;
  }
  for(const kind of ['votes','exposures'] as const)counts[kind]=await deleteRecords(privateRecords(uid,kind));
  if(seed!==null){
    const seedBytes=Buffer.from(seed,'hex');
    let cursor:string|null=null;
    for(;;){
      let query=db.collection('importLearningCohorts').orderBy(FieldPath.documentId()).limit(250);
      if(cursor!==null)query=query.startAfter(cursor);
      const page=await query.get();
      if(page.empty)break;
      for(const cohort of page.docs){
        const marker=createHmac('sha256',seedBytes).update(JSON.stringify(['vertsai.import-learning.voter',1,cohort.id])).digest('hex');
        counts.legacyVoters+=await db.runTransaction(async tx=>{
          const vote=await tx.get(cohort.ref.collection('voters').doc(marker));
          if(vote.exists&&!dryRun)tx.delete(vote.ref);
          return vote.exists?1:0;
        });
        // Match every historical epoch without relying on the current aggregate tally.
        counts.legacyExposures+=await deleteRecords(cohort.ref.collection('exposures'),id=>id.endsWith(`-${marker}`));
      }
      cursor=page.docs[page.docs.length-1]!.id;
    }
    // Keep the only lookup key until all deletes succeed, so interrupted runs can resume.
    if(!dryRun)await db.runTransaction(async tx=>{
      const current=await tx.get(seedRef),value=current.data();
      if(current.exists){
        if(!exact(value,['version','seed'])||value.version!==1||value.seed!==seed)fail('session-record-invalid');
        tx.delete(seedRef);
      }
    });
  }
  return counts;
}
