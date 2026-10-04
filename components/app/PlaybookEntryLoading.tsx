"use client";

import { usePathname } from "next/navigation";

import { playbookEntryFrame } from "@/app/app/playbook/playbook-loading";
import { PlaybookFirstRun } from "@/components/app/PlaybookFirstRun";
import { usePresenceRaw } from "@/components/app/PresenceStamp";
import { parsePresence, presenceFor } from "@/lib/presence";
import type { Theme } from "@/lib/theme";

/**
 * Entering the Playbook: the frame for the screen that is actually coming.
 *
 * Read in the browser at the moment of the click from the signed-in trader's own
 * presentation hint — whether they have any setup (lib/presence); a hint stamped for another
 * trader, or any hint when `sessionTag` is unknown, is ignored. playbookEntryFrame decides:
 *
 * - no setups: the first-run itself, exactly as it arrives, with no mountain behind it;
 * - setups: the Playbook's own header under the mountain (`library`, drawn on the server);
 * - not known: the page's own ground and nothing on it;
 * - a setup, a new setup or an edit form: the frame those have always had (`other`).
 *
 * Presentation only: the page reads the setups and decides what shows. The first-run needs
 * the theme to choose its desk; without a readable theme cookie the frame is neutral.
 */
export function PlaybookEntryLoading({
  theme,
  presence,
  sessionTag,
  library,
  other,
}: {
  theme: Theme | null;
  presence: string | null;
  sessionTag: string | null;
  library: React.ReactNode;
  other: React.ReactNode;
}) {
  const known = presenceFor(parsePresence(usePresenceRaw(presence)), sessionTag);
  const frame = playbookEntryFrame({ setups: known.setups, pathname: usePathname() });

  if (frame === "other") return other;
  if (frame === "library") return library;

  if (frame === "first-run" && theme) {
    return (
      <div data-route-loading="Playbook">
        <span role="status" aria-live="polite" className="sr-only">Loading Playbook…</span>
        <PlaybookFirstRun theme={theme} createHref="/app/playbook/new" />
      </div>
    );
  }

  return (
    <div data-route-loading="Playbook" role="status" aria-live="polite">
      <span className="sr-only">Loading Playbook…</span>
    </div>
  );
}
