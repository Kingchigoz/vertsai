import "server-only";

import { cert, getApp, getApps, initializeApp, type App } from "firebase-admin/app";
import { getAuth, type Auth } from "firebase-admin/auth";

import { assertEnvironment } from "@/lib/environment";

/**
 * Firebase Admin.
 *
 * `import "server-only"` is the first line on purpose: if this module is ever pulled
 * into a client component the build fails, rather than a private key shipping to a
 * browser. Nothing here may be imported from a "use client" file.
 *
 * Credentials come from three server-only variables — no NEXT_PUBLIC_ prefix, so Next
 * never inlines them into a bundle.
 */
function adminCredentials() {
  const projectId = process.env.FIREBASE_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  // Vercel and dotenv both hand us real newlines, so this replace is a no-op today.
  // It stays as a safety net for a key pasted in escaped form later.
  const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, "\n");

  const missing = [
    ["FIREBASE_PROJECT_ID", projectId],
    ["FIREBASE_CLIENT_EMAIL", clientEmail],
    ["FIREBASE_PRIVATE_KEY", privateKey],
  ]
    .filter(([, value]) => !value)
    .map(([name]) => name);

  if (missing.length > 0) {
    // Names only. The values must never reach a log.
    throw new Error(
      `Firebase Admin is not configured. Missing: ${missing.join(", ")}. ` +
        "Set these as server-only variables locally and in your hosting provider.",
    );
  }

  /*
   * Which Vertsai this is, checked before a connection is opened rather than after.
   *
   * The server is the only place that can see both halves of the configuration, so it is
   * the only place that can catch a browser pointed at one project while Admin is pointed
   * at another. Checked here, at the single point where a credential is read, so no caller
   * can reach Firestore or Auth by a path that skipped it.
   */
  assertEnvironment({
    declared: process.env.VERTSAI_ENV,
    adminProjectId: projectId,
    clientProjectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
    allowProduction: process.env.VERTSAI_ALLOW_PRODUCTION,
  });

  return { projectId, clientEmail, privateKey } as {
    projectId: string;
    clientEmail: string;
    privateKey: string;
  };
}

/**
 * Initialised once, the same guard used by the client SDK in lib/firebase.ts.
 *
 * Exported so Firestore can attach to the *same* initialised App rather than standing
 * up a second one. Credential handling stays here and nowhere else — callers receive
 * an already-authenticated App and never see, pass, or re-read a credential.
 */
export function getAdminApp(): App {
  if (getApps().length > 0) return getApp();
  return initializeApp({ credential: cert(adminCredentials()) });
}

let adminAuthInstance: Auth | undefined;

export function getAdminAuth(): Auth {
  adminAuthInstance ??= getAuth(getAdminApp());
  return adminAuthInstance;
}
