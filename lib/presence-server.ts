import "server-only";

import { cookies } from "next/headers";

import {
  PRESENCE_COOKIE,
  PRESENCE_COOKIE_MAX_AGE,
  applyPresence,
  parsePresence,
  serializePresence,
  type PresencePatch,
} from "@/lib/presence";
import { presenceTag } from "@/lib/presence-identity";

export { presenceTag };

/**
 * Records what a write has just made true, from inside the Server Action that made it.
 *
 * Only for Server Actions: a page cannot set a cookie while it renders. Setting it here also
 * clears the router's client cache, as any action's cookie write does, so no loading screen
 * prefetched before the write can stand for the trader as they were.
 */
export async function markPresence(uid: string, patch: PresencePatch): Promise<void> {
  const store = await cookies();
  const next = applyPresence(parsePresence(store.get(PRESENCE_COOKIE)?.value), presenceTag(uid), patch);
  store.set(PRESENCE_COOKIE, serializePresence(next), {
    path: "/",
    maxAge: PRESENCE_COOKIE_MAX_AGE,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    /* Read in the browser by the loading screens, which choose their frame at the moment of the click. */
    httpOnly: false,
  });
}
