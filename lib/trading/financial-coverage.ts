import { isCurrency } from "./money.ts";
import type { TradeFinancialKnowledge, FinancialGroupRecord } from "./financial-knowledge.ts";

export type FinancialCoverageReason = "unknown-financial-values" | "group-attribution-unavailable" | "partial-query" | "malformed-financial-evidence" | "read-unavailable" | "currency-mismatch" | "unsafe-total" | "resource-limit" | "changed-financial-context" | null;
export interface FinancialCoverage {
  status: "complete" | "incomplete" | "unavailable"; currency: string; reason: FinancialCoverageReason;
  totalMinor: number | null; knownSubtotalMinor: number | null; totalTrades: number;
  knownIndividualTrades: number; groupCoveredTrades: number; unknownTrades: number; groupCount: number;
  financialComplete: boolean; dataComplete: boolean;
}
export interface OutcomeCoverage {
  status: "complete" | "incomplete" | "unavailable";
  closedTrades: number; knownIndividualOutcomes: number; unknownIndividualOutcomes: number; dataComplete: boolean;
}
export interface FinancialCoverageTrade {
  id: string; accountId: string; currency: string; netPnlMinor: number | null; status: "open" | "closed";
  tradingDay: string; financial?: TradeFinancialKnowledge;
}
export function unavailableCoverage(currency: string, reason: FinancialCoverageReason = "read-unavailable", totalTrades = 0, dataComplete = false): FinancialCoverage {
  return {status:"unavailable",currency,reason,totalMinor:null,knownSubtotalMinor:null,totalTrades,knownIndividualTrades:0,groupCoveredTrades:0,unknownTrades:totalTrades,groupCount:0,financialComplete:false,dataComplete};
}
export function coverageFromCounts(input: {currency:string; totalTrades:number; knownIndividualTrades:number; individualSubtotal:number; groupCoveredTrades:number; groupSubtotal:number; groupCount:number; dataComplete:boolean; reason?:FinancialCoverageReason}): FinancialCoverage {
  const {currency,totalTrades,knownIndividualTrades,groupCoveredTrades,groupCount,dataComplete}=input;
  if (!isCurrency(currency) || ![totalTrades,knownIndividualTrades,groupCoveredTrades,groupCount].every(v=>Number.isSafeInteger(v)&&v>=0) || !Number.isSafeInteger(input.individualSubtotal) || !Number.isSafeInteger(input.groupSubtotal)) return unavailableCoverage(currency,"unsafe-total");
  const unknownTrades=totalTrades-knownIndividualTrades-groupCoveredTrades;
  const knownSubtotalMinor=input.individualSubtotal+input.groupSubtotal;
  if (unknownTrades<0 || !Number.isSafeInteger(unknownTrades) || !Number.isSafeInteger(knownSubtotalMinor) || groupCount>groupCoveredTrades || (groupCoveredTrades===0 && (groupSubtotalNonzero(input.groupSubtotal) || groupCount!==0))) return unavailableCoverage(currency,"malformed-financial-evidence",totalTrades,dataComplete);
  const financialComplete=unknownTrades===0;
  const complete=financialComplete&&dataComplete;
  return {status:complete?"complete":"incomplete",currency,reason:complete?null:input.reason??(!dataComplete?"partial-query":"unknown-financial-values"),totalMinor:complete?knownSubtotalMinor:null,knownSubtotalMinor,totalTrades,knownIndividualTrades,groupCoveredTrades,unknownTrades,groupCount,financialComplete,dataComplete};
}
function groupSubtotalNonzero(value:number) { return value!==0; }
/** Group contributions need the entire membership in this already bounded scope. No widening fetch. */
export function tradeFinancialCoverage(trades: readonly FinancialCoverageTrade[], options: {currency:string; accountId?:string; dataComplete?:boolean; scope?:"lifetime"|"bounded"|"day"; day?:string; groups?:ReadonlyMap<string,FinancialGroupRecord>; groupReadUnavailable?:boolean}): FinancialCoverage {
  const dataComplete=options.dataComplete??true;
  if (options.groupReadUnavailable) return unavailableCoverage(options.currency,"read-unavailable",trades.length,dataComplete);
  if (new Set(trades.map(t=>t.id)).size!==trades.length) return unavailableCoverage(options.currency,"malformed-financial-evidence",trades.length,dataComplete);
  let knownIndividualTrades=0, individualSubtotal=0, groupSubtotal=0, groupCoveredTrades=0, groupCount=0;
  const grouped=new Map<string,FinancialCoverageTrade[]>();
  for (const trade of trades) {
    if (trade.currency!==options.currency || options.accountId && trade.accountId!==options.accountId) return unavailableCoverage(options.currency,"currency-mismatch",trades.length,dataComplete);
    if (trade.netPnlMinor!==null) {
      if (!Number.isSafeInteger(trade.netPnlMinor) || trade.financial?.groupRef) return unavailableCoverage(options.currency,"malformed-financial-evidence",trades.length,dataComplete);
      knownIndividualTrades++; individualSubtotal+=trade.netPnlMinor;
      if (!Number.isSafeInteger(individualSubtotal)) return unavailableCoverage(options.currency,"unsafe-total",trades.length,dataComplete);
    } else if (trade.financial?.groupRef) {
      const held=grouped.get(trade.financial.groupRef)??[];held.push(trade);grouped.set(trade.financial.groupRef,held);
    }
  }
  let attributionUnknown=false;
  for (const [id,members] of grouped) {
    const group=options.groups?.get(id);
    if (!group) { attributionUnknown=true;continue; }
    const d=group.descriptor;
    if (members.some(t=>t.accountId!==d.accountId || t.currency!==d.currency || !d.memberTradeIds.includes(t.id) || t.financial?.groupSignature!==d.financialSignature)) return unavailableCoverage(options.currency,"malformed-financial-evidence",trades.length,dataComplete);
    if (group.state!=="complete" || group.activeNetMinor===null || !dataComplete || members.length!==d.memberTradeIds.length || d.memberTradeIds.some(member=>!members.some(t=>t.id===member))) {attributionUnknown=true;continue;}
    if (options.scope!=="lifetime" && (d.accountingDay.state!=="known" || options.scope==="day" && d.accountingDay.day!==options.day)) {attributionUnknown=true;continue;}
    groupSubtotal+=group.activeNetMinor;groupCoveredTrades+=members.length;groupCount++;
    if (!Number.isSafeInteger(groupSubtotal)) return unavailableCoverage(options.currency,"unsafe-total",trades.length,dataComplete);
  }
  return coverageFromCounts({currency:options.currency,totalTrades:trades.length,knownIndividualTrades,individualSubtotal,groupCoveredTrades,groupSubtotal,groupCount,dataComplete,reason:attributionUnknown?"group-attribution-unavailable":undefined});
}
export function tradeOutcomeCoverage(trades: readonly Pick<FinancialCoverageTrade,"status"|"netPnlMinor">[], dataComplete=true): OutcomeCoverage {
  const closed=trades.filter(t=>t.status==="closed");
  if (closed.some(t=>t.netPnlMinor!==null&&!Number.isSafeInteger(t.netPnlMinor))) return {status:"unavailable",closedTrades:closed.length,knownIndividualOutcomes:0,unknownIndividualOutcomes:closed.length,dataComplete};
  const known=closed.filter(t=>t.netPnlMinor!==null).length;
  return {status:known===closed.length&&dataComplete?"complete":"incomplete",closedTrades:closed.length,knownIndividualOutcomes:known,unknownIndividualOutcomes:closed.length-known,dataComplete};
}
export function financialCoverageText(coverage:FinancialCoverage):string {
  if (coverage.status==="unavailable") return "Financial totals unavailable. Retained trade records remain visible.";
  if (coverage.status==="complete") return coverage.groupCount?`Complete net coverage, including ${coverage.groupCount} combined result${coverage.groupCount===1?"":"s"}. Individual outcomes may be unavailable.`:"Complete financial coverage.";
  return `${coverage.knownIndividualTrades} of ${coverage.totalTrades} individual results known${coverage.groupCoveredTrades?`; ${coverage.groupCoveredTrades} trades covered by combined results`:""}. Full total unavailable${!coverage.dataComplete?" because the query is incomplete":""}.`;
}
export function hasCompleteIndividualFinancialInputs(trades:readonly Pick<FinancialCoverageTrade,"netPnlMinor">[]):boolean { return trades.every(t=>t.netPnlMinor!==null&&Number.isSafeInteger(t.netPnlMinor)); }
