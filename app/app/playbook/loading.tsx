import { cookies } from "next/headers";

import { PlaybookLoading } from "@/components/app/AppRouteLoading";
import { PlaybookHeader } from "@/components/app/PlaybookChrome";
import { SECTION_WIDTH } from "@/components/app/PlaybookParts";
import { PlaybookEntryLoading } from "@/components/app/PlaybookEntryLoading";
import { WorkspaceLoadingBackdrop } from "@/components/app/WorkspaceLoadingBackdrop";
import { AppPage } from "@/components/layout/AppPage";
import { SESSION_COOKIE } from "@/lib/auth/constants";
import { PRESENCE_COOKIE } from "@/lib/presence";
import { presenceTagFromSessionCookie } from "@/lib/presence-identity";
import { THEME_COOKIE, readTheme } from "@/lib/theme";

/*
 * The Playbook's loading boundary: the frame for the screen that is actually coming.
 *
 * On the Playbook itself, a trader with no setup gets the first-run (no mountain), one with
 * setups gets the Playbook's own header in its own column under the mountain, and when that is
 * not known, nothing at all (PlaybookEntryLoading decides, from the signed-in trader's own
 * presentation hint — never anything about accounts: the Playbook is the trader's). A setup,
 * a new setup and an edit form load behind this boundary too, and keep the frame and
 * mountain they have always had.
 *
 * It reads cookies and nothing else: no session verification, no database. The session
 * cookie's trader is tagged without verification only to ignore another trader's hint
 * (lib/presence-identity); it grants nothing.
 */
export default async function Loading() {
  const store = await cookies();
  return (
    <PlaybookEntryLoading
      theme={readTheme(store.get(THEME_COOKIE)?.value)}
      presence={store.get(PRESENCE_COOKIE)?.value ?? null}
      sessionTag={presenceTagFromSessionCookie(store.get(SESSION_COOKIE)?.value)}
      library={
        <WorkspaceLoadingBackdrop>
          <div data-route-loading="Playbook">
            <span role="status" aria-live="polite" className="sr-only">Loading Playbook…</span>
            <AppPage className="pb-8">
              <div className={SECTION_WIDTH}>
                <PlaybookHeader />
              </div>
            </AppPage>
          </div>
        </WorkspaceLoadingBackdrop>
      }
      other={
        <WorkspaceLoadingBackdrop>
          <PlaybookLoading />
        </WorkspaceLoadingBackdrop>
      }
    />
  );
}
