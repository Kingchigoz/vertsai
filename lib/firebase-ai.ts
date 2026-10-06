import { getAI, GoogleAIBackend, type AI } from "firebase/ai";

import { getFirebaseApp } from "@/lib/firebase";
import { getFirebaseAppCheck } from "@/lib/firebase-app-check";

/**
 * Firebase AI Logic for Vertsai — Gemini Developer API, local development only for now.
 *
 * There is no Gemini API key anywhere in this app. Firebase AI Logic proxies requests to
 * the Gemini Developer API on the project's behalf, and what stops anyone else spending
 * that quota is App Check, which Firebase AI Logic enforces. So App Check is not optional
 * here: it must exist before the AI service is created, because the service picks up App
 * Check from the app at creation and never looks again. getFirebaseAppCheck() also carries
 * every environment guard, so this throws anywhere App Check would.
 *
 * Limited-use tokens are requested per call rather than reusing the cached session token,
 * which is what Firebase recommends for AI Logic: a captured token cannot be replayed.
 */

let aiInstance: AI | undefined;

export function getVertsaiAI(): AI {
  if (aiInstance) return aiInstance;
  getFirebaseAppCheck();
  aiInstance = getAI(getFirebaseApp(), {
    backend: new GoogleAIBackend(),
    useLimitedUseAppCheckTokens: true,
  });
  return aiInstance;
}
