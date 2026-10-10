import type { Trade } from "./trades.ts";
import { accountDisplayName, type TradingAccount, type CapitalKind } from "./accounts.ts";
import type { FinancialAmount } from "./financial-knowledge.ts";
import type { Instrument } from "./instruments.ts";
import type { Market } from "./markets.ts";
import { tradeFinancialCoverage, financialCoverageText } from "./financial-coverage.ts";
import { orderedFills, summarizeFills, type FillSummary } from "./fill-summary.ts";
import { tradeDetailHref, tradeEditHref, tradesContextHref, type TradesListContext, type TradeTab } from "../trades-navigation.ts";
export type TradeMoneyView = { state: "known"; amountMinor: number; currency: string; basis: string } | { state: "unavailable"; currency: string; reason: string };
export interface TradeRowView {
  id: string; detailHref: string; account: { id: string; name: string; currency: string; capitalKind: CapitalKind; timezone: string };
  symbol: string; market: Market; direction: Trade["direction"]; status: Trade["status"]; tradingDay: string;
  openedAt: string; closedAt: string | null; openedQuantity: string; remainingQuantity: string; quantityUnit: string;
  entryBasis: string; exitBasis: string | null; fillCount: number; setup: { name: string; revision: number } | null;
  source: string; gross: TradeMoneyView; net: TradeMoneyView; commission: TradeMoneyView; otherCosts: TradeMoneyView; totalCosts: TradeMoneyView; reportedNet: TradeMoneyView;
  resultLabel: string; coverage: string;
}
export interface TradePageView { rows: TradeRowView[]; context: TradesListContext; canonicalHref: string; previousHref: string | null; nextHref: string | null; cursorReset: boolean }
export interface TradeNeighbours { state: "matched" | "mismatch"; previousHref: string | null; nextHref: string | null }
export interface TradeDetailBaseView { id: string; revision: number; symbol: string; status: Trade["status"]; direction: Trade["direction"]; account: TradeRowView["account"]; returnHref: string; editHref: string; tabHrefs: Record<TradeTab,string>; neighbours: TradeNeighbours }
export type TradeSetupNavigation = null | { setupId: string; revision: number; frozenName: string | null; href: string | null; state: "active" | "archived" | "missing"; currentRevision: number | null; editedSince: boolean | null };
export function projectTradeSetupLink(link: Trade["setup"], frozen: Pick<import("./playbook.ts").SetupRevision,"name"> | null, current: Pick<import("./playbook.ts").Setup,"id"|"revision"|"status"> | null): TradeSetupNavigation {
  if (!link) return null;
  if (current && (current.id !== link.setupId || current.revision < link.revision)) throw new Error("Setup revision navigation integrity mismatch.");
  return {setupId:link.setupId,revision:link.revision,frozenName:frozen?.name??null,href:current?`/app/playbook/${encodeURIComponent(link.setupId)}`:null,state:current?.status??"missing",currentRevision:current?.revision??null,editedSince:current?current.revision>link.revision:null};
}
export interface TradeOverviewView extends Omit<TradeRowView,"detailHref"> { setupLink: TradeSetupNavigation; instrument: Instrument; openTradingDay: string; dayBoundaryMinutes: number; createdAt: string; updatedAt: string; importId: string | null; grouping: Trade["grouping"]; auditHref: string }
export interface TradeFillsView { rows: { sequence: number; side: "buy" | "sell"; quantity: string; price: string; at: string; feeMinor: number | null; externalId: string | null }[]; summary: FillSummary; offset: number; total: number; previousHref: string | null; nextHref: string | null; editHref: string; timezone: string; currency: string; costs: Pick<TradeRowView,"net"|"gross"|"commission"|"otherCosts"|"totalCosts"> }
export interface TradeChartView { symbol: import("./tradingview-symbols").TradingViewSymbolRequest; openedAt: string; closedAt: string | null; timezone: string; screenshots: import("../firestore/screenshots").ScreenshotPreviewView[] }
function money(amount: number | null, currency: string, basis: string, fact?: FinancialAmount): TradeMoneyView {
  if (fact) return fact.state === "known" ? { state:"known",amountMinor:fact.amountMinor,currency,basis:fact.basis } : { state:"unavailable",currency,reason:fact.reason };
  return amount === null ? { state:"unavailable",currency,reason:"not-provided" } : { state:"known",amountMinor:amount,currency,basis };
}
export function projectTradeRow(trade: Trade, account: TradingAccount, context: TradesListContext, setupName: string | null = null): TradeRowView {
  if (account.id !== trade.accountId) throw new Error("Trade account projection mismatch.");
  const f = trade.financial;
  return { id:trade.id,detailHref:tradeDetailHref(trade.id,"overview",tradesContextHref(context)),account:{id:account.id,name:accountDisplayName(account),currency:trade.currency,capitalKind:trade.capitalKind,timezone:account.timezone},
    symbol:trade.symbol,market:trade.market,direction:trade.direction,status:trade.status,tradingDay:trade.tradingDay,openedAt:trade.openedAt,closedAt:trade.closedAt,
    openedQuantity:trade.quantity,remainingQuantity:trade.remainingQuantity,quantityUnit:trade.quantityUnit,entryBasis:trade.avgEntry,exitBasis:trade.avgExit,fillCount:trade.executions.length,
    setup:trade.setup?{name:setupName??"Setup revision unavailable",revision:trade.setup.revision}:null,source:trade.source,
    gross:money(trade.grossPnlMinor,trade.currency,"calculated",f?.computedGross),net:money(trade.netPnlMinor,trade.currency,trade.pnlSource === "derived" ? "calculated":"source-reported",f?.effectiveNet),
    commission:money(trade.commissionMinor,trade.currency,"calculated",f?.commission),otherCosts:money(trade.otherFeesMinor,trade.currency,"historical",f?.otherFees),totalCosts:money(trade.feesTotalMinor,trade.currency,"calculated",f?.totalCost),reportedNet:money(trade.reportedNetPnlMinor,trade.currency,"source-reported",f?.reportedNet),
    resultLabel:trade.status === "open" ? "Realized to date":"Recorded result",coverage:financialCoverageText(tradeFinancialCoverage([trade],{currency:trade.currency,accountId:trade.accountId})) };
}
export function projectTradeBase(trade: Trade, row: TradeRowView, tab: TradeTab, returnHref: string, neighbours: {state:"matched"|"mismatch";previousId:string|null;nextId:string|null}): TradeDetailBaseView {
  return { id:trade.id,revision:trade.revision,symbol:trade.symbol,status:trade.status,direction:trade.direction,account:row.account,returnHref,editHref:tradeEditHref(trade.id,tab,returnHref),
    tabHrefs:Object.fromEntries(["overview","chart","fills","journal"].map(t=>[t,tradeDetailHref(trade.id,t as TradeTab,returnHref)])) as Record<TradeTab,string>,
    neighbours:{state:neighbours.state,previousHref:neighbours.previousId?tradeDetailHref(neighbours.previousId,tab,returnHref):null,nextHref:neighbours.nextId?tradeDetailHref(neighbours.nextId,tab,returnHref):null} };
}
export function projectTradeOverview(trade: Trade, row: TradeRowView, account: TradingAccount, href: string, setupLink: TradeSetupNavigation = null): TradeOverviewView {
  const {detailHref:_,...facts}=row;void _;
  return {...facts,setupLink,instrument:trade.instrument,openTradingDay:trade.openTradingDay,dayBoundaryMinutes:account.dayBoundaryMinutes,createdAt:trade.createdAt,updatedAt:trade.updatedAt,importId:trade.importId,grouping:trade.grouping,auditHref:`${href}&audit=1`};
}
export function projectTradeFills(trade: Trade, row: TradeRowView, base: TradeDetailBaseView, requestedOffset: unknown): TradeFillsView {
  const ordered = orderedFills(trade.executions,trade.market);
  const offset = typeof requestedOffset === "string" && /^\d{1,9}$/.test(requestedOffset) ? Math.floor(Number(requestedOffset)/100)*100 : 0;
  const start = Math.min(offset, Math.max(0,Math.floor((ordered.length-1)/100)*100));
  return {rows:ordered.slice(start,start+100).map(({sequence,side,quantity,price,at,feeMinor,externalId})=>({sequence,side,quantity,price,at,feeMinor,externalId})),summary:summarizeFills(ordered,trade.market),offset:start,total:ordered.length,
    previousHref:start?`${base.tabHrefs.fills}&fillOffset=${start-100}`:null,nextHref:start+100<ordered.length?`${base.tabHrefs.fills}&fillOffset=${start+100}`:null,editHref:base.editHref,timezone:row.account.timezone,currency:trade.currency,costs:{net:row.net,gross:row.gross,commission:row.commission,otherCosts:row.otherCosts,totalCosts:row.totalCosts}};
}
export function assertPresentationBudget(value: unknown, maximumBytes: number) { if (new TextEncoder().encode(JSON.stringify(value)).length > maximumBytes) throw new Error("Presentation payload exceeds the supported size. Use a smaller page or retry after reviewing this record."); }
