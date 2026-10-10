import { cookies } from "next/headers";

import { InsightsEntryLoading } from "@/components/app/InsightsEntryLoading";
import { AccountSelectPlaceholder } from "@/components/app/CalendarAccountSelect";
import { WorkspaceLoadingBackdrop } from "@/components/app/WorkspaceLoadingBackdrop";
import { AppPage } from "@/components/layout/AppPage";
import { SESSION_COOKIE } from "@/lib/auth/constants";
import { PRESENCE_COOKIE } from "@/lib/presence";
import { presenceTagFromSessionCookie } from "@/lib/presence-identity";
import { THEME_COOKIE, readTheme } from "@/lib/theme";

/*
 * Insights' loading boundary: the populated workspace's heading and chooser held under
 * its shared backdrop for a trader known to have an account; the unchanged first-run
 * invitation for one known to have none. An unknown hint remains neutral. No findings
 * or financial values are invented; only the existing heading and chooser boxes are held.
 *
 * It reads cookies and nothing else: no session verification, no database. The session
 * cookie's trader is tagged without verification only to ignore another trader's hint
 * (lib/presence-identity); it grants nothing.
 */
export default async function Loading() {
  const store = await cookies();
  return (
    <InsightsEntryLoading
      theme={readTheme(store.get(THEME_COOKIE)?.value)}
      presence={store.get(PRESENCE_COOKIE)?.value ?? null}
      sessionTag={presenceTagFromSessionCookie(store.get(SESSION_COOKIE)?.value)}
      workspace={
        <WorkspaceLoadingBackdrop>
          <AppPage className="py-6">
            <header aria-hidden="true" className="flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-0">
                <p className="text-text text-[2rem] leading-tight font-semibold tracking-[-0.02em]">Insights</p>
                <p className="text-muted mt-1 text-[0.9375rem]">Patterns Vertsai finds in your trading.</p>
              </div>
              <AccountSelectPlaceholder />
            </header>
          </AppPage>
        </WorkspaceLoadingBackdrop>
      }
    />
  );
}
