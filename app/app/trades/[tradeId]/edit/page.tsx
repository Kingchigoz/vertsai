import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { parseTradeReturnTo, parseTradeTab, parseTradesContext, safeTradeId, tradeDetailHref, tradesContextHref } from "@/lib/trades-navigation";
import { validateTradeOrigin } from "@/lib/firestore/trades-view";
import { AppPage } from "@/components/layout/AppPage";
import { TRADE_FORM_AREA_GUIDED, TradeFormSteps, TradeFormSummaryBar } from "@/components/app/trades/TradeFormGuide";
import { TradeForm } from "@/components/app/TradeForm";
import { updateTradeAction } from "@/app/app/trades/actions";
import { SectionLabel } from "@/components/ui/SectionLabel";
import { getRequestSessionUser } from "@/lib/auth/session";
import { listAccounts } from "@/lib/firestore/accounts";
import { listAssignableSetups } from "@/lib/firestore/setups";
import { MalformedTradeError, getTrade } from "@/lib/firestore/trades";
import { accountDisplayName } from "@/lib/trading/accounts";
import { toTradeFormSetup } from "@/lib/trading/playbook";
import { tradeToEntryInput } from "@/lib/trading/trade-entry";

export const metadata = { title: "Edit trade" };

/**
 * Edit a trade.
 *
 * The same form as entry, deliberately. A second, edit-only form would be a second
 * definition of what a trade may be, and the two would disagree within a release.
 *
 * ─── What can and cannot be edited ─────────────────────────────────────────────────
 *
 * The fills, the symbol, the instrument, the fees, the notes and which account it
 * belongs to. Not the direction, the status, the averages, the trading day or any P&L
 * figure — those are answers, recomputed from the fills inside the same transaction
 * that saves them. There is no field on this screen that can contradict them.
 *
 * ─── On editing something two people are holding ───────────────────────────────────
 *
 * The revision this form was built from is submitted with it. If the trade has moved in
 * the meantime — a second tab, another device — the repository refuses the write rather
 * than letting the older form win, and the form says so and offers a reload. The last
 * save winning silently is how a trader loses an edit without ever being told.
 */
export default async function EditTradePage({
  params, searchParams,
}: {
  params: Promise<{ tradeId: string }>;
  searchParams: Promise<Record<string,string|string[]|undefined>>;
}) {
  const { tradeId } = await params;
  const query = await searchParams;
  if (!safeTradeId(tradeId)) notFound();

  const user = await getRequestSessionUser();
  if (!user) redirect(`/login?next=%2Fapp%2Ftrades%2F${tradeId}%2Fedit`);

  let trade;
  try {
    trade = await getTrade(user.uid, tradeId);
  } catch (error) {
    if (!(error instanceof MalformedTradeError)) throw error;
    // A record that cannot be read consistently must not be offered as a starting point
    // for an edit: saving it back would launder the inconsistency into a new revision.
    redirect(`/app/trades/${tradeId}`);
  }

  if (!trade) notFound();

  const origin = parseTradeReturnTo(query.returnTo);
  const context = origin ? await validateTradeOrigin(user.uid, origin) : null;
  const returnTo = tradesContextHref(context ?? parseTradesContext({account: trade.accountId}).context);
  const tab = parseTradeTab(query.tab);
  const detailHref = tradeDetailHref(trade.id,tab,returnTo);

  const accounts = await listAccounts(user.uid);
  // Every active setup, plus this trade's own even if it has since been archived.
  const setups = await listAssignableSetups(user.uid, trade.setup?.setupId ?? null);
  const current = accounts.find((account) => account.id === trade.accountId);

  /*
   * Active accounts, plus this trade's own account even if it has since been archived —
   * so an archived account is visible as where the trade currently lives rather than
   * silently disappearing from the picker and looking like a reassignment.
   */
  const selectable = accounts.filter(
    (account) => account.status === "active" || account.id === trade.accountId,
  );

  const initial = tradeToEntryInput(
    trade,
    current?.timezone ?? "UTC",
    trade.currency,
  );

  const updateWithId = updateTradeAction.bind(null, trade.id);

  return (
    <AppPage>
      <div className="w-full max-w-[70rem] pb-4">
        <header className="pt-12 pb-10 lg:pt-14">
          <SectionLabel as="p">
            <Link href={returnTo} className="hover:text-text transition-colors duration-150">
              Trades
            </Link>
            <span className="text-faint mx-2" aria-hidden="true">›</span>
            <Link
              href={detailHref}
              className="hover:text-text transition-colors duration-150"
            >
              {trade.symbol}
            </Link>
            <span className="text-faint mx-2" aria-hidden="true">›</span>
            Edit
          </SectionLabel>

          <h1 className="mt-5 text-[clamp(1.625rem,3vw,2.25rem)] leading-[1.08] font-semibold tracking-[-0.03em]">
            Edit trade
          </h1>
          <p className="text-muted mt-4 max-w-xl text-small">
            {trade.symbol} · {current ? accountDisplayName(current) : trade.accountId} ·
            revision {trade.revision}. Every derived figure is recomputed from the fills
            when you save — none of them is editable, and none of them is kept if the fills
            change.
          </p>
        </header>

        <div data-trade-form-area className={TRADE_FORM_AREA_GUIDED}>
          <TradeFormSteps />
          <div className="min-w-0">
          <TradeForm
          action={updateWithId}
          accounts={selectable}
          setups={setups.map(toTradeFormSetup)}
          initial={initial}
          submitLabel="Save changes"
          mode="edit"
          revision={trade.revision}
          cancelHref={detailHref}
          returnTo={returnTo}
          detailTab={tab}
          existingAccountId={trade.accountId}
          existingCapitalKind={trade.capitalKind}
        />
          <TradeFormSummaryBar />
          </div>
        </div>
      </div>
    </AppPage>
  );
}
