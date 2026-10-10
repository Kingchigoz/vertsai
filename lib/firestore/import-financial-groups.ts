import {validateHistoricalFinancialGroup,validateHistoricalFinancialEvidence} from "@/lib/trading/import/financial-plan";
import "server-only";
import { getAdminDb } from "@/lib/firestore/admin";
import { FINANCIAL_LIMITS, isFinancialGroupRecord, financialNumber, type FinancialGroupRecord, type FinancialGroupDescriptor } from "@/lib/trading/financial-knowledge";
import type { Trade } from "@/lib/trading/trades";
import { groupDayDelta, type DayDelta } from "@/lib/trading/account-days";
import { ImportSafetyError } from "@/lib/trading/import/jobs";

function groups(uid:string) { return getAdminDb().collection("users").doc(uid).collection("importFinancialGroups"); }
export function financialGroupRef(uid:string,id:string) {
  if(!/^[A-Za-z0-9_-]{1,128}$/.test(uid) || !/^fg-[a-f0-9]{64}$/.test(id))throw new ImportSafetyError("invalid-plan","Invalid financial group reference.");
  return groups(uid).doc(id);
}
export type FinancialGroupRead = {status:"available";groups:Map<string,FinancialGroupRecord>}|{status:"unavailable";reason:"read-unavailable"|"resource-limit"|"malformed-financial-evidence";groups:Map<string,FinancialGroupRecord>};
/** Owned bounded key joins. Never fetch members to expand an already bounded trade window. */
export async function readFinancialGroups(uid:string,trades:readonly Trade[]):Promise<FinancialGroupRead> {
  const ids=[...new Set(trades.flatMap(t=>t.financial?.groupRef?[t.financial.groupRef]:[]))];
  const result=new Map<string,FinancialGroupRecord>();
  if(ids.length>FINANCIAL_LIMITS.joinGroups)return {status:"unavailable",reason:"resource-limit",groups:result};
  const batches=Array.from({length:Math.ceil(ids.length/FINANCIAL_LIMITS.joinBatch)},(_,i)=>ids.slice(i*FINANCIAL_LIMITS.joinBatch,(i+1)*FINANCIAL_LIMITS.joinBatch));
  let bytes=0;
  try {
    for(let index=0;index<batches.length;index+=FINANCIAL_LIMITS.joinConcurrency){
      const snapshots=await Promise.all(batches.slice(index,index+FINANCIAL_LIMITS.joinConcurrency).map(batch=>getAdminDb().getAll(...batch.map(id=>financialGroupRef(uid,id)))));
      for(const snapshot of snapshots.flat()) {
        const data=snapshot.data();
        if(!data || (!isFinancialGroupRecord(data)||!validateHistoricalFinancialGroup(data.descriptor)))return {status:"unavailable",reason:"malformed-financial-evidence",groups:new Map()};
        bytes+=new TextEncoder().encode(JSON.stringify(data)).length;
        if(bytes>FINANCIAL_LIMITS.joinBytes)return {status:"unavailable",reason:"resource-limit",groups:new Map()};
        const bound=trades.filter(t=>t.financial?.groupRef===snapshot.id);
        if(data.descriptor.groupId!==snapshot.id || bound.some(t=>t.accountId!==data.accountId || t.currency!==data.descriptor.currency || !data.descriptor.memberTradeIds.includes(t.id) || t.financial?.groupSignature!==data.descriptor.financialSignature))return {status:"unavailable",reason:"malformed-financial-evidence",groups:new Map()};
        result.set(snapshot.id,data);
      }
    }
    return {status:"available",groups:result};
  } catch {return {status:"unavailable",reason:"read-unavailable",groups:new Map()};}
}
export interface FinancialGroupItemState {ref:FirebaseFirestore.DocumentReference;before:FinancialGroupRecord|null;after:FinancialGroupRecord;deltas:DayDelta[];activated:boolean}
/** Descriptor comes only from the verified complete durable plan, not an arbitrary item/client. */
export async function readFinancialGroupForItem(transaction:FirebaseFirestore.Transaction,uid:string,descriptor:FinancialGroupDescriptor,tradeId:string,jobId:string,planDigest:string,now:string):Promise<FinancialGroupItemState> {
  if(!validateHistoricalFinancialGroup(descriptor) || !descriptor.memberTradeIds.includes(tradeId))throw new ImportSafetyError("invalid-plan","Invalid complete financial group plan.");
  const ref=financialGroupRef(uid,descriptor.groupId), snapshot=await transaction.get(ref),raw=snapshot.data();
  if(raw && (!isFinancialGroupRecord(raw)||!validateHistoricalFinancialGroup(raw.descriptor)))throw new ImportSafetyError("financial-conflict","Stored financial group is invalid.");
  const before=raw as FinancialGroupRecord|undefined;
  if(before?.state==="invalidated")throw new ImportSafetyError("financial-group-invalidated","The combined result was invalidated by a trade mutation.");
  if(before && (before.jobId!==jobId || before.planDigest!==planDigest || before.descriptor.descriptorDigest!==descriptor.descriptorDigest))throw new ImportSafetyError("financial-conflict","Financial group ownership or evidence conflicts.");
  const held:FinancialGroupRecord=before?structuredClone(before):{descriptor:structuredClone(descriptor),state:"pending",jobId,planDigest,committedMemberIds:[],revision:1,createdAt:now,updatedAt:now,completedAt:null,invalidationReason:null,accountId:descriptor.accountId,activeNetMinor:null,activeMemberCount:0,accountingDay:descriptor.accountingDay.state==="known"?descriptor.accountingDay.day:null};
  if(held.committedMemberIds.includes(tradeId))return {ref,before:before??null,after:held,deltas:[],activated:false};
  if(held.state==="complete")throw new ImportSafetyError("financial-conflict","A complete group cannot accept new members.");
  held.committedMemberIds.push(tradeId);held.committedMemberIds.sort();held.updatedAt=now;
  if(before)held.revision++;
  const activated=held.committedMemberIds.length===descriptor.memberTradeIds.length;
  if(activated){held.state="complete";held.completedAt=now;held.activeNetMinor=financialNumber(descriptor.reportedNet);held.activeMemberCount=held.activeNetMinor===null?0:descriptor.memberTradeIds.length;}
  if(!isFinancialGroupRecord(held))throw new ImportSafetyError("resource-limit","Financial group commit exceeds its valid record budget.");
  return {ref,before:before??null,after:held,deltas:activated?groupDayDelta(descriptor,1):[],activated};
}
export function commitFinancialGroupItem(transaction:FirebaseFirestore.Transaction,state:FinancialGroupItemState):void {
  if(state.before===null)transaction.create(state.ref,state.after);else if(state.before.revision!==state.after.revision)transaction.set(state.ref,state.after);
}
export interface FinancialGroupInvalidation {ref:FirebaseFirestore.DocumentReference;record:FinancialGroupRecord;deltas:DayDelta[];changed:boolean}
export async function readFinancialGroupInvalidation(transaction:FirebaseFirestore.Transaction,uid:string,trade:Trade,reason:string,now:string):Promise<FinancialGroupInvalidation|null> {
  if(!trade.financial?.groupRef)return null;
  const ref=financialGroupRef(uid,trade.financial.groupRef),snapshot=await transaction.get(ref),raw=snapshot.data();
  if(!isFinancialGroupRecord(raw) || !validateHistoricalFinancialGroup(raw.descriptor) || raw.accountId!==trade.accountId || raw.descriptor.currency!==trade.currency || !raw.descriptor.memberTradeIds.includes(trade.id) || raw.descriptor.financialSignature!==trade.financial.groupSignature)throw new ImportSafetyError("financial-conflict","Combined result binding is invalid.");
  if(raw.state==="invalidated")return {ref,record:raw,deltas:[],changed:false};
  const deltas=raw.state==="complete"?groupDayDelta(raw.descriptor,-1):[];
  const record:FinancialGroupRecord={...raw,state:"invalidated",activeNetMinor:null,activeMemberCount:0,revision:raw.revision+1,updatedAt:now,invalidationReason:reason};
  if(!isFinancialGroupRecord(record))throw new ImportSafetyError("financial-conflict","Invalid combined result transition.");
  return {ref,record,deltas,changed:true};
}
export function commitFinancialGroupInvalidation(transaction:FirebaseFirestore.Transaction,state:FinancialGroupInvalidation|null):void {if(state?.changed)transaction.set(state.ref,state.record);}
/** Opaque owned-account snapshot, shared by bounded joins and financial cache reads. */
export async function readFinancialMutationToken(uid:string,accountId:string):Promise<string|null>{
 if(!/^[A-Za-z0-9_-]{1,128}$/.test(accountId))throw new Error("Invalid financial account context.");
 const doc=await getAdminDb().collection("users").doc(uid).collection("accounts").doc(accountId).get();
 if(!doc.exists)throw new Error("Financial account context unavailable.");
 const token=doc.data()?.tradeFinancialMutationToken;
 if(token===undefined)return null;
 if(typeof token!=="string"||!/^[A-Za-z0-9_-]{1,128}$/.test(token))throw new Error("Malformed financial mutation token.");
 return token;
}

/** Historical detail-only reference. Never contributes to current aggregates or authority. */
export async function readHistoricalFinancialGroup(uid:string,trade:Trade):Promise<FinancialGroupRecord|null>{
 const f=trade.financial,id=f?.originalGroupRef,evidence=f?.originalSourceEvidence;
 if(!id||!evidence)return null;
 try{
 if(!validateHistoricalFinancialEvidence(evidence))return null;
 const accountId=evidence.interpretation.accountContext.accountId;
 if(!/^[A-Za-z0-9_-]{1,128}$/.test(accountId))return null;
 const accountRef=getAdminDb().collection("users").doc(uid).collection("accounts").doc(accountId),groupRef=financialGroupRef(uid,id);
 return await getAdminDb().runTransaction(async transaction=>{
 const account=await transaction.get(accountRef);
 if(!account.exists)return null;
 const snapshot=await transaction.get(groupRef),raw=snapshot.data();
 if(!isFinancialGroupRecord(raw)||!validateHistoricalFinancialGroup(raw.descriptor)||raw.accountId!==accountId||raw.descriptor.currency!==trade.currency||!raw.descriptor.memberTradeIds.includes(trade.id)||raw.descriptor.financialSignature!==f.originalGroupSignature)return null;
 return raw;
 });
 }catch{return null;}
}
