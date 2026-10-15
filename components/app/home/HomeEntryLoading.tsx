"use client";

import { HomeLoading } from "@/components/app/AppRouteLoading";
import { HomeFirstRun } from "@/components/app/home/HomeFirstRun";
import { usePresenceRaw } from "@/components/app/PresenceStamp";
import { AppPage } from "@/components/layout/AppPage";
import { parsePresence, presenceFor } from "@/lib/presence";

/**
 * Entering Home: the frame for the screen that is actually coming, read in the browser from the
 * signed-in trader's own presentation hint (lib/presence), as Calendar's is:
 *
 * - no account: Home's own first run (4n), "First, an account.", greeted by the name this tab
 *   last saw for this trader (HomeFirstRun's Greeting), or without one until the page arrives;
 * - accounts: the dashboard's frame (HomeLoading). An account with no trades yet lands on the
 *   first run instead; the hint does not know about trades, so that case still changes once;
 * - not known: the page's own ground and nothing on it.
 *
 * Presentation only: the page reads the accounts and trades and decides what shows.
 */
export function HomeEntryLoading({ presence, sessionTag }: { presence: string | null; sessionTag: string | null }) {
  const known = presenceFor(parsePresence(usePresenceRaw(presence)), sessionTag);

  if (known.accounts === true) return <HomeLoading />;

  if (known.accounts === false) {
    return (
      <AppPage className="py-6">
        <div data-route-loading="Home">
          <span role="status" aria-live="polite" className="sr-only">Loading Home…</span>
          <HomeFirstRun firstName={null} stage="no-accounts" tag={sessionTag} />
        </div>
      </AppPage>
    );
  }

  return (
    <div data-route-loading="Home" role="status" aria-live="polite">
      <span className="sr-only">Loading Home…</span>
    </div>
  );
}
