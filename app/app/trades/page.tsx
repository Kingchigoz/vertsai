import { Suspense } from "react";
import { redirect } from "next/navigation";
import { PresenceStamp } from "@/components/app/PresenceStamp";
import { WorkspaceBackdrop } from "@/components/app/WorkspaceMountain";
import { AppPage } from "@/components/layout/AppPage";
import { workspaceTheme } from "@/components/app/workspace-theme";
import { TradeListController, TradesNavigation } from "@/components/app/trades/TradesNavigation";
import { TradesSummaryData } from "@/components/app/trades/TradesSummaryData";
import { TradesSummaryBand } from "@/components/app/trades/TradesSummaryBand";
import { deleteTradesAction } from "@/app/app/trades/actions";
import { requestedTradesAccount } from "@/lib/trades-account";
import { newTradeHref } from "@/app/app/trades/trades-loading";
import { TradesListError, TradesListSkeleton } from "@/components/app/trades/TradesStates";
import { TRADES_COLUMN, TradesHeader, TradesNoAccount } from "@/components/app/TradesChrome";
import { getRequestSessionUser } from "@/lib/auth/session";
import { describeTradeVolume } from "@/lib/trading/formatting";
import { presenceTag } from "@/lib/presence-server";
import { listAccounts } from "@/lib/firestore/accounts";
import { getSetupRevision } from "@/lib/firestore/setups";
import { listTradesView, countTradesView, validateTradesContext, TradesQueryUnavailable, type TradeCount } from "@/lib/firestore/trades-view";
import { accountDisplayName, type TradingAccount } from "@/lib/trading/accounts";
import { projectTradeRow, assertPresentationBudget, type TradePageView } from "@/lib/trading/trades-presentation";
import { parseTradesContext, tradesContextHref, type TradesListContext } from "@/lib/trades-navigation";
export const metadata = { title: "Trades" };
/* Trades and fills are different units, so the pager names both: scaling in or out is fills, not trades. */
async function Count({ result, shown, fills }: { result: Promise<TradeCount>; shown: number; fills: number }) {
  const count = await result;
  return <span role="status">{describeTradeVolume(shown,fills)} shown{count.state === "known" ? ` · ${count.total.toLocaleString("en-US")} matching` : ""}</span>;
}
async function Results({uid,context,accounts,cursorReset}:{uid:string;context:TradesListContext;accounts:TradingAccount[];cursorReset:boolean}) {
  const count = countTradesView(uid, context);
  let result;
  try { result = await listTradesView(uid, context); } catch(error) {
    if(!(error instanceof TradesQueryUnavailable))throw error;
    return <TradesListError message={error.message} retryHref={tradesContextHref(context)} />;
  }
  const byId = new Map(accounts.map(a=>[a.id,a]));
  const revisions = new Map<string,Promise<string|null>>();
  for(const trade of result.trades) if(trade.setup) {
    const key=`${trade.setup.setupId}:${trade.setup.revision}`;
    if(!revisions.has(key)) revisions.set(key,getSetupRevision(uid,trade.setup.setupId,trade.setup.revision).then(revision=>revision?.name??null));
  }
  await Promise.all(revisions.values());
  const rows=[];
  for(const trade of result.trades) {
    const account=byId.get(trade.accountId);
    if(!account)throw new Error("Verified trade account unavailable.");
    const setup=trade.setup?await revisions.get(`${trade.setup.setupId}:${trade.setup.revision}`)??null:null;
    rows.push(projectTradeRow(trade,account,result.context,setup));
  }
  const page:TradePageView={rows,context:result.context,canonicalHref:tradesContextHref(result.context),previousHref:result.previousHref,nextHref:result.nextHref,cursorReset:cursorReset||result.cursorReset};
  assertPresentationBudget(page,128*1024);
  const fills=rows.reduce((total,row)=>total+row.fillCount,0);
  return <TradesNavigation canonicalHref={page.canonicalHref}><TradeListController key={page.canonicalHref} page={page} accounts={accounts.map(a=>({id:a.id,name:accountDisplayName(a)}))} deleteTrades={deleteTradesAction} summary={context.view === "log" ? undefined : <Suspense key={tradesContextHref(context)} fallback={<TradesSummaryBand view={context.view}/>}><TradesSummaryData uid={uid} context={context}/></Suspense>}><Suspense fallback={<span role="status">{describeTradeVolume(rows.length,fills)} shown</span>}><Count result={count} shown={rows.length} fills={fills}/></Suspense></TradeListController></TradesNavigation>;
}
export default async function TradesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await getRequestSessionUser();
  if (!user) redirect("/login?next=%2Fapp%2Ftrades");
  const params = await searchParams;
  const requestedAccount = requestedTradesAccount(params.account);
  const parsed = parseTradesContext({ ...params, account: requestedAccount ?? undefined });
  const [accounts, theme] = await Promise.all([listAccounts(user.uid), workspaceTheme(user.uid)]);
  const invalidRange = Object.keys(parsed.errors).length > 0;
  const context = invalidRange ? parsed.context : await validateTradesContext(user.uid, parsed.context);
  const accountFilter = context.account ?? "";
  const href = tradesContextHref(context);
  const empty: TradePageView = { rows: [], context, canonicalHref: href, previousHref: null, nextHref: null, cursorReset: parsed.cursorReset };
  return (
    <WorkspaceBackdrop theme={theme}>
    <AppPage>
    <div className={TRADES_COLUMN}>
      <PresenceStamp tag={presenceTag(user.uid)} accounts={accounts.length > 0} />
      <div data-trades-heading tabIndex={-1}>
        {/* With no account the welcome below is the whole screen, heading included. */}
        {accounts.length === 0 ? null : <TradesHeader addTradeHref={newTradeHref(accountFilter)} />}
      </div>
      {params.deleted === "1" ? <p role="status" className="border-line bg-surface/40 text-muted mb-5 rounded-xl border px-4 py-3 text-small">The trade was deleted.</p> : null}
      {accounts.length === 0 ? (
        <TradesNoAccount />
      ) : invalidRange ? (
        /* The inverted range is shown as the date field's own error by the filters. */
        <TradeListController page={empty} accounts={accounts.map(a => ({ id: a.id, name: accountDisplayName(a) }))} deleteTrades={deleteTradesAction} />
      ) : (
        <Suspense key={href} fallback={<TradesListSkeleton context={context} />}>
          <Results uid={user.uid} context={context} accounts={accounts} cursorReset={parsed.cursorReset || context.account !== parsed.context.account} />
        </Suspense>
      )}
    </div>
    </AppPage>
    </WorkspaceBackdrop>
  );
}
