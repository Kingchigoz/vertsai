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
 * A trader known to have an account receives the populated workspace's header supplied
 * by the loading boundary; one known to have none receives the unchanged first-run
 * invitation, and nothing is drawn when that is not known. A presentation hint cannot
 * establish sufficient history; the page still decides whether findings or first-run show. The hint is the signed-in trader's own
 * (lib/presence); another trader's, or any when `sessionTag` is unknown, is ignored.
 * Presentation only: the page reads the accounts and draws the real chooser.
 *
 * The desk needs the theme; without a readable theme cookie the frame is neutral rather than
 * a guessed plate.
 */
export function InsightsEntryLoading({ theme, presence, sessionTag, workspace }: { theme: Theme | null; presence: string | null; sessionTag: string | null; workspace: React.ReactNode }) {
  const known = presenceFor(parsePresence(usePresenceRaw(presence)), sessionTag);
  const frame = insightsEntryFrame(known.accounts);

  if (frame === "neutral" || !theme) {
    return (
      <div data-route-loading="Insights" role="status" aria-live="polite">
        <span className="sr-only">Loading Insights…</span>
      </div>
    );
  }

  if (known.accounts === true) {
    return (
      <div data-route-loading="Insights">
        <span role="status" aria-live="polite" className="sr-only">Loading Insights…</span>
        {workspace}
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
