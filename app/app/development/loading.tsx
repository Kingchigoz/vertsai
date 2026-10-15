import { cookies } from "next/headers";

import { DevelopmentEntryLoading } from "@/components/app/DevelopmentEntryLoading";
import { NestedRouteLoading } from "@/components/app/NestedRouteLoading";
import { DevelopmentSkeleton } from "@/components/app/development/DevelopmentSkeleton";
import { SESSION_COOKIE } from "@/lib/auth/constants";
import { PRESENCE_COOKIE } from "@/lib/presence";
import { presenceTagFromSessionCookie } from "@/lib/presence-identity";

import HistoryLoading from "./history/loading";
import NewFocusLoading from "./new/loading";
import ReviewLoading from "./review/loading";

/*
 * Development's loading boundary: for a trader with a current focus, the workspace's shape inside
 * the same frame as the page (no backdrop since option C, as Calendar and Insights load); for one
 * without, the first-run screen (DevelopmentEntryLoading decides, from the signed-in trader's own
 * presentation hint).
 *
 * It reads cookies and nothing else: no session verification, no database. The session
 * cookie's trader is tagged without verification only to ignore another trader's hint
 * (lib/presence-identity); it grants nothing.
 */
export default async function Loading() {
  const store = await cookies();
  /* Start a focus, Review and Past focuses in their own frames (NestedRouteLoading): this boundary shows first on the way to them. */
  return (
    <NestedRouteLoading
      routes={[
        { pattern: "/app/development/new", label: "Start a focus", frame: <NewFocusLoading /> },
        { pattern: "/app/development/review", label: "Review", frame: <ReviewLoading /> },
        { pattern: "/app/development/history", label: "Past focuses", frame: <HistoryLoading /> },
      ]}
    >
      <DevelopmentEntryLoading
        presence={store.get(PRESENCE_COOKIE)?.value ?? null}
        sessionTag={presenceTagFromSessionCookie(store.get(SESSION_COOKIE)?.value)}
        workspace={<DevelopmentSkeleton />}
      />
    </NestedRouteLoading>
  );
}
