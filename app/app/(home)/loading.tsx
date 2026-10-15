import { cookies } from "next/headers";

import { HomeEntryLoading } from "@/components/app/home/HomeEntryLoading";
import { SESSION_COOKIE } from "@/lib/auth/constants";
import { PRESENCE_COOKIE } from "@/lib/presence";
import { presenceTagFromSessionCookie } from "@/lib/presence-identity";

/*
 * Home's loading boundary: the frame for the screen that is coming (HomeEntryLoading decides, from
 * the signed-in trader's own presentation hint). It reads cookies and nothing else: no session
 * verification, no database.
 */
export default async function Loading() {
  const store = await cookies();
  return <HomeEntryLoading presence={store.get(PRESENCE_COOKIE)?.value ?? null} sessionTag={presenceTagFromSessionCookie(store.get(SESSION_COOKIE)?.value)} />;
}
