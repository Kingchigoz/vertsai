import { CustomProvider, initializeAppCheck, type AppCheck } from "firebase/app-check";

import { getFirebaseApp } from "@/lib/firebase";

/**
 * Firebase App Check for Vertsai — local development only, for now.
 *
 * Firebase AI Logic enforces App Check, so every Gemini request from the browser has to
 * carry an App Check token. In production that token comes from an attestation provider
 * (reCAPTCHA Enterprise / Fraud Defense) bound to a real domain. localhost has no such
 * domain and must never be added to one, so local development uses the official debug
 * provider instead: the SDK generates a debug token once, keeps it in this browser's
 * IndexedDB, prints it to the console, and exchanges it for App Check tokens once it has
 * been registered against the vertsai-dev web app in the Firebase console.
 *
 * ─── Why the debug provider cannot reach production ────────────────────────────────
 *
 * A registered debug token is a bypass of attestation, so the path that enables it is
 * fenced four ways, every one of which must hold:
 *
 *   1. NODE_ENV is "development". Next inlines this at build time and `next build` always
 *      sets "production", so in a production bundle the branch below is dead code and is
 *      removed — the debug flag does not exist there to be switched on.
 *   2. NEXT_PUBLIC_VERTSAI_ENV is "development", the environment lib/environment.ts
 *      already checks against the configured project.
 *   3. The configured project is vertsai-dev, named here rather than read from config, so
 *      a laptop pointed at production (even with VERTSAI_ALLOW_PRODUCTION) is refused.
 *   4. The page is actually being served from localhost.
 *
 * Anywhere else this throws. There is no production provider yet, and a missing one is
 * refused rather than defaulted, so nothing silently runs unattested.
 *
 * The debug token itself is never written to source or env: `true` tells the SDK to
 * generate and store its own.
 */

/** The only project a debug token may ever be registered against. */
export const DEVELOPMENT_PROJECT_ID = "vertsai-dev";

const LOCAL_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]"]);

declare global {
  // Read by the App Check SDK; see initializeDebugMode in @firebase/app-check.
  var FIREBASE_APPCHECK_DEBUG_TOKEN: boolean | string | undefined;
}

let appCheckInstance: AppCheck | undefined;

export function getFirebaseAppCheck(): AppCheck {
  if (appCheckInstance) return appCheckInstance;

  if (typeof window === "undefined") {
    throw new Error("App Check runs in the browser only.");
  }

  if (process.env.NODE_ENV === "development") {
    if (
      process.env.NEXT_PUBLIC_VERTSAI_ENV === "development" &&
      process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID === DEVELOPMENT_PROJECT_ID &&
      LOCAL_HOSTNAMES.has(window.location.hostname)
    ) {
      globalThis.FIREBASE_APPCHECK_DEBUG_TOKEN = true;
      appCheckInstance = initializeAppCheck(getFirebaseApp(), {
        provider: debugOnlyProvider(),
        /* Tokens are minted on demand, one per intentional coach request: nothing in the background. */
        isTokenAutoRefreshEnabled: false,
      });
      return appCheckInstance;
    }
  }

  throw new Error(
    "App Check is only configured for local development against vertsai-dev. " +
      "No attestation provider exists for this environment yet.",
  );
}

/*
 * initializeAppCheck requires a provider even in debug mode, and calls its initialize().
 * A reCAPTCHA provider would load Google's script with a site key we deliberately do not
 * have for localhost. In debug mode the SDK exchanges the debug token and never asks the
 * provider for a token, so this one only has to refuse loudly if that ever changes.
 */
function debugOnlyProvider(): CustomProvider {
  return new CustomProvider({
    getToken: () =>
      Promise.reject(new Error("No App Check attestation provider outside debug mode.")),
  });
}
