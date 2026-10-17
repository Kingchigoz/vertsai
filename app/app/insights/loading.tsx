import { cookies } from "next/headers";

import { InsightsEntryLoading } from "@/components/app/InsightsEntryLoading";
import { InsightsSkeleton } from "@/components/app/insights/InsightsSkeleton";
import { SESSION_COOKIE } from "@/lib/auth/constants";
import { PRESENCE_COOKIE } from "@/lib/presence";
import { presenceTagFromSessionCookie } from "@/lib/presence-identity";
import { loadingTheme } from "@/components/app/workspace-theme";

/*
 * Insights' loading boundary: for a trader with an account, the populated workspace's shape (no
 * mountain since the redesign, as Calendar and Finance); for one
 * without, the first-run invitation (InsightsEntryLoading decides, from the signed-in trader's own
 * presentation hint).
 *
 * It reads cookies; only when no theme cookie is set does loadingTheme also ask the session
 * and stored preference, so the skeleton matches the page (MOBILE-GLITCH-001). The session
 * cookie's trader is tagged without verification only to ignore another trader's hint
 * (lib/presence-identity); it grants nothing.
 */
export default async function Loading() {
  const store = await cookies();
  return (
    <InsightsEntryLoading
      theme={await loadingTheme()}
      presence={store.get(PRESENCE_COOKIE)?.value ?? null}
      sessionTag={presenceTagFromSessionCookie(store.get(SESSION_COOKIE)?.value)}
      workspace={<InsightsSkeleton />}
    />
  );
}
