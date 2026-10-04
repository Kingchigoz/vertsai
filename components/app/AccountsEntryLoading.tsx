"use client";

import { usePathname } from "next/navigation";

import { accountsEntryFrame } from "@/app/app/accounts/accounts-loading";
import { AccountsFirstRun } from "@/components/app/AccountsFirstRun";
import { usePresenceRaw } from "@/components/app/PresenceStamp";
import { parsePresence, presenceFor } from "@/lib/presence";
import type { Theme } from "@/lib/theme";

/**
 * Entering Accounts: the frame for the screen that is actually coming.
 *
 * Read in the browser at the moment of the click, from the signed-in trader's own
 * presentation hint (lib/presence) and the address — accountsEntryFrame decides. A hint
 * stamped for another trader, or any hint when `sessionTag` is unknown, is ignored, and the
 * frame is neutral. Presentation only: the page reads the accounts and decides what shows.
 *
 * - no account: the first-run itself, exactly as it arrives, with no mountain behind it;
 * - accounts: the workspace's own header and placeholders under the mountain (`workspace`,
 *   drawn on the server so the plate starts downloading with the first paint);
 * - not known: the page's own ground and nothing on it;
 * - an account or its edit form: the skeleton those have always had (`other`).
 *
 * The first-run needs the theme to choose its desk; without a readable theme cookie it is
 * left out rather than guessed, and the frame is neutral.
 */
export function AccountsEntryLoading({
  theme,
  presence,
  sessionTag,
  workspace,
  other,
}: {
  theme: Theme | null;
  presence: string | null;
  sessionTag: string | null;
  workspace: React.ReactNode;
  other: React.ReactNode;
}) {
  const known = presenceFor(parsePresence(usePresenceRaw(presence)), sessionTag);
  const frame = accountsEntryFrame({ accounts: known.accounts, pathname: usePathname() });

  if (frame === "other") return other;
  if (frame === "workspace") return workspace;

  if (frame === "first-run" && theme) {
    return (
      <div data-route-loading="Accounts">
        <span role="status" aria-live="polite" className="sr-only">Loading Accounts…</span>
        <AccountsFirstRun theme={theme} createHref="/app/accounts/new" />
      </div>
    );
  }

  return (
    <div data-route-loading="Accounts" role="status" aria-live="polite">
      <span className="sr-only">Loading Accounts…</span>
    </div>
  );
}
