"use client";

import { insightsEntryFrame } from "@/app/app/insights/insights-loading";
import { AccountSelectPlaceholder } from "@/components/app/CalendarAccountSelect";
import { InsightsFirstRun } from "@/components/app/InsightsFirstRun";
import { usePresenceRaw } from "@/components/app/PresenceStamp";
import { parsePresence, presenceFor } from "@/lib/presence";
import type { Theme } from "@/lib/theme";

const noHref = () => "/app/insights";

/**
 * Entering Insights: the screen itself, before the accounts are read.
 *
 * Insights draws the same invitation for every trader; only its header depends on whether
 * they have an account. So this draws that very screen — its desk, its copy, its one control —
 * with the chooser's box held for a trader known to have an account, without it for one known
 * to have none, and nothing when that is not known. The hint is the signed-in trader's own
 * (lib/presence); another trader's, or any when `sessionTag` is unknown, is ignored.
 * Presentation only: the page reads the accounts and draws the real chooser.
 *
 * The desk needs the theme; without a readable theme cookie the frame is neutral rather than
 * a guessed plate.
 */
export function InsightsEntryLoading({ theme, presence, sessionTag }: { theme: Theme | null; presence: string | null; sessionTag: string | null }) {
  const known = presenceFor(parsePresence(usePresenceRaw(presence)), sessionTag);
  const frame = insightsEntryFrame(known.accounts);

  if (frame === "neutral" || !theme) {
    return (
      <div data-route-loading="Insights" role="status" aria-live="polite">
        <span className="sr-only">Loading Insights…</span>
      </div>
    );
  }

  return (
    <div data-route-loading="Insights">
      <span role="status" aria-live="polite" className="sr-only">Loading Insights…</span>
      <InsightsFirstRun
        theme={theme}
        accounts={[]}
        account={undefined}
        accountHref={noHref}
        chooser={frame === "with-account" ? <AccountSelectPlaceholder /> : undefined}
      />
    </div>
  );
}
