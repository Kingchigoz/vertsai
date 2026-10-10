"use client";

import { developmentEntryFrame } from "@/app/app/development/development-loading";
import { DevelopmentScreen } from "@/components/app/DevelopmentScreen";
import { usePresenceRaw } from "@/components/app/PresenceStamp";
import { parsePresence, presenceFor } from "@/lib/presence";
import type { Theme } from "@/lib/theme";

/**
 * Entering Development: the screen that is coming, before anything is read.
 *
 * A trader known to have a current focus gets the workspace's own shape (`workspace`, drawn by the
 * loading boundary inside the mountain backdrop); one known to have none gets the first-run screen
 * itself, its action drawn without a destination; anything else a neutral frame. The hint is the
 * signed-in trader's own (lib/presence); another trader's, or any when `sessionTag` is unknown, is
 * ignored. Presentation only: the page reads the focus and draws the real screen.
 *
 * The room needs the theme; without a readable theme cookie the frame is neutral rather than a
 * guessed plate.
 */
export function DevelopmentEntryLoading({ theme, presence, sessionTag, workspace }: { theme: Theme | null; presence: string | null; sessionTag: string | null; workspace: React.ReactNode }) {
  const known = presenceFor(parsePresence(usePresenceRaw(presence)), sessionTag);
  const frame = developmentEntryFrame(known.development, known.accounts);

  if (frame === "workspace") {
    return (
      <div data-route-loading="Development">
        <span role="status" aria-live="polite" className="sr-only">Loading Development…</span>
        {workspace}
      </div>
    );
  }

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
      <DevelopmentScreen theme={theme} action={null} />
    </div>
  );
}
