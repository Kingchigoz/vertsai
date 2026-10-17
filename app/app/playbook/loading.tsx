import { cookies } from "next/headers";

import { PlaybookLoading } from "@/components/app/AppRouteLoading";
import { PlaybookHeader } from "@/components/app/PlaybookChrome";
import { SECTION_WIDTH } from "@/components/app/PlaybookParts";
import { NestedRouteLoading } from "@/components/app/NestedRouteLoading";
import { PlaybookEntryLoading } from "@/components/app/PlaybookEntryLoading";
import { AppPage } from "@/components/layout/AppPage";
import { SESSION_COOKIE } from "@/lib/auth/constants";
import { PRESENCE_COOKIE } from "@/lib/presence";
import { presenceTagFromSessionCookie } from "@/lib/presence-identity";
import { loadingTheme } from "@/components/app/workspace-theme";

import LoadingEditSetup from "./[setupId]/edit/loading";
import LoadingSetup from "./[setupId]/loading";
import LoadingNewSetup from "./new/loading";

/*
 * The Playbook's loading boundary: the frame for the screen that is actually coming.
 *
 * On the Playbook itself, a trader with no setup gets the first-run, one with setups gets the
 * Playbook's own header in its own column (no mountain, as the page), and when that is
 * not known, nothing at all (PlaybookEntryLoading decides, from the signed-in trader's own
 * presentation hint — never anything about accounts: the Playbook is the trader's). A setup,
 * a new setup and an edit form load behind this boundary too, in their own frame; since the
 * redesign (2026-10-14) none of these pages has the mountain, so neither does their frame.
 *
 * It reads cookies; only when no theme cookie is set does loadingTheme also ask the session
 * and stored preference, so the skeleton matches the page (MOBILE-GLITCH-001). The session
 * cookie's trader is tagged without verification only to ignore another trader's hint
 * (lib/presence-identity); it grants nothing.
 */
export default async function Loading() {
  const store = await cookies();
  /* A new setup, a setup and its edit form in their own frames (NestedRouteLoading): this boundary shows first on the way to them. */
  return (
    <NestedRouteLoading
      routes={[
        { pattern: "/app/playbook/new", label: "New setup", frame: <LoadingNewSetup /> },
        { pattern: "/app/playbook/*/edit", label: "Edit setup", frame: <LoadingEditSetup /> },
        { pattern: "/app/playbook/*", label: "Setup", frame: <LoadingSetup /> },
      ]}
    >
      <PlaybookEntryLoading
        theme={await loadingTheme()}
        presence={store.get(PRESENCE_COOKIE)?.value ?? null}
        sessionTag={presenceTagFromSessionCookie(store.get(SESSION_COOKIE)?.value)}
        library={
          <div data-route-loading="Playbook">
            <span role="status" aria-live="polite" className="sr-only">Loading Playbook…</span>
            <AppPage className="pb-8">
              <div className={SECTION_WIDTH}>
                <PlaybookHeader />
              </div>
            </AppPage>
          </div>
        }
        other={<PlaybookLoading />}
      />
    </NestedRouteLoading>
  );
}
