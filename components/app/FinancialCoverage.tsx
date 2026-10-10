import {formatMoney,formatPnl} from "@/lib/trading/money";
import type {FinancialCoverage as Coverage} from "@/lib/trading/financial-coverage";
export function financialPnl(minor:number|null,currency:string):string{return minor===null?"Unavailable":formatPnl({minor,currency});}
export function financialMoney(minor:number|null,currency:string):string{return minor===null?"Unavailable":formatMoney({minor,currency});}
export function FinancialCoverage({coverage,label="Net P&L"}:{coverage:Coverage;label?:string}){
 return <div className="text-small text-muted"><p>{label}: {financialPnl(coverage.totalMinor,coverage.currency)}</p>{coverage.status!=="complete"?<p className="mt-1">{coverage.status==="incomplete"?`${coverage.knownIndividualTrades+coverage.groupCoveredTrades} of ${coverage.totalTrades} trades covered. Known subtotal: ${financialPnl(coverage.knownSubtotalMinor,coverage.currency)}.`:"Financial coverage unavailable."}</p>:coverage.groupCount>0?<p className="mt-1">Includes {coverage.groupCount} combined {coverage.groupCount===1?"result":"results"}; individual outcome statistics remain separate.</p>:null}</div>;
}
