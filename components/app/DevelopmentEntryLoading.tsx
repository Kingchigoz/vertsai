"use client";

import { developmentEntryFrame } from "@/app/app/development/development-loading";
import { DevelopmentScreen } from "@/components/app/DevelopmentScreen";
import { usePresenceRaw } from "@/components/app/PresenceStamp";
import { parsePresence, presenceFor } from "@/lib/presence";

/**
 * Entering Development: the screen that is coming, before anything is read.
 *
 * A trader known to have a current focus gets the workspace's own shape (`workspace`, drawn by the
 * loading boundary in the page's own frame); one known to have none gets the first-run screen
 * itself, its action drawn without a destination; anything else a neutral frame. The hint is the
 * signed-in trader's own (lib/presence); another trader's, or any when `sessionTag` is unknown, is
 * ignored. Presentation only: the page reads the focus and draws the real screen.
 *
 * The first run (4l) needs no theme: it is drawn in the app's own tokens. A trader known to have no
 * account gets its "Add an account" case; otherwise its "Start a focus" case, with the action drawn
 * without a destination and no suggestion until the page arrives.
 */
export function DevelopmentEntryLoading({ presence, sessionTag, workspace }: { presence: string | null; sessionTag: string | null; workspace: React.ReactNode }) {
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

  if (frame === "neutral") {
    return (
      <div data-route-loading="Development" role="status" aria-live="polite">
        <span className="sr-only">Loading Development…</span>
      </div>
    );
  }

  return (
    <div data-route-loading="Development">
      <span role="status" aria-live="polite" className="sr-only">Loading Development…</span>
      <DevelopmentScreen start={{ hasAccount: known.accounts === false ? false : null, suggestion: null }} />
    </div>
  );
}
