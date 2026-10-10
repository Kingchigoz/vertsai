import { Plus, Upload, Wallet } from "lucide-react";

import { ButtonLink } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { SectionLabel } from "@/components/ui/SectionLabel";

/**
 * The Trades column, inside AppPage. Shared with the loading screens so they cannot drift.
 * Like Finance, Trades fills the workspace at every width: AppPage already widens the gutter
 * on large monitors and caps the content for ultrawide screens, so a page never floats in a
 * band of empty canvas. List and detail share it, so opening a trade never moves the edge.
 */
export const TRADES_COLUMN = "w-full pb-4";
export const TRADE_DETAIL_COLUMN = TRADES_COLUMN;

/**
 * The top of the Trades page: what it is and, for a trader with an account, the two ways to
 * add to it. Nothing in it depends on the trades themselves, so the loading screen draws this
 * same header and the page that arrives lands on it unmoved.
 */
export function TradesHeader({ addTradeHref }: { /** Null when the trader has no account to record a trade on. */ addTradeHref: string | null }) {
  return (
    <header className="pt-12 pb-8 lg:pt-14">
      <SectionLabel as="p">Trades</SectionLabel>

      <div className="mt-5 flex flex-wrap items-start justify-between gap-x-8 gap-y-5">
        <div>
          <h1 className="text-[clamp(1.75rem,3.2vw,2.5rem)] leading-[1.05] font-semibold tracking-[-0.03em]">
            Trades
          </h1>
          <p className="text-muted mt-4 max-w-xl text-small">
            Every trade you have recorded. Figures come from your own fills and stay in each account&apos;s currency.
          </p>
        </div>

        {addTradeHref ? (
          <div className="flex shrink-0 flex-wrap items-center gap-3">
            {/* Quieter than Add trade: importing is the occasional act, typing is the daily one. */}
            <ButtonLink href="/app/trades/import" variant="secondary" size="md">
              <Upload className="size-4" strokeWidth={2} aria-hidden="true" />
              Import trades
            </ButtonLink>
            <ButtonLink href={addTradeHref} variant="primary" size="md">
              <Plus className="size-4" strokeWidth={2} aria-hidden="true" />
              Add trade
            </ButtonLink>
          </div>
        ) : null}
      </div>
    </header>
  );
}

/**
 * Trades for a trader with no account: why there is nothing to add yet, and where to go.
 * Drawn by the page and, when the trader is known to have none, by the loading screen.
 */
export function TradesNoAccount() {
  return (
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
  );
}
