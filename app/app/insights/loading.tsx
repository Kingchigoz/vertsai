import { cookies } from "next/headers";

import { InsightsEntryLoading } from "@/components/app/InsightsEntryLoading";
import { InsightsSkeleton } from "@/components/app/insights/InsightsSkeleton";
import { WorkspaceLoadingBackdrop } from "@/components/app/WorkspaceLoadingBackdrop";
import { SESSION_COOKIE } from "@/lib/auth/constants";
import { PRESENCE_COOKIE } from "@/lib/presence";
import { presenceTagFromSessionCookie } from "@/lib/presence-identity";
import { THEME_COOKIE, readTheme } from "@/lib/theme";

/*
 * Insights' loading boundary: for a trader with an account, the populated workspace's shape inside
 * the shared mountain backdrop (WorkspaceLoadingBackdrop), as Calendar and Finance load; for one
 * without, the first-run invitation (InsightsEntryLoading decides, from the signed-in trader's own
 * presentation hint).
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
          <InsightsSkeleton />
        </WorkspaceLoadingBackdrop>
      }
    />
  );
}
