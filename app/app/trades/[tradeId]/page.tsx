import { quantityUnitFor } from "@/lib/trading/execution-language";
import { Suspense } from "react";
import { AlertTriangle, Database, Info } from "lucide-react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getRequestSessionUser } from "@/lib/auth/session";
import { describeTradeVolume } from "@/lib/trading/formatting";
import { MalformedTradeError, getTrade } from "@/lib/firestore/trades";
import { getAccount } from "@/lib/firestore/accounts";
import { getSetup, getSetupRevision } from "@/lib/firestore/setups";
import { getTradeJournal } from "@/lib/firestore/trade-journals";
import { getScreenshotPreviews } from "@/lib/firestore/screenshots";
import { tradeNeighbours, validateTradeOrigin, TradesQueryUnavailable } from "@/lib/firestore/trades-view";
import { readFinancialGroups, readHistoricalFinancialGroup } from "@/lib/firestore/import-financial-groups";
import { readHistoricalEnrichment, historicalEnrichmentGroup } from "@/lib/firestore/import-enrichment-readers";
import { TradeDetailNavigation } from "@/components/app/trades/TradesNavigation";
import { TradeOverview } from "@/components/app/trades/TradeOverview";
import { TradeFills } from "@/components/app/trades/TradeFills";
import { TradeChartPanel } from "@/components/app/trades/TradeChartPanel";
import { TradeJournalForm } from "@/components/app/trades/TradeJournalForm";
import { ChartSkeleton, FillsSkeleton, JournalSkeleton, OverviewSkeleton, type TradeIdentityView } from "@/components/app/trades/TradeDetail";
import { TradePanel, SkeletonBar, heldText, priceText, quantityText } from "@/components/app/trades/trades-ui";
import { buttonClassName } from "@/components/ui/Button";
import { workspaceTheme } from "@/components/app/workspace-theme";
import { WorkspaceBackdrop } from "@/components/app/WorkspaceMountain";
import { AppPage } from "@/components/layout/AppPage";
import { TRADE_DETAIL_COLUMN } from "@/components/app/TradesChrome";
import { TradeScreenshots } from "@/components/app/TradeScreenshots";
import { TradeFinancialEvidence } from "@/components/app/TradeFinancialEvidence";
import { TradeEnrichmentHistory } from "@/components/app/TradeEnrichmentHistory";
import { TradeDraftCompletion } from "@/components/app/TradeDraftCompletion";
import { DeleteTradeForm } from "@/components/app/DeleteTradeForm";
import { abandonScreenshotAction, deleteScreenshotAction, deleteTradeAction, finalizeScreenshotAction, reserveScreenshotAction, signScreenshotOriginalAction } from "@/app/app/trades/actions";
import { projectTradeBase, projectTradeRow, projectTradeOverview, projectTradeSetupLink, projectTradeFills, assertPresentationBudget, type TradeDetailBaseView, type TradeRowView } from "@/lib/trading/trades-presentation";
import { resolveTradingViewSymbol } from "@/lib/trading/tradingview-symbols";
import { parseTradeReturnTo, parseTradeTab, parseTradesContext, safeTradeId, tradesContextHref } from "@/lib/trades-navigation";
import { isTradeCreateRequestId, tradeIdForCreateRequest } from "@/lib/trading/trade-request";
import type { Trade } from "@/lib/trading/trades";
import type { TradingAccount } from "@/lib/trading/accounts";
export const metadata = { title: "Trade" };

function HideLink({ href }: { href: string }) {
  return <Link href={href} prefetch={false} scroll={false} className={buttonClassName({ variant: "secondary", size: "sm", className: "max-sm:h-11" })}>Hide</Link>;
}
function EvidenceSkeleton() {
  return <div aria-hidden="true" className="bg-surface border-line space-y-3 rounded-2xl border px-5 py-4 sm:px-6"><SkeletonBar className="h-4 w-40" /><SkeletonBar className="h-4 w-full" /><SkeletonBar className="h-4 w-2/3" /></div>;
}
async function Audit({uid,trade,hideHref}:{uid:string;trade:Trade;hideHref:string}) {
  const user = { uid };
  const enrichmentHistory=trade.financial?.version===3?await readHistoricalEnrichment(user.uid,trade):null;
  const financialGroups=trade.financial?.groupRef?await readFinancialGroups(user.uid,[trade]):null;
  const financialGroup=financialGroups?.status==="available"?financialGroups.groups.get(trade.financial!.groupRef!)??null:trade.financial?.version===3?historicalEnrichmentGroup(trade,enrichmentHistory):trade.financial?.originalGroupRef?await readHistoricalFinancialGroup(user.uid,trade):null;
  const financialGroupUnavailable=financialGroups?.status==="unavailable"||Boolean(trade.financial?.originalGroupRef&&!financialGroup);
  const summary = <TradePanel icon={Database} title="Financial audit evidence" description="The verified records behind this trade's financial figures." action={<HideLink href={hideHref}/>}><section aria-label="Lazy financial audit"><TradeEnrichmentHistory trade={trade} history={enrichmentHistory}/>{trade.financial?<TradeFinancialEvidence trade={trade as import("@/lib/trading/trades").FinancialTrade} group={financialGroup} groupUnavailable={financialGroupUnavailable}/>:<p className="text-muted text-small">Recorded fills and their derived values are the financial authority for this record.</p>}</section></TradePanel>;
  return summary;
}
async function Chart({uid,trade,account}:{uid:string;trade:Trade;account:TradingAccount}) {
  const [screenshots,theme]=await Promise.all([getScreenshotPreviews(uid,trade.id),workspaceTheme(uid)]);
  const resolution=resolveTradingViewSymbol({symbol:trade.symbol,instrument:trade.instrument});
  return <TradeChartPanel resolution={resolution} symbol={trade.symbol} theme={theme} openedAt={trade.openedAt} closedAt={trade.closedAt} timezone={account.timezone} trade={{direction:trade.direction,size:`${quantityText(trade.quantity)} ${quantityUnitFor(trade.quantity,trade.quantityUnit)}`,entry:priceText(trade.avgEntry,trade.market),exit:trade.avgExit?priceText(trade.avgExit,trade.market):null,held:heldText(trade.openedAt,trade.closedAt)}} screenshots={<TradeScreenshots tradeId={trade.id} screenshots={screenshots} preview={4} actions={{reserve:reserveScreenshotAction,finalize:finalizeScreenshotAction,abandon:abandonScreenshotAction,remove:deleteScreenshotAction,signOriginal:signScreenshotOriginalAction}}/>}/>;
}
async function Journal({uid,trade,timezone}:{uid:string;trade:Trade;timezone:string}) { return <TradeJournalForm key={trade.id} tradeId={trade.id} timezone={timezone} initial={await getTradeJournal(uid,trade.id,trade)}/>; }
function Fills({trade,row,base,offset,note}:{trade:Trade;row:TradeRowView;base:TradeDetailBaseView;offset:unknown;note?:string|null}) {
  return <TradeFills view={projectTradeFills(trade,row,base,offset)} market={row.market} quantityUnit={row.quantityUnit} resultLabel={row.resultLabel} note={note}/>;
}
export default async function TradeDetailPage({params,searchParams}:{params:Promise<{tradeId:string}>;searchParams:Promise<Record<string,string|string[]|undefined>>}) {
  const {tradeId}=await params,query=await searchParams,user=await getRequestSessionUser();if(!user)redirect("/login?next=%2Fapp%2Ftrades");if(!safeTradeId(tradeId))notFound();
  let trade;
  try{trade=await getTrade(user.uid,tradeId);}catch(error){if(!(error instanceof MalformedTradeError))throw error;return <div className={`${TRADE_DETAIL_COLUMN} pt-8 lg:pt-10`}><div role="alert" className="bg-surface border-line flex max-w-xl items-start gap-4 rounded-2xl border p-6"><AlertTriangle className="text-error mt-0.5 size-5 shrink-0" aria-hidden="true"/><div><h1 className="text-title font-semibold">This trade&apos;s record is inconsistent.</h1><p className="text-muted mt-2 text-small">Its verified financial facts could not be read.</p><Link href="/app/trades" className={buttonClassName({variant:"secondary",size:"md",className:"mt-5"})}>Back to Trades</Link></div></div></div>;}
  if(!trade)notFound();const account=await getAccount(user.uid,trade.accountId);if(!account)notFound();
  const tab=parseTradeTab(query.tab),origin=parseTradeReturnTo(query.returnTo);
  const validated=origin?await validateTradeOrigin(user.uid,origin):null;
  const context=validated??parseTradesContext({account:trade.accountId}).context;
  const returnHref=tradesContextHref(context),revision=trade.setup?await getSetupRevision(user.uid,trade.setup.setupId,trade.setup.revision):null;
  /*
   * Neighbours are a convenience on a trade the trader can already read. When their
   * bounded query is unavailable (for example its index is still building) the trade still
   * renders, with Previous and Next disabled and said to be unavailable; the sequence
   * semantics are unchanged and nothing is guessed.
   */
  const lookup=await tradeNeighbours(user.uid,trade,context).then(found=>({found,unavailable:false})).catch((error:unknown)=>{if(!(error instanceof TradesQueryUnavailable))throw error;return {found:{state:"matched" as const,previousId:null,nextId:null},unavailable:true};});
  const neighbours=lookup.found,neighboursUnavailable=lookup.unavailable;
  const row=projectTradeRow(trade,account,context,revision?.name??null),base=projectTradeBase(trade,row,tab,returnHref,neighbours);
  assertPresentationBudget(base,64*1024);
  async function deleteInContext(previous: {message:string|null}, formData:FormData) {
    "use server";
    return deleteTradeAction(previous,formData,returnHref);
  }
  const completedAttempt = query.saved === "1" && isTradeCreateRequestId(query.attempt) ? query.attempt : null;
  const completedRequest = completedAttempt && trade.id === tradeIdForCreateRequest(completedAttempt) ? completedAttempt : null;
  const currentSetup=tab==="overview"&&trade.setup?await getSetup(user.uid,trade.setup.setupId):null;
  const overview=tab==="overview"?projectTradeOverview(trade,row,account,base.tabHrefs.overview,projectTradeSetupLink(trade.setup,revision,currentSetup)):null;
  if(overview)assertPresentationBudget(overview,64*1024);
  const identity:TradeIdentityView={symbol:row.symbol,market:row.market,direction:row.direction,status:row.status,tradingDay:row.tradingDay,openedAt:row.openedAt,closedAt:row.closedAt,timezone:row.account.timezone,accountName:row.account.name,capitalKind:row.account.capitalKind,currency:row.account.currency,setupName:row.setup?.name??null,result:row.net,resultLabel:row.resultLabel,fillCount:row.fillCount,volume:describeTradeVolume(1,row.fillCount),volumeNote:row.fillCount>1?"Scaling in or out does not make a second trade.":null,openSize:row.status==="open"?`${quantityText(row.remainingQuantity)} of ${quantityText(row.openedQuantity)} ${quantityUnitFor(row.openedQuantity,row.quantityUnit)} open`:null,neighboursUnavailable};
  const notices=[query.saved==="1"?"Trade saved.":null,query.dst==="1"?"A timestamp was adjusted for the account's daylight saving transition.":null].filter((n):n is string=>n!==null);
  const fallback=tab==="overview"?<OverviewSkeleton/>:tab==="chart"?<ChartSkeleton/>:tab==="fills"?<FillsSkeleton/>:<JournalSkeleton/>;
  const theme=await workspaceTheme(user.uid);
  return <WorkspaceBackdrop theme={theme}><AppPage><div className={TRADE_DETAIL_COLUMN}>{completedRequest ? <TradeDraftCompletion requestId={completedRequest} /> : null}{notices.length?<div className="space-y-1 pt-8 lg:pt-10">{notices.map(n=><p key={n} role="status" className="text-muted flex items-start gap-2 text-small"><Info className="mt-0.5 size-4 shrink-0" aria-hidden="true"/>{n}</p>)}</div>:null}<TradeDetailNavigation base={base} tab={tab} identity={identity}><Suspense key={`${trade.id}:${tab}`} fallback={fallback}>
    {overview?<div className="space-y-4 lg:space-y-5"><TradeOverview view={overview}/>{query.audit==="1"?<Suspense fallback={<EvidenceSkeleton/>}><Audit uid={user.uid} trade={trade} hideHref={base.tabHrefs.overview}/></Suspense>:null}<div className="border-line border-t pt-6"><DeleteTradeForm tradeId={trade.id} summary={`${trade.direction} ${trade.symbol} trade on ${trade.tradingDay}`} action={deleteInContext}/></div></div>:tab==="chart"?<Chart uid={user.uid} trade={trade} account={account}/>:tab==="fills"?<Fills trade={trade} row={row} base={base} offset={query.fillOffset} note={identity.volumeNote}/>:<Journal uid={user.uid} trade={trade} timezone={account.timezone}/>}
  </Suspense></TradeDetailNavigation></div></AppPage></WorkspaceBackdrop>;
}
