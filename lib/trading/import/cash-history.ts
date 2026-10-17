import {resolveCanonicalTimestamp} from './time-contract.ts';
/** No verified Tradovate Cash History export exists in the research yet. */
export const TRADOVATE_CASH_HISTORY_AVAILABLE=false as const;
export interface ExactCashHistoryKey {date:string;time:string;contract:string;orderId:string}
export interface ExactCashHistoryRow {key:ExactCashHistoryKey;amountMinor:number}
export type ExactCashHistoryMatch={kind:'matched';executionIndex:number;amountMinor:number}|{kind:'review';reason:'invalid-key'|'invalid-amount'|'no-exact-match'|'ambiguous-match'};
function validKey(key:ExactCashHistoryKey):boolean {
  return key!==null&&typeof key==='object'&&Object.keys(key).length===4&&['date','time','contract','orderId'].every(field=>Object.hasOwn(key,field)&&typeof key[field as keyof ExactCashHistoryKey]==='string'&&key[field as keyof ExactCashHistoryKey].length>0&&key[field as keyof ExactCashHistoryKey].length<=160)&&/^\d{4}-\d{2}-\d{2}$/.test(key.date)&&/^\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?$/.test(key.time)&&resolveCanonicalTimestamp({kind:'offset',value:`${key.date}T${key.time}Z`}).ok;
}
/** Adapter-neutral exact matcher only; does not parse, normalize, infer, or allocate fees. */
export function matchExactCashHistoryRows(executions:readonly ExactCashHistoryKey[],fees:readonly ExactCashHistoryRow[]):readonly ExactCashHistoryMatch[] {
  if(executions.length>100_000||fees.length>100_000)throw new Error('Cash History matching limit exceeded');
  const index=new Map<string,{first:number;count:number}>();
  for(const [ordinal,key] of executions.entries())if(validKey(key)){const token=JSON.stringify([key.date,key.time,key.contract,key.orderId]);const old=index.get(token);index.set(token,{first:old?.first??ordinal,count:(old?.count??0)+1});}
  const feeCounts=new Map<string,number>();for(const row of fees)if(row&&validKey(row.key)){const token=JSON.stringify([row.key.date,row.key.time,row.key.contract,row.key.orderId]);feeCounts.set(token,(feeCounts.get(token)??0)+1);}
  return fees.map(row=>{
    if(!row||!validKey(row.key))return {kind:'review',reason:'invalid-key'};
    if(!Number.isSafeInteger(row.amountMinor)||row.amountMinor<0)return {kind:'review',reason:'invalid-amount'};
    const token=JSON.stringify([row.key.date,row.key.time,row.key.contract,row.key.orderId]);
    if((feeCounts.get(token)??0)>1)return {kind:'review',reason:'ambiguous-match'};
    const candidates=index.get(token);
    if(!candidates)return {kind:'review',reason:'no-exact-match'};
    if(candidates.count!==1)return {kind:'review',reason:'ambiguous-match'};
    return {kind:'matched',executionIndex:candidates.first,amountMinor:row.amountMinor};
  });
}
