import type { CapitalKind } from "./accounts.ts";
import { CAPITAL_KIND_LABELS } from "./accounts.ts";
import type { Market } from "./markets.ts";
import type { ProfitFactor } from "./account-analytics.ts";
import type { Trade } from "./trades.ts";
import type { FinancialAmount } from "./financial-knowledge.ts";
import { compareDecimal, parseDecimal } from "./decimal.ts";
import { setupPerformance } from "./playbook-stats.ts";
import { tradeOutcomeCoverage } from "./financial-coverage.ts";
import { winRate } from "./performance.ts";
import { tradeDetailHref, tradesContextHref, type TradesListContext } from "../trades-navigation.ts";

export type SummaryKnowledge = "known" | "partial" | "unavailable";
export type SummaryBasis = "historical" | "calculated" | "source-reported" | "user-confirmed";
export interface SummaryCoverage {
  state: SummaryKnowledge;
  totalTrades: number;
  knownTrades: number;
  unknownTrades: number;
  reasons: { reason: string; trades: number }[];
  bases: { basis: SummaryBasis; trades: number }[];
}
export interface SummaryMoney {
  state: SummaryKnowledge;
  amountMinor: number | null;
  knownSubtotalMinor: number | null;
  currency: string;
  basis: "recorded-individual";
  coverage: SummaryCoverage;
  reason: string | null;
}
export interface SummaryRatio {
  state: "known" | "unavailable";
  value: number | null;
  numerator: number;
  denominator: number;
  reason: "unknown-outcomes" | "no-decided-trades" | null;
}
export interface SummaryAverage {
  state: "known" | "unavailable";
  amountMinor: number | null;
  currency: string;
  denominator: number;
  reason: "unknown-outcomes" | "no-qualifying-trades" | "unsafe-total" | null;
}
export interface TradesSummaryScope {
  view: "open" | "closed";
  account: string | null;
  capital: CapitalKind | null;
  market: Market | null;
  from: string | null;
  to: string | null;
  status: "open" | "closed";
  includedTrades: number;
  matchingTrades: number;
  complete: true;
  asOf: string | null; // snapshot readTime; null only for an empty stream
}
export interface SummaryGroup {
  key: string;
  currency: string;
  capitalKind: CapitalKind;
  label: string;
  accountCount: number;
}
export interface SetupDistributionItem {
  key: string; // setup ID + frozen revision, never display-name identity
  setupId: string;
  revision: number;
  name: string; // frozen name or explicit "Setup revision unavailable"
  labelState: "known" | "unavailable";
  trades: number;
  share: number;
}
export interface SetupDistribution {
  items: SetupDistributionItem[];
  other: { revisions: number; trades: number; share: number };
  noSetup: { trades: number; share: number };
}
export interface OpenPositionsSummaryView {
  kind: "open";
  scope: TradesSummaryScope;
  positions: number;
  long: number;
  short: number;
  partiallyClosed: number;
  fills: number;
  bySymbol: { symbol: string; market: Market; positions: number; share: number }[];
  otherSymbols: { symbols: number; positions: number; share: number };
  bySetup: SetupDistribution;
  groups: (SummaryGroup & {
    positions: number;
    long: number;
    short: number;
    partiallyClosed: number;
    fills: number;
    realizedGrossToDate: SummaryMoney;
    recordedCosts: SummaryMoney;
    oldestOpen: { openedAt: string; symbol: string; detailHref: string };
  })[];
}
export interface SummarySeriesPoint {
  start: string; // inclusive account trading-day label
  end: string; // inclusive account trading-day label
  label: string;
  trades: number;
  knownTrades: number;
  unknownTrades: number;
  state: SummaryKnowledge;
  netMinor: number | null;
  knownSubtotalMinor: number | null;
  cumulativeMinor: number | null;
  cumulativeState: SummaryKnowledge;
  reason: string | null;
}
export interface ClosedPositionsSummaryView {
  kind: "closed";
  scope: TradesSummaryScope;
  closedTrades: number;
  groups: (SummaryGroup & {
    closedTrades: number;
    wins: number;
    losses: number;
    breakeven: number;
    unknownOutcome: number;
    outcomeCoverage: SummaryCoverage;
    winRate: SummaryRatio;
    netPnl: SummaryMoney;
    averageWin: SummaryAverage;
    averageLoss: SummaryAverage;
    expectancy: SummaryAverage;
    profitFactor: ProfitFactor;
    series: {
      basis: "recorded-individual-net";
      currency: string;
      capitalKind: CapitalKind;
      bucket: "day" | "month" | "year" | "year-block";
      bucketYears: number;
      points: SummarySeriesPoint[];
    };
    bySetup: {
      items: (SetupDistributionItem & { winRate: SummaryRatio; net: SummaryMoney })[];
      other: { revisions: number; trades: number; share: number };
      noSetup: { trades: number; share: number };
    };
  })[];
}
export type TradesSummaryResult =
  | { state: "ready"; summary: OpenPositionsSummaryView | ClosedPositionsSummaryView }
  | {
      state: "unavailable";
      reason: "scope-too-large" | "resource-limit" | "index-unavailable" | "read-unavailable" | "payload-limit";
      message: string;
      retryable: boolean;
      retryHref: string;
      maxTrades: 1000;
    };

export const SUMMARY_LIMITS = { trades: 1000, documents: 1001, bytes: 16 * 1024 * 1024, executions: 20000, groups: 8, revisions: 40, payload: 64 * 1024 } as const;
export class SummaryResourceLimit extends Error {}
export const codePointCompare = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
export function summaryLabel(value: string): string {
  const points = Array.from(value);
  return points.length > 160 ? points.slice(0, 159).join("") + "…" : value;
}
export function summaryUnavailable(context: TradesListContext, reason: Extract<TradesSummaryResult, {state:"unavailable"}>["reason"]): TradesSummaryResult {
  const retryable = reason === "index-unavailable" || reason === "read-unavailable";
  const message = reason === "scope-too-large" ? "Summary unavailable for more than 1,000 matching trades. Narrow the account, market or date filters." :
    reason === "resource-limit" || reason === "payload-limit" ? "Summary exceeds the supported resource limit. Narrow the filters to see the complete matching scope." :
    reason === "index-unavailable" ? "Summary query index is unavailable or still building. Retry when it is ready." : "Summary read is temporarily unavailable. Retry.";
  return { state:"unavailable", reason, message, retryable, retryHref:tradesContextHref(context), maxTrades:1000 };
}
type Fact = Pick<FinancialAmount, "state"> & { amountMinor?: number; basis?: SummaryBasis; reason?: string };
function fact(trade: Trade, metric: "net" | "gross" | "cost"): Fact {
  const f = trade.financial;
  if (f) return metric === "net" ? f.effectiveNet : metric === "gross" ? f.computedGross : f.totalCost;
  const amount = metric === "net" ? trade.netPnlMinor : metric === "gross" ? trade.grossPnlMinor : trade.feesTotalMinor;
  return amount === null ? {state:"unavailable",reason:"not-provided"} : {state:"known",amountMinor:amount,basis:metric === "net" && trade.pnlSource !== "derived" ? "source-reported" : "calculated"};
}
function coverage(facts: readonly Fact[]): SummaryCoverage {
  const reasons = new Map<string, number>(), bases = new Map<SummaryBasis, number>();
  let known = 0;
  for (const f of facts) {
    if (f.state === "known") { known++; bases.set(f.basis!, (bases.get(f.basis!) ?? 0) + 1); }
    else reasons.set(f.reason!, (reasons.get(f.reason!) ?? 0) + 1);
  }
  return {state:known === facts.length && known > 0 ? "known" : known > 0 ? "partial" : "unavailable", totalTrades:facts.length, knownTrades:known, unknownTrades:facts.length-known,
    reasons:[...reasons].sort(([a],[b])=>codePointCompare(a,b)).map(([reason,trades])=>({reason,trades})),
    bases:[...bases].sort(([a],[b])=>codePointCompare(a,b)).map(([basis,trades])=>({basis,trades}))};
}
const SAFE = BigInt(Number.MAX_SAFE_INTEGER);
function safeSum(values: readonly number[]): number | null {
  let sum = 0n;
  for (const value of values) {
    if (!Number.isSafeInteger(value)) return null;
    sum += BigInt(value);
    if (sum > SAFE || sum < -SAFE) return null;
  }
  return Number(sum);
}
function money(facts: readonly Fact[], currency: string): SummaryMoney {
  const c = coverage(facts), sum = safeSum(facts.filter(f=>f.state === "known").map(f=>f.amountMinor!));
  const unsafe = sum === null;
  return {state:unsafe ? "unavailable" : c.state, amountMinor:!unsafe && c.state === "known" ? sum : null, knownSubtotalMinor:!unsafe && c.knownTrades > 0 ? sum : null,
    currency, basis:"recorded-individual", coverage:c, reason:unsafe ? "unsafe-total" : c.state === "known" ? null : c.totalTrades === 0 ? "no-trades" : "unknown-individual-values"};
}
function netFacts(trades: readonly Trade[]) { return trades.map(t=>fact(t,"net")); }
function outcomes(trades: readonly Trade[]) {
  const facts = netFacts(trades), entries = facts.map((f,i)=>({status:trades[i].status,netPnlMinor:f.state === "known" ? f.amountMinor! : null}));
  const c = tradeOutcomeCoverage(entries), wins = entries.filter(t=>t.netPnlMinor !== null && t.netPnlMinor > 0).length,
    losses = entries.filter(t=>t.netPnlMinor !== null && t.netPnlMinor < 0).length;
  const rate = c.status === "complete" ? winRate(wins,losses) : null;
  const ratio: SummaryRatio = {state:rate === null ? "unavailable" : "known",value:rate,numerator:wins,denominator:wins+losses,reason:c.status !== "complete" ? "unknown-outcomes" : rate === null ? "no-decided-trades" : null};
  return {facts, wins, losses, breakeven:entries.filter(t=>t.netPnlMinor === 0).length, unknownOutcome:c.unknownIndividualOutcomes, outcomeCoverage:coverage(facts), ratio};
}
function closedStats(trades: readonly Trade[], facts: readonly Fact[]) {
  const known=facts.every(f=>f.state === "known");
  const normalized=trades.map((t,i)=>({...t,netPnlMinor:facts[i].state === "known" ? facts[i].amountMinor! : null}));
  const chronological=[...normalized].sort((a,b)=>codePointCompare(a.tradingDay,b.tradingDay)||codePointCompare(a.closedAt??a.openedAt,b.closedAt??b.openedAt)||codePointCompare(a.id,b.id));
  const amounts=chronological.map(t=>t.netPnlMinor).filter((n):n is number=>n !== null);
  const arithmeticSafe=known && safeSum(amounts) !== null && safeSum(amounts.filter(n=>n>0)) !== null && safeSum(amounts.filter(n=>n<0)) !== null;
  // Invoke the authoritative helper only after every subtotal and prefix is safe.
  return arithmeticSafe ? setupPerformance(normalized).single : null;
}
function closedNet(facts: readonly Fact[], currency:string, stats:ReturnType<typeof closedStats>):SummaryMoney {
  const checked=money(facts,currency);
  return facts.every(f=>f.state === "known") ? {...checked,state:stats?.netPnlMinor == null ? "unavailable" : "known",amountMinor:stats?.netPnlMinor??null,knownSubtotalMinor:stats?.netPnlMinor??null,reason:stats?.netPnlMinor == null ? "unsafe-total" : null} : checked;
}
function setupKey(t: Trade) { return t.setup ? `${t.setup.setupId}:${t.setup.revision}` : null; }
function setupDistribution(trades: readonly Trade[], names: ReadonlyMap<string,string|null>): SetupDistribution {
  const buckets = new Map<string,{setupId:string;revision:number;trades:number}>();
  let noSetup = 0;
  for (const trade of trades) {
    const key = setupKey(trade);
    if (!key) {noSetup++;continue;}
    const held = buckets.get(key) ?? {...trade.setup!,trades:0}; held.trades++; buckets.set(key,held);
  }
  const sorted = [...buckets].sort(([,a],[,b])=>b.trades-a.trades || codePointCompare(a.setupId,b.setupId) || a.revision-b.revision);
  const share = (n:number)=>trades.length ? n/trades.length : 0;
  const omitted = sorted.slice(5), otherTrades = omitted.reduce((n,[,s])=>n+s.trades,0);
  return {items:sorted.slice(0,5).map(([key,s])=>({key,...s,name:summaryLabel(names.get(key) ?? "Setup revision unavailable"),labelState:names.get(key) == null ? "unavailable" : "known",share:share(s.trades)})),
    other:{revisions:omitted.length,trades:otherTrades,share:share(otherTrades)},noSetup:{trades:noSetup,share:share(noSetup)}};
}
function groupsFor(trades: readonly Trade[]) {
  const groups = new Map<string,Trade[]>();
  for (const t of trades) {const key=`${t.currency}:${t.capitalKind}`,held=groups.get(key)??[];held.push(t);groups.set(key,held);}
  if (groups.size > SUMMARY_LIMITS.groups) throw new SummaryResourceLimit("Too many financial groups.");
  return [...groups].sort(([,a],[,b])=>codePointCompare(a[0].currency,b[0].currency)||codePointCompare(a[0].capitalKind,b[0].capitalKind));
}
export function summarySetupReferences(trades: readonly Trade[], view: "open" | "closed") {
  const populations = view === "open" ? [trades] : groupsFor(trades).map(([,list])=>list);
  const refs = new Map<string,{setupId:string;revision:number}>();
  for (const list of populations) for (const s of setupDistribution(list,new Map()).items) refs.set(s.key,{setupId:s.setupId,revision:s.revision});
  if (refs.size > SUMMARY_LIMITS.revisions) throw new SummaryResourceLimit("Too many setup revisions.");
  return refs;
}
function groupMeta(key:string, list: readonly Trade[]): SummaryGroup {
  const {currency,capitalKind}=list[0];
  return {key,currency,capitalKind,label:`${currency} · ${CAPITAL_KIND_LABELS[capitalKind]}`,accountCount:new Set(list.map(t=>t.accountId)).size};
}
function openCounts(trades: readonly Trade[]) {
  return {positions:trades.length,long:trades.filter(t=>t.direction === "long").length,short:trades.filter(t=>t.direction === "short").length,
    partiallyClosed:trades.filter(t=>compareDecimal(parseDecimal(t.remainingQuantity)!,parseDecimal(t.quantity)!) < 0).length,fills:trades.reduce((n,t)=>n+t.executions.length,0)};
}
function ordinal(day:string) {const date=new Date(0);date.setUTCHours(0,0,0,0);date.setUTCFullYear(Number(day.slice(0,4)),Number(day.slice(5,7))-1,Number(day.slice(8,10)));return date.getTime()/86400000;}
const yearLabel = (year:number)=>String(year).padStart(4,"0");
function monthEnd(year:number,month:number) { const date=new Date(0);date.setUTCHours(0,0,0,0);date.setUTCFullYear(year,month,0);return `${yearLabel(year)}-${String(month).padStart(2,"0")}-${String(date.getUTCDate()).padStart(2,"0")}`; }
function series(trades: readonly Trade[], currency:string, capitalKind:CapitalKind): ClosedPositionsSummaryView["groups"][number]["series"] {
  const days=trades.map(t=>t.tradingDay).sort(codePointCompare), min=days[0],max=days.at(-1)!;
  const firstYear=Number(min.slice(0,4)),lastYear=Number(max.slice(0,4)),years=lastYear-firstYear+1;
  const months=(lastYear-firstYear)*12+Number(max.slice(5,7))-Number(min.slice(5,7))+1;
  const bucket = ordinal(max)-ordinal(min)+1 <= 24 ? "day" : months <= 24 ? "month" : years <= 24 ? "year" : "year-block";
  const bucketYears=bucket === "year-block" ? Math.ceil(years/24) : 1;
  const buckets=new Map<string,{start:string;end:string;label:string;trades:Trade[]}>();
  for (const t of trades) {
    const year=Number(t.tradingDay.slice(0,4)),month=Number(t.tradingDay.slice(5,7));
    const startYear=bucket === "year-block" ? firstYear+Math.floor((year-firstYear)/bucketYears)*bucketYears : year;
    const endYear=Math.min(9999,startYear+bucketYears-1);
    const start=bucket === "day" ? t.tradingDay : bucket === "month" ? `${t.tradingDay.slice(0,7)}-01` : `${yearLabel(startYear)}-01-01`;
    const end=bucket === "day" ? start : bucket === "month" ? monthEnd(year,month) : `${yearLabel(endYear)}-12-31`;
    const label=bucket === "day" ? start : bucket === "month" ? start.slice(0,7) : bucket === "year" ? yearLabel(year) : `${yearLabel(startYear)}–${yearLabel(endYear)}`;
    const held=buckets.get(start)??{start,end,label,trades:[]};held.trades.push(t);buckets.set(start,held);
  }
  const prefix:Fact[]=[];
  const points=[...buckets.values()].sort((a,b)=>codePointCompare(a.start,b.start)).map(b=>{
    const facts=netFacts(b.trades);prefix.push(...facts);const amount=money(facts,currency),cumulative=money(prefix,currency);
    return {start:b.start,end:b.end,label:b.label,trades:b.trades.length,knownTrades:amount.coverage.knownTrades,unknownTrades:amount.coverage.unknownTrades,state:amount.state,
      netMinor:amount.amountMinor,knownSubtotalMinor:amount.knownSubtotalMinor,cumulativeMinor:cumulative.amountMinor,cumulativeState:cumulative.state,reason:amount.reason ?? cumulative.reason};
  });
  return {basis:"recorded-individual-net",currency,capitalKind,bucket,bucketYears,points};
}
export function aggregateTradesSummary(trades: readonly Trade[], context: TradesListContext, asOf:string|null, names: ReadonlyMap<string,string|null> = new Map()): TradesSummaryResult {
  if(context.view === "log") throw new Error("Log has no summary.");
  if(trades.length > SUMMARY_LIMITS.trades) return summaryUnavailable(context,"scope-too-large");
  const scope:TradesSummaryScope={view:context.view,account:context.account,capital:context.capital,market:context.market,from:context.from,to:context.to,status:context.view,
    includedTrades:trades.length,matchingTrades:trades.length,complete:true,asOf};
  let grouped: ReturnType<typeof groupsFor>;
  try {grouped=groupsFor(trades);} catch(error) {if(error instanceof SummaryResourceLimit)return summaryUnavailable(context,"resource-limit");throw error;}
  let summary:OpenPositionsSummaryView|ClosedPositionsSummaryView;
  if(context.view === "open") {
    const symbols=new Map<string,{symbol:string;market:Market;positions:number}>();
    for(const t of trades){const key=`${t.market}:${t.symbol}`,held=symbols.get(key)??{symbol:t.symbol,market:t.market,positions:0};held.positions++;symbols.set(key,held);}
    const sorted=[...symbols.values()].sort((a,b)=>b.positions-a.positions||codePointCompare(a.market,b.market)||codePointCompare(a.symbol,b.symbol));
    const otherPositions=sorted.slice(6).reduce((n,s)=>n+s.positions,0);
    summary={kind:"open",scope,...openCounts(trades),bySymbol:sorted.slice(0,6).map(s=>({...s,symbol:summaryLabel(s.symbol),share:s.positions/trades.length})),otherSymbols:{symbols:Math.max(0,sorted.length-6),positions:otherPositions,share:trades.length?otherPositions/trades.length:0},bySetup:setupDistribution(trades,names),
      groups:grouped.map(([key,list])=>{const oldest=[...list].sort((a,b)=>codePointCompare(a.openedAt,b.openedAt)||codePointCompare(a.id,b.id))[0];return {...groupMeta(key,list),...openCounts(list),realizedGrossToDate:money(list.map(t=>fact(t,"gross")),list[0].currency),recordedCosts:money(list.map(t=>fact(t,"cost")),list[0].currency),oldestOpen:{openedAt:oldest.openedAt,symbol:summaryLabel(oldest.symbol),detailHref:tradeDetailHref(oldest.id,"overview",tradesContextHref(context))}};})};
  } else {
    summary={kind:"closed",scope,closedTrades:trades.length,groups:grouped.map(([key,list])=>{
      const currency=list[0].currency,o=outcomes(list),known=o.facts.every(f=>f.state === "known");
      const stats=closedStats(list,o.facts),netPnl=closedNet(o.facts,currency,stats);
      const average=(amount:number|null|undefined,denominator:number):SummaryAverage=>({state:amount == null ? "unavailable" : "known",amountMinor:amount ?? null,currency,denominator,
        reason:!known ? "unknown-outcomes" : denominator === 0 ? "no-qualifying-trades" : amount == null ? "unsafe-total" : null});
      const distribution=setupDistribution(list,names);
      return {...groupMeta(key,list),closedTrades:list.length,wins:o.wins,losses:o.losses,breakeven:o.breakeven,unknownOutcome:o.unknownOutcome,outcomeCoverage:o.outcomeCoverage,winRate:o.ratio,
        netPnl,averageWin:average(stats?.avgWinMinor,o.wins),averageLoss:average(stats?.avgLossMinor,o.losses),expectancy:average(stats?.avgTradeMinor,o.outcomeCoverage.knownTrades),profitFactor:stats?.profitFactor??{status:"unavailable"},
        series:series(list,currency,list[0].capitalKind),bySetup:{...distribution,items:distribution.items.map(s=>{const members=list.filter(t=>setupKey(t) === s.key);return {...s,winRate:outcomes(members).ratio,net:closedNet(netFacts(members),currency,closedStats(members,netFacts(members)))};})}};
    })};
  }
  const result:TradesSummaryResult={state:"ready",summary};
  return new TextEncoder().encode(JSON.stringify(result)).length > SUMMARY_LIMITS.payload ? summaryUnavailable(context,"payload-limit") : result;
}
