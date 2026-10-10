import "server-only";
import {getAdminDb} from "@/lib/firestore/admin";
import {digest} from "@/lib/trading/import/event-identity";
import {ENRICHMENT_LIMITS as L,enrichmentId,ENRICHMENT_RECEIPT} from "@/lib/trading/import/enrichment-contract";
import {decodeEnrichmentReceipt,joinEnrichmentProof,enrichedFinancial,projectEnrichmentMember,enrichmentApprovalDigest,type EnrichmentReceipt,type EnrichmentProof} from "@/lib/trading/import/enrichment-proof";
import {replayEnrichmentProof,enrichmentSourceFactsConflict} from "@/lib/trading/import/enrichment";
import type {FinancialGroupRecord} from "@/lib/trading/financial-knowledge";
import {validateEditedEnrichedTrade,type Trade} from "@/lib/trading/trades";

export class EnrichmentReadError extends Error {
 constructor(readonly code:"enrichment-resource-limit"|"enrichment-proof-invalid"|"enrichment-storage-unavailable"){super(code);}
}
export function enrichmentReceiptRef(uid:string,id:string){
 if(!enrichmentId(uid)||!ENRICHMENT_RECEIPT.test(id))throw new EnrichmentReadError("enrichment-proof-invalid");
 return getAdminDb().collection("users").doc(uid).collection("importEnrichments").doc(id);
}
export interface JoinedEnrichment {receipt:EnrichmentReceipt;proof:EnrichmentProof;ancestryDepth:number}
interface JoinBudget {cache:Map<string,JoinedEnrichment>;visiting:Set<string>;bytes:number}
export function enrichmentJoinBudget():JoinBudget{return {cache:new Map(),visiting:new Set(),bytes:0};}
function fail():never{throw new EnrichmentReadError("enrichment-proof-invalid");}
function withoutRevision(value:Record<string,unknown>):unknown{const {revision:_revision,...body}=value;void _revision;return body;}
/** The joined source-valid body and execution economics must describe this exact member. */
export function matchesEnrichmentMember(trade:Trade,joined:JoinedEnrichment):boolean {
 const f=trade.financial;if(!f||f.version!==3||f.enrichment.receiptId!==joined.receipt.receiptId||f.enrichment.proofDigest!==joined.receipt.proofDigest||f.enrichment.memberTradeId!==trade.id)return false;
 const after=joined.proof.after.find(member=>member.tradeId===trade.id);if(!after)return false;
 if(f.basisState!=="source-valid"){
  const historical=after.projection.financial;
  return f.originalGroupRef===(historical.originalGroupRef??historical.groupRef)&&f.originalGroupSignature===(historical.originalGroupSignature??historical.groupSignature)&&f.currency===joined.proof.accountContext.currency&&validateEditedEnrichedTrade(trade);
 }
 const expected=enrichedFinancial(after.projection.financial,joined.receipt.receiptId,joined.receipt.proofDigest,trade.id);
 const current=projectEnrichmentMember(trade).projection,projected={...after.projection,financial:expected};
 return digest(withoutRevision(current))===digest(withoutRevision(projected));
}
async function join(uid:string,id:string,transaction:FirebaseFirestore.Transaction|undefined,budget:JoinBudget,depth:number):Promise<JoinedEnrichment>{
 if(depth>L.ancestry||budget.visiting.has(id))fail();const cached=budget.cache.get(id);if(cached){if(depth+cached.ancestryDepth>L.ancestry)throw new EnrichmentReadError("enrichment-resource-limit");return cached;}
 if(budget.cache.size+budget.visiting.size>=L.joinReceipts)throw new EnrichmentReadError("enrichment-resource-limit");
 budget.visiting.add(id);
 const ref=enrichmentReceiptRef(uid,id),root=transaction?await transaction.get(ref):await ref.get(),receipt=decodeEnrichmentReceipt(root.data());
 if(!receipt||receipt.ownerUid!==uid||receipt.receiptId!==id)fail();
 const query=ref.collection("proof").limit(L.shards+1),shards=transaction?await transaction.get(query):await query.get();
 if(shards.size!==receipt.shardCount||shards.docs.some((doc,index)=>doc.id!==String(index).padStart(3,"0")))fail();
 budget.bytes+=shards.docs.reduce((sum,doc)=>sum+new TextEncoder().encode(JSON.stringify(doc.data())).length,0);
 if(budget.bytes>L.joinBytes)throw new EnrichmentReadError("enrichment-resource-limit");
 const proof=joinEnrichmentProof(receipt,shards.docs.map(doc=>doc.data()));if(!proof||!replayEnrichmentProof(proof))fail();
 if(receipt.approvalDigest!==enrichmentApprovalDigest({version:1,accountId:receipt.accountId,sessionId:receipt.sessionId,expectedRevision:proof.sourceBinding.draftRevision,unitId:receipt.unitId,previewDigest:receipt.previewDigest,acknowledgeFinancialChange:true,allocationAcknowledgment:proof.allocationAuthority},receipt.receiptId))fail();
 const previous=proof.before.flatMap(member=>member.projection.financial?.version===3?[member.projection.financial.enrichment]:[]);
 const prior=new Map(previous.map(pointer=>[pointer.receiptId,pointer.proofDigest]));
 if(digest([...prior].sort(([a],[b])=>a.localeCompare(b)))!==digest(proof.previousReceipts.map(value=>[value.receiptId,value.proofDigest])))fail();
 let ancestryDepth=1;
 for(const pointer of proof.previousReceipts){const ancestor=await join(uid,pointer.receiptId,transaction,budget,depth+1);ancestryDepth=Math.max(ancestryDepth,1+ancestor.ancestryDepth);if(depth+ancestryDepth>L.ancestry)throw new EnrichmentReadError("enrichment-resource-limit");if(ancestor.receipt.proofDigest!==pointer.proofDigest||ancestor.receipt.accountId!==receipt.accountId||enrichmentSourceFactsConflict(ancestor.proof.sourceEvidence,proof.sourceEvidence))fail();
  for(const member of proof.before.filter(value=>value.projection.financial?.version===3&&value.projection.financial.enrichment.receiptId===pointer.receiptId)){
   const f=member.projection.financial!;if(f.version!==3)fail();
   const held=ancestor.proof.after.find(value=>value.tradeId===member.tradeId);if(!held||f.basisState!=="source-valid"||digest(f)!==digest(enrichedFinancial(held.projection.financial,pointer.receiptId,pointer.proofDigest,member.tradeId)))fail();
   const current={...member.projection,financial:f},old={...held.projection,financial:f};if(digest(withoutRevision(current))!==digest(withoutRevision(old)))fail();
  }
 }
 const joined={receipt,proof,ancestryDepth};budget.visiting.delete(id);budget.cache.set(id,joined);return joined;
}
/** One bounded request-local closure, shared by public pages and transaction readers. */
export async function readEnrichmentProof(uid:string,id:string,transaction?:FirebaseFirestore.Transaction,budget=enrichmentJoinBudget()):Promise<JoinedEnrichment>{
 try{return await join(uid,id,transaction,budget,0);}catch(error){if(error instanceof EnrichmentReadError)throw error;throw new EnrichmentReadError("enrichment-storage-unavailable");}
}
export async function verifyEnrichedTrades(uid:string,trades:readonly Trade[],transaction?:FirebaseFirestore.Transaction,mutationAdmission=false,budget=enrichmentJoinBudget()):Promise<void>{
 const ids=[...new Set(trades.flatMap(trade=>trade.financial?.version===3?[trade.financial.enrichment.receiptId]:[]))];
 if(ids.length>L.joinReceipts)throw new EnrichmentReadError("enrichment-resource-limit");
 // A sequential transaction shares one strict byte/ancestry budget. Outside transactions,
 // batch admission remains bounded; no receipt is fetched more than once in the call.
 for(let offset=0;offset<ids.length;offset+=L.joinBatch){for(const id of ids.slice(offset,offset+L.joinBatch)){const joined=await readEnrichmentProof(uid,id,transaction,budget);if(mutationAdmission&&joined.ancestryDepth>=L.ancestry)throw new EnrichmentReadError("enrichment-resource-limit");}}
 for(const trade of trades)if(trade.financial?.version===3&&!matchesEnrichmentMember(trade,budget.cache.get(trade.financial.enrichment.receiptId)!))fail();
}
export async function readHistoricalEnrichment(uid:string,trade:Trade):Promise<JoinedEnrichment|null>{
 if(trade.financial?.version!==3)return null;
 try{return await getAdminDb().runTransaction(async transaction=>{
  const joined=await readEnrichmentProof(uid,trade.financial!.version===3?trade.financial!.enrichment.receiptId:"",transaction);
  const original=await transaction.get(getAdminDb().collection("users").doc(uid).collection("accounts").doc(joined.receipt.accountId));
  if(!original.exists||!joined.receipt.memberTradeIds.includes(trade.id)||trade.financial?.version!==3||joined.receipt.proofDigest!==trade.financial.enrichment.proofDigest)return null;
  return joined;
 });}catch{return null;}
}

/** A historical group comes only from the owned, validated immutable receipt closure.
 * It is a detail projection, never an active aggregate input or a member lookup. */
export function historicalEnrichmentGroup(trade:Trade,joined:JoinedEnrichment|null):FinancialGroupRecord|null {
 const f=trade.financial,group=joined?.proof.oldGroup;
 if(!f||f.version!==3||!joined||!group||!f.originalGroupRef||f.enrichment.receiptId!==joined.receipt.receiptId||f.enrichment.proofDigest!==joined.receipt.proofDigest||!joined.receipt.memberTradeIds.includes(trade.id)||group.descriptor.groupId!==f.originalGroupRef||group.descriptor.financialSignature!==f.originalGroupSignature||!group.descriptor.memberTradeIds.includes(trade.id)||group.accountId!==joined.receipt.accountId||group.descriptor.currency!==trade.currency)return null;
 return group;
}
