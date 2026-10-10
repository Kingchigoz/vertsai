import "server-only";
import { FieldPath } from "firebase-admin/firestore";
import { getAccount } from "@/lib/firestore/accounts";
import { getSetupRevision } from "@/lib/firestore/setups";
import { filteredQuery, hydrate } from "@/lib/firestore/trades";
import { EnrichmentReadError } from "@/lib/firestore/import-enrichment-readers";
import { isTradesIndexUnavailable, tradesViewQuery } from "@/lib/firestore/trades-view";
import { parseTradesContext, safeTradeId, tradesContextHref, type TradesListContext } from "@/lib/trades-navigation";
import { aggregateTradesSummary, summarySetupReferences, summaryUnavailable, SummaryResourceLimit, SUMMARY_LIMITS, type TradesSummaryResult } from "@/lib/trading/trades-summary";
import { Readable } from "node:stream";

function queryFailure(error: unknown, context: TradesListContext): TradesSummaryResult {
  if (isTradesIndexUnavailable(error)) return summaryUnavailable(context,"index-unavailable");
  if (error && typeof error === "object" && "code" in error && [4,14,"deadline-exceeded","unavailable"].includes(error.code as never)) return summaryUnavailable(context,"read-unavailable");
  throw error;
}
type Admission = {state:"admitted";docs:FirebaseFirestore.DocumentSnapshot[];asOf:string|null} | {state:"refused";reason:"scope-too-large"|"resource-limit"};
/** One capped query snapshot; retain only complete, admitted scopes. No paged snapshots. */
export function readSummaryStream(stream: NodeJS.ReadableStream): Promise<Admission> {
  if (!(stream instanceof Readable)) return Promise.reject(new Error("Summary query did not return a cancellable stream."));
  return new Promise((resolve,reject)=>{
    let settled=false,bytes=0,executions=0;
    const docs:FirebaseFirestore.DocumentSnapshot[]=[];
    let asOf:string|null=null;
    let snapshotTime:FirebaseFirestore.Timestamp|null=null;
    const refuse=(reason:"scope-too-large"|"resource-limit")=>{
      if(settled)return;settled=true;docs.length=0;stream.destroy();resolve({state:"refused",reason});
    };
    stream.on("data",(doc:FirebaseFirestore.DocumentSnapshot)=>{
      if(settled)return;
      try {
        if(docs.length === SUMMARY_LIMITS.trades){refuse("scope-too-large");return;}
        const raw=doc.data();
        bytes+=Buffer.byteLength(JSON.stringify(raw),"utf8");
        executions+=Array.isArray(raw?.executions)?raw.executions.length:0;
        if(bytes > SUMMARY_LIMITS.bytes || executions > SUMMARY_LIMITS.executions){refuse("resource-limit");return;}
        if(!doc.readTime)throw new Error("Summary snapshot read time unavailable.");
        const readTime=doc.readTime.toDate().toISOString();
        if(snapshotTime !== null && (doc.readTime.seconds < snapshotTime.seconds || doc.readTime.seconds === snapshotTime.seconds && doc.readTime.nanoseconds < snapshotTime.nanoseconds))throw new Error("Summary snapshot read time regressed.");
        snapshotTime=doc.readTime;
        asOf=readTime;docs.push(doc);
      }catch(error){if(!settled){settled=true;docs.length=0;stream.destroy();reject(error);}}
    });
    stream.on("end",()=>{if(!settled){settled=true;resolve({state:"admitted",docs,asOf});}});
    stream.on("error",(error:unknown)=>{if(!settled){settled=true;docs.length=0;stream.destroy();reject(error);}});
    stream.on("close",()=>{if(!settled){settled=true;docs.length=0;reject(Object.assign(new Error("Summary stream aborted."),{code:"unavailable"}));}});
  });
}
export async function getTradesSummary(uid:string, requested:TradesListContext):Promise<TradesSummaryResult> {
  if(requested.view === "log")throw new Error("Log has no summary query.");
  // Canonicalize filters without inspecting cursor records or widening an invalid account.
  const parsed=parseTradesContext(new URLSearchParams(tradesContextHref(requested).split("?")[1]??""));
  if(Object.keys(parsed.errors).length)throw new Error(parsed.errors.to);
  if(parsed.context.view === "log")throw new Error("Log has no summary query.");
  if(requested.account && (!safeTradeId(requested.account) || !await getAccount(uid,requested.account)))throw new Error("Summary account unavailable.");
  const context=parsed.context;
  const query=filteredQuery(uid,tradesViewQuery(context)).orderBy("tradingDay","asc").orderBy(FieldPath.documentId(),"asc").limit(SUMMARY_LIMITS.documents);
  let admission:Admission;
  // Only Firestore query operations are mapped; validation/hydration errors propagate.
  try {
    const count=(await query.count().get()).data().count;
    if(!Number.isSafeInteger(count) || count < 0)throw new Error("Invalid summary admission count.");
    if(count > SUMMARY_LIMITS.trades)return summaryUnavailable(context,"scope-too-large");
    admission=await readSummaryStream(query.stream());
  }catch(error){return queryFailure(error,context);}
  if(admission.state === "refused")return summaryUnavailable(context,admission.reason);
  let trades;
  try {trades=await hydrate(uid,admission.docs);}catch(error){
    if(error instanceof EnrichmentReadError && error.code === "enrichment-resource-limit")return summaryUnavailable(context,"resource-limit");
    throw error;
  }
  let refs:ReturnType<typeof summarySetupReferences>;
  try {refs=summarySetupReferences(trades,context.view as "open"|"closed");}catch(error){if(error instanceof SummaryResourceLimit)return summaryUnavailable(context,"resource-limit");throw error;}
  const entries=[...refs],names=new Map<string,string|null>();
  let next=0;
  await Promise.all(Array.from({length:Math.min(4,entries.length)},async()=>{
    while(next < entries.length){const [key,ref]=entries[next++];const revision=await getSetupRevision(uid,ref.setupId,ref.revision);names.set(key,revision?.name??null);}
  }));
  return aggregateTradesSummary(trades,context,admission.asOf,names);
}
