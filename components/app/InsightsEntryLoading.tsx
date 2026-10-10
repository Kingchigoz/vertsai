"use client";

import { insightsEntryFrame } from "@/app/app/insights/insights-loading";
import { InsightsFirstRun } from "@/components/app/InsightsFirstRun";
import { usePresenceRaw } from "@/components/app/PresenceStamp";
import { parsePresence, presenceFor } from "@/lib/presence";
import type { Theme } from "@/lib/theme";

const noHref = () => "/app/insights";

/**
 * Entering Insights: the screen itself, before the accounts are read.
 *
 * A trader known to have an account is drawn the populated screen's shape (InsightsSkeleton),
 * because that is where a trader with history lands; one known to have none is drawn the
 * first-run invitation they will see, without a chooser; and nothing is drawn when that is not
 * known. The hint is the signed-in trader's own
 * (lib/presence); another trader's, or any when `sessionTag` is unknown, is ignored.
 * Presentation only: the page reads the accounts and draws the real chooser.
 *
 * The desk needs the theme; without a readable theme cookie the frame is neutral rather than
 * a guessed plate.
 */
export function InsightsEntryLoading({
  theme,
  presence,
  sessionTag,
  workspace,
}: {
  theme: Theme | null;
  presence: string | null;
  sessionTag: string | null;
  /** The populated workspace's skeleton, mountain included, drawn by the loading boundary on the server. */
  workspace: React.ReactNode;
}) {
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
      {frame === "with-account" ? (
        workspace
      ) : (
        <InsightsFirstRun theme={theme} accounts={[]} account={undefined} accountHref={noHref} />
      )}
    </div>
  );
}
