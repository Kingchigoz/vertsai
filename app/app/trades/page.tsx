import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight, LineChart, Plus, Upload, Wallet } from "lucide-react";

import { TradeFilters } from "@/components/app/TradeFilters";
import { TradeListSelection } from "@/components/app/TradeListSelection";
import { deleteTradesAction } from "@/app/app/trades/actions";
import { ButtonLink } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { SectionLabel } from "@/components/ui/SectionLabel";
import { getSessionUser } from "@/lib/auth/session";
import { listAccounts } from "@/lib/firestore/accounts";
import { getSetupRevision, listSetups } from "@/lib/firestore/setups";
import { TRADES_PAGE_SIZE, listTradePage } from "@/lib/firestore/trades";
import { CAPITAL_KINDS, accountDisplayName, type CapitalKind } from "@/lib/trading/accounts";
import { describeTradeVolume } from "@/lib/trading/formatting";
import { isMarket, type Market } from "@/lib/trading/markets";

export const metadata = { title: "Trades" };

/**
 * The trades workspace.
 *
 * A journal, not an execution platform. There is no ticket, no order book, no live
 * price and no blinking anything — this is where a trader goes to write down what they
 * did and to look at what they have done, and the screen is quiet on purpose.
 *
 * ─── Paging ────────────────────────────────────────────────────────────────────────
 *
 * History is read a page at a time through a cursor, never as "the most recent N".
 * A trader with four thousand trades has four thousand trades, and a list that silently
 * stopped at some cap would be a lie told by omission — the worst kind here, because
 * nothing on screen would look wrong.
 *
 * The trail of cursors lives in the URL, so Back works, a page can be linked, and the
 * server holds no session state. It is bounded: past the cap the trail stops growing
 * and Previous is no longer offered, rather than the URL growing without limit.
 *
 * ─── Money ─────────────────────────────────────────────────────────────────────────
 *
 * Every figure is per trade, in that trade's own account currency, and nothing on this
 * page adds any of them up. A column of net P&L spanning an evaluation, a funded
 * account and a cash account has no total that means anything, so none is shown.
 */
const MAX_TRAIL = 200;
const TRADE_ID = /^[A-Za-z0-9_-]{1,64}$/;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

function one(value: string | string[] | undefined): string {
  return typeof value === "string" ? value : "";
}

/** The cursor trail, as validated ids. Anything malformed is dropped, not trusted. */
function readTrail(value: string): string[] {
  return value
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => TRADE_ID.test(entry))
    .slice(0, MAX_TRAIL);
}

function withParams(base: Record<string, string>, trail: string[]): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(base)) if (value) params.set(key, value);
  if (trail.length > 0) params.set("after", trail.join(","));
  const query = params.toString();
  return query ? `/app/trades?${query}` : "/app/trades";
}

export default async function TradesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await getSessionUser();
  if (!user) redirect("/login?next=%2Fapp%2Ftrades");

  const params = await searchParams;
  const accounts = await listAccounts(user.uid);

  /*
   * Every filter is checked against what exists rather than passed through. An account
   * id that is not this trader's own is simply not a filter — the query is rooted at
   * their uid regardless, so this is about honesty on screen, not about access.
   */
  const accountFilter = accounts.some((account) => account.id === one(params.account))
    ? one(params.account)
    : "";
  const capitalFilter = (CAPITAL_KINDS as readonly string[]).includes(one(params.capital))
    ? (one(params.capital) as CapitalKind)
    : "";
  const marketFilter = isMarket(one(params.market)) ? (one(params.market) as Market) : "";
  const statusFilter =
    one(params.status) === "open" || one(params.status) === "closed" ? one(params.status) : "";
  const from = ISO_DAY.test(one(params.from)) ? one(params.from) : "";
  const to = ISO_DAY.test(one(params.to)) ? one(params.to) : "";

  const filters = {
    account: accountFilter,
    capital: capitalFilter,
    market: marketFilter,
    status: statusFilter,
    from,
    to,
  };

  const trail = readTrail(one(params.after));
  const cursor = trail.length > 0 ? trail[trail.length - 1] : null;

  const page = await listTradePage(user.uid, {
    accountId: accountFilter || undefined,
    capitalKind: capitalFilter || undefined,
    market: marketFilter || undefined,
    status: (statusFilter || undefined) as "open" | "closed" | undefined,
    fromTradingDay: from || undefined,
    toTradingDay: to || undefined,
    limit: TRADES_PAGE_SIZE,
    cursor,
  });

  const byId = new Map(accounts.map((account) => [account.id, account]));

  /*
   * The historical revision supplies each row's name, so renaming a setup today does
   * not silently relabel an older Trade. The current setup contributes only its archive
   * status. Both sides are still rooted beneath this uid.
   */
  const currentSetups = new Map(
    (await listSetups(user.uid)).map((setup) => [setup.id, setup]),
  );
  const setupRevisions = await Promise.all(
    page.trades.map(async (trade) => {
      if (!trade.setup) return null;
      const revision = await getSetupRevision(
        user.uid,
        trade.setup.setupId,
        trade.setup.revision,
      ).catch(() => null);
      if (!revision) return null;
      return [
        trade.id,
        {
          name: revision.name,
          status: currentSetups.get(trade.setup.setupId)?.status ?? null,
        },
      ] as const;
    }),
  );
  const setupsByTrade = new Map(setupRevisions.filter((entry) => entry !== null));
  const filtered = Object.values(filters).some(Boolean);
  const scopedAccount = accountFilter ? byId.get(accountFilter) : undefined;

  return (
    <div className="mx-auto w-full max-w-[1200px] pb-4">
      <header className="pt-12 pb-8 lg:pt-14">
        <SectionLabel as="p">Trades</SectionLabel>

        <div className="mt-5 flex flex-wrap items-start justify-between gap-x-8 gap-y-5">
          <div>
            <h1 className="text-[clamp(1.75rem,3.2vw,2.5rem)] leading-[1.05] font-semibold tracking-[-0.03em]">
              Trades
            </h1>
            <p className="text-muted mt-4 max-w-xl text-small">
              What you actually did, in your own record. Every figure below is derived
              from the fills you entered and is shown in its own account&apos;s currency —
              Vertsai never blends money from accounts that hold different kinds of it.
            </p>
          </div>

          {accounts.length > 0 ? (
            <div className="flex shrink-0 flex-wrap items-center gap-3">
              {/* Quieter than Add trade: importing is the occasional act, typing is the daily one. */}
              <ButtonLink href="/app/trades/import" variant="secondary" size="md">
                <Upload className="size-4" strokeWidth={2} aria-hidden="true" />
                Import trades
              </ButtonLink>
              <ButtonLink
                href={
                  accountFilter
                    ? `/app/trades/new?account=${accountFilter}`
                    : "/app/trades/new"
                }
                variant="primary"
                size="md"
              >
                <Plus className="size-4" strokeWidth={2} aria-hidden="true" />
                Add trade
              </ButtonLink>
            </div>
          ) : null}
        </div>
      </header>

      {one(params.deleted) === "1" ? (
        <p role="status" className="border-line bg-surface text-muted mb-8 rounded-xl border px-4 py-3 text-small">
          The trade was deleted. Nothing else was changed.
        </p>
      ) : null}

      {accounts.length === 0 ? (
        <div className="border-line rounded-2xl border p-8">
          {/*
           * Add Trade is not offered here, because it cannot be completed. The header
           * button is already conditional on having an account; this states the reason
           * and sends the trader somewhere that works.
           *
           * ?next=trade is an intent, not a destination: the server maps that one
           * literal onto a route it chooses itself, so nothing here can be pointed at
           * an address a caller supplies.
           */}
          <EmptyState
            icon={Wallet}
            label="No accounts yet"
            title="Create an account to start recording trades."
            description="Trades belong to an account so Vertsai can keep evaluation, funded and cash performance separate. Make one and you will come straight back here to record your first trade."
            action={
              <ButtonLink href="/app/accounts/new?next=trade" variant="primary" size="sm">
                Create account
              </ButtonLink>
            }
          />
        </div>
      ) : (
        <>
          <TradeFilters accounts={accounts} value={filters} />

          {scopedAccount ? (
            <p className="text-faint mt-4 text-small">
              Showing {accountDisplayName(scopedAccount)} only — {scopedAccount.currency},{" "}
              {scopedAccount.timezone}.{" "}
              <Link
                href={`/app/accounts/${scopedAccount.id}`}
                className="text-muted hover:text-accent underline transition-colors duration-150"
              >
                Account overview
              </Link>
            </p>
          ) : null}

          {page.cursorMissing ? (
            <p role="status" className="border-line bg-surface text-muted mt-6 rounded-xl border px-4 py-3 text-small">
              That page position is no longer valid for these filters, so this is the
              newest page again.
            </p>
          ) : null}

          {/*
           * What is on this page, in both units.
           *
           * Every row below is one trade, whatever number of fills it took — which is
           * exactly the distinction a trader loses when a broker statement shows them
           * forty executions and they read it as forty trades.
           *
           * "on this page" is not padding. Firestore has no free total and the reader
           * above is a page rather than a history, so this counts what is rendered and
           * says so — the same reason the pager below says "Page 2" and not "26–50 of".
           */}
          {page.trades.length > 0 ? (
            <p className="text-faint mt-6 text-small">
              {describeTradeVolume(
                page.trades.length,
                page.trades.reduce((total, trade) => total + trade.executions.length, 0),
              )}{" "}
              on this page.
            </p>
          ) : null}

          {/* The empty state keeps its own spacing; the summary supplies it otherwise. */}
          <div className={page.trades.length > 0 ? "mt-4" : "mt-8"}>
            {page.trades.length === 0 ? (
              <div className="border-line rounded-2xl border p-8">
                <EmptyState
                  icon={LineChart}
                  label={filtered ? "Nothing matches" : "No trades yet"}
                  title={
                    filtered
                      ? "No trades match these filters."
                      : "Your history starts with one trade."
                  }
                  description={
                    filtered
                      ? "Widen the dates, or clear the filters to see everything you have recorded."
                      : "Record what you did and Vertsai works out the rest — direction, average entry and exit, fees, realised P&L and which trading day it belongs to, all from the fills themselves."
                  }
                  action={
                    filtered ? (
                      <Link href="/app/trades" className="text-accent text-small underline">
                        Clear the filters
                      </Link>
                    ) : (
                      <ButtonLink href="/app/trades/new" variant="primary" size="sm">
                        Add your first trade
                      </ButtonLink>
                    )
                  }
                />
              </div>
            ) : (
              <TradeListSelection
                trades={page.trades}
                accounts={byId}
                setups={setupsByTrade}
                deleteTrades={deleteTradesAction}
              />
            )}
          </div>

          {/*
           * Positions in the list, not a count of everything. Firestore has no free
           * total, and printing "1–25 of 25" from the length of one page would state a
           * total that was never computed.
           */}
          {page.trades.length > 0 ? (
            <nav
              aria-label="Pagination"
              className="border-line mt-8 flex flex-wrap items-center justify-between gap-4 border-t pt-6"
            >
              <p className="text-faint text-small">
                Page {trail.length + 1}
                {page.nextCursor === null ? " — the end of your history." : "."}
              </p>

              <div className="flex items-center gap-2">
                {trail.length > 0 ? (
                  <>
                    <Link
                      href={withParams(filters, [])}
                      className="border-line text-muted hover:border-line-strong hover:text-text rounded-full border px-4 py-2 text-small transition-colors duration-150"
                    >
                      Newest
                    </Link>
                    <Link
                      href={withParams(filters, trail.slice(0, -1))}
                      className="border-line text-muted hover:border-line-strong hover:text-text rounded-full border px-4 py-2 text-small transition-colors duration-150"
                    >
                      Previous
                    </Link>
                  </>
                ) : null}

                {page.nextCursor && trail.length < MAX_TRAIL ? (
                  <Link
                    href={withParams(filters, [...trail, page.nextCursor])}
                    className="border-line-strong text-text hover:bg-surface inline-flex items-center gap-2 rounded-full border px-4 py-2 text-small transition-colors duration-150"
                  >
                    Older
                    <ArrowRight className="size-3.5" aria-hidden="true" />
                  </Link>
                ) : null}
              </div>
            </nav>
          ) : null}
        </>
      )}
    </div>
  );
}
