import { getLimitedUseToken } from "firebase/app-check";

import { getFirebaseAppCheck } from "@/lib/firebase-app-check";

/**
 * A fresh limited-use App Check token for one coach request that could generate a reply, or
 * undefined where this browser cannot attest (anywhere but local development until production
 * App Check exists, or a debug token that is not registered).
 *
 * Called only from the handlers of an intentional request: sending a message, asking again,
 * starting an open conversation. Never on render, open, refresh or navigation. The token is
 * handed straight to the server action that spends it, in the request body; it is never
 * stored, logged, put in a URL, or shown. A failure here is not reported: the server refuses
 * the reply for want of a token, and says so in its own words.
 */
export async function coachAppCheckToken(): Promise<string | undefined> {
  try {
    const { token } = await getLimitedUseToken(getFirebaseAppCheck());
    return token;
  } catch {
    return undefined;
  }
}
