"use client";

import { usePathname } from "next/navigation";

import { financeEntryFrame, tabFromPath } from "@/app/app/finance/finance-tabs";
import { FinanceFirstRun } from "@/components/app/FinanceFirstRun";
import { usePresenceRaw } from "@/components/app/PresenceStamp";
import { parsePresence, presenceFor } from "@/lib/presence";

import { FinancePresenceTag } from "./FinanceLoadingShape";

/**
 * Entering Finance: the frame for the screen that is actually coming.
 *
 * Nothing has been read when this is drawn, so it goes by what the trader's own pages last
 * established (lib/presence), read in the browser at the moment of the click, and by the tab
 * in the address — financeEntryFrame decides:
 *
 * - no accounts: the first-run itself, which is exactly what arrives;
 * - accounts, Finance not started, Overview: the same first-run, with the account chooser and
 *   its one action held until the account they belong to is known;
 * - otherwise with accounts: the workspace's skeleton under the mountain (`shell`, drawn on
 *   the server so the mountain's plate starts downloading with the first paint);
 * - anything not known: the page's own ground and nothing on it, which implies nothing.
 *
 * The first-run needs the theme to choose its desk; without a readable theme cookie it is
 * left out rather than guessed, and the frame is neutral.
 *
 * Only the signed-in trader's own hint and skeleton memory are used: `sessionTag` is the
 * presence tag of the trader the session cookie names (lib/presence-identity), and anything
 * stamped by someone else — or anything at all when that tag is unknown — is ignored, so the
 * frame is neutral rather than another trader's. Presentation only; the server decides the rest.
 */
export function FinanceEntryLoading({
  presence,
  sessionTag,
  shell,
}: {
  presence: string | null;
  sessionTag: string | null;
  shell: React.ReactNode;
}) {
  const raw = usePresenceRaw(presence);
  const known = presenceFor(parsePresence(raw), sessionTag);
  const frame = financeEntryFrame({ accounts: known.accounts, finance: known.finance, tab: tabFromPath(usePathname()) });

  if (frame === "shell") return <FinancePresenceTag.Provider value={sessionTag}>{shell}</FinancePresenceTag.Provider>;

  if (frame === "hero" || frame === "hero-pending") {
    return (
      <div data-route-loading="Finance">
        <span role="status" aria-live="polite" className="sr-only">Loading Finance…</span>
        {frame === "hero" ? (
          <FinanceFirstRun account={null} first={{ primary: { label: "Add an account", href: "/app/accounts/new" }, secondary: null }} />
        ) : (
          <FinanceFirstRun account={{ name: null, kind: null }} first={null} accountSelect={<AccountSelectPlaceholder />} />
        )}
      </div>
    );
  }

  return (
    <div data-route-loading="Finance" role="status" aria-live="polite">
      <span className="sr-only">Loading Finance…</span>
    </div>
  );
}

/** The account chooser's own box — its border, padding and two lines of type — with nothing in it yet. */
function AccountSelectPlaceholder() {
  return (
    <div aria-hidden="true" className="border-line bg-surface w-full rounded-xl border px-3.5 py-2 sm:w-60">
      <span className="relative block text-[0.875rem] leading-tight">
        &nbsp;
        <span className="bg-surface-raised absolute inset-y-0.5 left-0 w-28 rounded-md" />
      </span>
      <span className="relative block text-[0.75rem] leading-tight">
        &nbsp;
        <span className="bg-surface-raised absolute inset-y-0.5 left-0 w-20 rounded-md" />
      </span>
    </div>
  );
}
