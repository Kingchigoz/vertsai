import { cookies } from "next/headers";

import { FinanceEntryLoading } from "@/components/app/finance/FinanceEntryLoading";
import { FinanceLoadingFrame } from "@/components/app/finance/FinanceLoadingShape";
import { AppPage } from "@/components/layout/AppPage";
import { SkeletonLine } from "@/components/ui/FormSkeleton";
import { SESSION_COOKIE } from "@/lib/auth/constants";
import { PRESENCE_COOKIE } from "@/lib/presence";
import { presenceTagFromSessionCookie } from "@/lib/presence-identity";

/**
 * Finance's loading boundary: the frame for the screen that is actually coming.
 *
 * A trader with no account, or none started on Overview, gets the illustrated first-run; a
 * trader whose Finance is under way gets the workspace's skeleton; and when that is not known
 * yet, nothing that would have to be taken back. FinanceEntryLoading chooses, in the browser,
 * from what the trader's own pages last established (lib/presence) — never from a read: this
 * boundary reads cookies and nothing else, no session verification and no database.
 *
 * It uses only the signed-in trader's own hint. The session cookie's trader is tagged here
 * without verification (presenceTagFromSessionCookie: a presentation-only comparison that
 * grants nothing) and a hint stamped by anyone else is ignored, so a trader who signs in after
 * another on this browser sees the neutral frame, never the previous trader's.
 *
 * The workspace's skeleton stands where the populated screen will put things: the heading,
 * the account and period selectors, the tab row, then the figures and two rows of panels.
 * How many tabs, which last row, and whether there are figures at all on Overview follow what
 * this tab has seen of the account in the URL (FinanceLoadingFrame). Nothing here is user
 * data and nothing is a number. A polite status names the destination; the pulse runs only
 * when motion is welcome.
 *
 * The mountain is drawn with that skeleton, in the shell's exact geometry, so a cold visit
 * starts its download with the first paint instead of when the page streams in. The
 * first-run has no mountain, and neither does its frame.
 */
export default async function FinanceLoading() {
  const store = await cookies();
  return (
    <FinanceEntryLoading
      presence={store.get(PRESENCE_COOKIE)?.value ?? null}
      sessionTag={presenceTagFromSessionCookie(store.get(SESSION_COOKIE)?.value)}
      shell={
        <div data-route-loading="Finance" role="status" aria-live="polite">
          <span className="sr-only">Loading Finance…</span>
          <AppPage>
            <div aria-hidden="true" className="pt-6 pb-16 motion-safe:animate-pulse">
              <FinanceLoadingFrame>
                <div className="mt-5 grid gap-4 xl:grid-cols-12 xl:gap-5">
                  <SkeletonLine className="h-80 rounded-[1.25rem] xl:col-span-8" />
                  <SkeletonLine className="h-80 rounded-[1.25rem] xl:col-span-4" />
                </div>
              </FinanceLoadingFrame>
            </div>
          </AppPage>
        </div>
      }
    />
  );
}
