import { cookies } from "next/headers";

import { CalendarEntryLoading, CalendarWorkspaceSkeleton } from "@/components/app/CalendarEntryLoading";
import { SESSION_COOKIE } from "@/lib/auth/constants";
import { PRESENCE_COOKIE } from "@/lib/presence";
import { presenceTagFromSessionCookie } from "@/lib/presence-identity";

import { utcDay } from "./calendar-loading";

/*
 * Calendar's loading boundary: the frame for the screen that is actually coming.
 *
 * A trader with no account gets the page's own "add an account" screen; one with accounts gets
 * the Calendar's own heading and tabs with placeholders; and when that is not known, nothing at
 * all (CalendarEntryLoading decides, from the signed-in trader's own presentation hint). Like the
 * page since the redesign, no mountain behind it.
 *
 * It reads cookies and nothing else: no session verification, no database. The session
 * cookie's trader is tagged without verification only to ignore another trader's hint
 * (lib/presence-identity); it grants nothing.
 */
export default async function Loading() {
  const store = await cookies();
  return (
    <CalendarEntryLoading
      presence={store.get(PRESENCE_COOKIE)?.value ?? null}
      sessionTag={presenceTagFromSessionCookie(store.get(SESSION_COOKIE)?.value)}
      workspace={<CalendarWorkspaceSkeleton serverToday={utcDay(new Date())} />}
    />
  );
}
