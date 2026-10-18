import Link from "next/link";
import { randomUUID } from "node:crypto";
import { redirect } from "next/navigation";
import { Wallet } from "lucide-react";

import { AppPage } from "@/components/layout/AppPage";
import { TRADE_FORM_AREA_GUIDED, TradeFormSteps, TradeFormSummaryBar } from "@/components/app/trades/TradeFormGuide";
import { TradeForm } from "@/components/app/TradeForm";
import { createTradeAction } from "@/app/app/trades/actions";
import { ButtonLink } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { SectionLabel } from "@/components/ui/SectionLabel";
import { getRequestSessionUser } from "@/lib/auth/session";
import { listAssignableSetups } from "@/lib/firestore/setups";
import { listAccounts } from "@/lib/firestore/accounts";
import { emptyTradeEntry } from "@/lib/trading/trade-entry";
import type { Market } from "@/lib/trading/markets";
import { toTradeFormSetup } from "@/lib/trading/playbook";
import { isTradeCreateRequestId } from "@/lib/trading/trade-request";

export const metadata = { title: "Add trade" };

/**
 * Add a trade.
 *
 * One flow, reached two ways. From the Trades workspace it opens with nothing chosen;
 * from an account overview it opens with that account already selected, through
 * ?account={id}.
 *
 * That id is a convenience and nothing more. It is re-resolved here against the
 * authenticated session's own accounts, and again inside the transaction that writes
 * the trade — so an id belonging to another trader selects nothing, and an id that has
 * since been archived is refused on submit rather than half-accepted now.
 *
 * There is no second "quick add" anywhere in the product. Two entry points, one form,
 * one server action, one validation path.
 *
 * A trader with no account at all lands on an account-first empty state rather than a
 * form they cannot complete, and the account they then create brings them back here
 * with it selected — that round trip is what ?restore=1 is for.
 */
export default async function NewTradePage({
  searchParams,
}: {
  searchParams: Promise<{
    account?: string | string[];
    restore?: string | string[];
    attempt?: string | string[];
  }>;
}) {
  const params = await searchParams;
  const requested = typeof params.account === "string" ? params.account : "";

  // A flag, not data. It only says "look for a draft you left in this tab"; the draft
  // itself never travels through the URL.
  const restore = params.restore === "1";

  /*
   * One idempotency key follows this form through submission and a hard reload. A fresh
   * visit needs a new one, but redirecting to put it in the URL made Add Trade resolve as
   * two consecutive navigations. Render the form in this first response instead; the
   * client records the server-generated key in this same history entry after hydration,
   * without requesting the route again. A valid key already in the URL is preserved.
   */
  const requestedAttempt = typeof params.attempt === "string" ? params.attempt : "";
  const attempt = isTradeCreateRequestId(requestedAttempt)
    ? requestedAttempt
    : randomUUID();

  const user = await getRequestSessionUser();
  if (!user) redirect("/login?next=%2Fapp%2Ftrades%2Fnew");

  const accounts = (await listAccounts(user.uid)).filter(
    (account) => account.status === "active",
  );

  if (accounts.length === 0) {
    return (
      <AppPage>
        <div className="w-full max-w-3xl">
          <header className="pt-12 pb-10 lg:pt-14">
            <SectionLabel as="p">
              <Link href="/app/trades" className="hover:text-text transition-colors duration-150">
                Trades
              </Link>
              <span className="text-faint mx-2" aria-hidden="true">›</span>
              Add trade
            </SectionLabel>
          </header>

          <div className="border-line rounded-2xl border p-8">
            <EmptyState
              icon={Wallet}
              label="No active accounts"
              title="Create an account to start recording trades."
              description="Trades belong to an account so Vertsai can keep evaluation, funded and cash performance separate. The account decides whose capital was at risk, which currency the figures are in and which trading day the fills land on. Creating one brings you straight back here."
              action={
                <ButtonLink href="/app/accounts/new?next=trade" variant="primary" size="sm">
                  Create account
                </ButtonLink>
              }
            />
          </div>
        </div>
      </AppPage>
    );
  }

  // Resolved against this trader's own accounts; an id that is not one simply is not used.
  const preselected = accounts.find((account) => account.id === requested) ?? accounts[0];
  const market: Market | "" = preselected.markets[0] ?? "";

  // Active setups only: a new trade is filed under something the trader still trades.
  const setups = await listAssignableSetups(user.uid);

  const initial = emptyTradeEntry(
    preselected.id,
    (market || "stocks") as Market,
    preselected.currency,
  );

  return (
    <AppPage>
      <div className="w-full max-w-[70rem] pb-4">
        <header className="pt-12 pb-10 lg:pt-14">
          <SectionLabel as="p">
            <Link href="/app/trades" className="hover:text-text transition-colors duration-150">
              Trades
            </Link>
            <span className="text-faint mx-2" aria-hidden="true">›</span>
            Add trade
          </SectionLabel>

          <h1 className="mt-5 text-[clamp(1.625rem,3vw,2.25rem)] leading-[1.08] font-semibold tracking-[-0.03em]">
            Add a trade
          </h1>
          <p className="text-muted mt-4 max-w-xl text-small">
            Record what happened. Direction, status, average entry and exit, fees, realised
            P&amp;L and the trading day are all worked out from it — you never type a
            result, and Vertsai never invents one.
          </p>
        </header>

        <div data-trade-form-area className={TRADE_FORM_AREA_GUIDED}>
          <TradeFormSteps />
          <div className="min-w-0">
          <TradeForm
          action={createTradeAction}
          accounts={accounts}
          setups={setups.map(toTradeFormSetup)}
          initial={{ ...initial, market: market || "" }}
          submitLabel="Save trade"
          mode="create"
          createRequestId={attempt}
          cancelHref="/app/trades"
          restore={restore}
        />
          <TradeFormSummaryBar />
          </div>
        </div>
      </div>
    </AppPage>
  );
}
