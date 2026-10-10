import { getLimitedUseToken } from "firebase/app-check";

import { getFirebaseAppCheck } from "@/lib/firebase-app-check";

/**
 * A fresh limited-use App Check token for one Insights wording request, or undefined where this
 * browser cannot attest. Handed straight to the server action that spends it; never stored,
 * logged or put in a URL.
 */
export async function insightsAppCheckToken(): Promise<string | undefined> {
  try {
    const { token } = await getLimitedUseToken(getFirebaseAppCheck());
    return token;
  } catch {
    return undefined;
  }
}
