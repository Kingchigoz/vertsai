"use client";

import { usePathname, useSearchParams } from "next/navigation";

import { newTradeHref, tradesEntryFrame } from "@/app/app/trades/trades-loading";
import { usePresenceRaw } from "@/components/app/PresenceStamp";
import { TradesListSkeleton } from "@/components/app/trades/TradesStates";
import { TRADES_COLUMN, TradesHeader, TradesNoAccount } from "@/components/app/TradesChrome";
import { WorkspaceBackdrop } from "@/components/app/WorkspaceMountain";
import { AppPage } from "@/components/layout/AppPage";
import type { Theme } from "@/lib/theme";
import { parsePresence, presenceFor } from "@/lib/presence";
import { requestedTradesAccount } from "@/lib/trades-account";

/**
 * Entering Trades: the frame for the screen that is actually coming.
 *
 * Read in the browser at the moment of the click from the signed-in trader's own
 * presentation hint (lib/presence); a hint stamped for another trader, or any hint when
 * `sessionTag` is unknown, is ignored. tradesEntryFrame decides. Every Trades frame starts
 * with the page's own header, which is the same whatever the trader has; what follows it is
 * drawn only when it is known, and no trade row is ever drawn before the trades are read.
 *
 * Presentation only: the page reads the accounts and the trades and decides what shows.
 */
export function TradesEntryLoading({ presence, sessionTag, other, theme = null }: { presence: string | null; sessionTag: string | null; other: React.ReactNode; /** The cookie theme, for the list's mountain; null leaves it out rather than guessing. */ theme?: Theme | null }) {
  const known = presenceFor(parsePresence(usePresenceRaw(presence)), sessionTag);
  const frame = tradesEntryFrame({ accounts: known.accounts, pathname: usePathname() });
  /* The account the list will be filtered to, read by the list's own rule: a repeated account is no account. */
  const requestedAccount = requestedTradesAccount(useSearchParams().getAll("account"));
  const requestedView = useSearchParams().get("view");
  const view = requestedView === "open" || requestedView === "closed" ? requestedView : "log";

  if (frame === "other") return other;

  return (
    <WorkspaceBackdrop theme={theme}>
    <AppPage>
    <div data-route-loading="Trades" className={TRADES_COLUMN}>
      <span role="status" aria-live="polite" className="sr-only">Loading Trades…</span>
      {/* The page's own actions. Add trade carries the account the address asks for, which New Trade checks. */}
      {frame === "no-account" ? null : <TradesHeader addTradeHref={frame === "workspace" ? newTradeHref(requestedAccount) : null} />}
      {frame === "workspace" ? <TradesListSkeleton view={view} /> : null}
      {frame === "no-account" ? <TradesNoAccount /> : null}
    </div>
    </AppPage>
    </WorkspaceBackdrop>
  );
}
