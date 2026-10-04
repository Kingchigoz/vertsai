"use client";

import { developmentEntryFrame } from "@/app/app/development/development-loading";
import { AccountSelectPlaceholder } from "@/components/app/CalendarAccountSelect";
import { DevelopmentScreen } from "@/components/app/DevelopmentScreen";
import { usePresenceRaw } from "@/components/app/PresenceStamp";
import { parsePresence, presenceFor } from "@/lib/presence";
import type { Theme } from "@/lib/theme";

/**
 * Entering Development: the screen itself, before the accounts are read.
 *
 * Development draws the same invitation for every trader; only its header depends on whether
 * they have an account. So this draws that very screen — its wall, header, room and call to
 * start — with the chooser's box held for a trader known to have an account, without it for
 * one known to have none, and nothing when that is not known. The hint is the signed-in
 * trader's own (lib/presence); another trader's, or any when `sessionTag` is unknown, is
 * ignored. Presentation only: the page reads the accounts and draws the real chooser.
 *
 * The room needs the theme; without a readable theme cookie the frame is neutral rather than a
 * guessed plate.
 */
export function DevelopmentEntryLoading({ theme, presence, sessionTag }: { theme: Theme | null; presence: string | null; sessionTag: string | null }) {
  const known = presenceFor(parsePresence(usePresenceRaw(presence)), sessionTag);
  const frame = developmentEntryFrame(known.accounts);

  if (frame === "neutral" || !theme) {
    return (
      <div data-route-loading="Development" role="status" aria-live="polite">
        <span className="sr-only">Loading Development…</span>
      </div>
    );
  }

  return (
    <div data-route-loading="Development">
      <span role="status" aria-live="polite" className="sr-only">Loading Development…</span>
      <DevelopmentScreen theme={theme} chooser={frame === "with-account" ? <AccountSelectPlaceholder /> : null} />
    </div>
  );
}
