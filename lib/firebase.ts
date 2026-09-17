import { getApp, getApps, initializeApp, type FirebaseApp } from "firebase/app";
import { getAuth, type Auth } from "firebase/auth";
import { getFirestore, type Firestore } from "firebase/firestore";
import { getStorage, type FirebaseStorage } from "firebase/storage";

import { assertEnvironment } from "@/lib/environment";

/**
 * Firebase for Vertsai.
 *
 * These values are read from NEXT_PUBLIC_* environment variables. They are not
 * secrets — Firebase web config ships to every browser by design, and it only
 * identifies the project. What actually protects trading data is Firestore and
 * Storage security rules plus Authentication, which come next.
 *
 * They live in env rather than in this file so development and production can point
 * at different Firebase projects without a code change, which the roadmap calls for.
 */
const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
};

function assertConfigured() {
  const missing = Object.entries(firebaseConfig)
    .filter(([, value]) => !value)
    .map(([key]) => key);

  if (missing.length > 0) {
    throw new Error(
      `Firebase is not configured. Missing: ${missing.join(", ")}. ` +
        "Copy .env.example to .env.local and fill it in, and set the same " +
        "variables in your hosting provider.",
    );
  }

  /*
   * The browser's half of the same check the server performs.
   *
   * It can only see the public config, so it cannot catch a mismatch between the two
   * halves — that is the server's job, in lib/auth/admin. What it can catch is a build
   * pointing at the production project from a machine that is not production, which is the
   * mistake a developer is most likely to make and the one caught earliest here. It also
   * covers the sign-in pages, which reach Firebase Auth before any server code has run.
   *
   * ─── Why this no longer skips ────────────────────────────────────────────────────
   *
   * It used to run only when NEXT_PUBLIC_VERTSAI_ENV was set, so that a deployment without
   * that variable kept working. That variable has never been set in production, which
   * meant the browser's half of the guardrail had never once run there — a check that
   * exists and does nothing, which is worse than not having it, because it reads as
   * covered.
   *
   * NODE_ENV closes it without asking for a new variable. It is not a guess standing in
   * for a missing answer: `next dev` builds with "development" and `next build` with
   * "production", so it is a second source for the same fact, decided at build time and
   * not forgettable. An explicit NEXT_PUBLIC_VERTSAI_ENV still wins, which is how a
   * preview or any other environment says what it is.
   *
   * The server deliberately has no such fallback. VERTSAI_ENV is required there and an
   * absent one is refused, because that is the side holding the credential.
   */
  assertEnvironment({
    declared: process.env.NEXT_PUBLIC_VERTSAI_ENV ?? inferredFromBuild(),
    clientProjectId: firebaseConfig.projectId,
    allowProduction: process.env.NEXT_PUBLIC_VERTSAI_ALLOW_PRODUCTION,
  });
}

/** What the build itself says this is, when nothing has been declared. */
function inferredFromBuild(): "development" | "production" {
  return process.env.NODE_ENV === "production" ? "production" : "development";
}

/**
 * Initialised once. Next.js re-evaluates modules on hot reload and again on the
 * server, so a bare initializeApp() would throw a duplicate-app error; getApps()
 * makes this idempotent.
 */
export function getFirebaseApp(): FirebaseApp {
  if (getApps().length > 0) return getApp();
  assertConfigured();
  return initializeApp(firebaseConfig);
}

/*
 * Services are exposed as memoised getters rather than module-level constants.
 * A constant would run getAuth() during server rendering and during the build,
 * where there is no browser to authenticate against — and it would pull all three
 * SDKs into every bundle that imports this file, whether or not they are used.
 */
let authInstance: Auth | undefined;
let firestoreInstance: Firestore | undefined;
let storageInstance: FirebaseStorage | undefined;

export function getFirebaseAuth(): Auth {
  authInstance ??= getAuth(getFirebaseApp());
  return authInstance;
}

export function getDb(): Firestore {
  firestoreInstance ??= getFirestore(getFirebaseApp());
  return firestoreInstance;
}

export function getFirebaseStorage(): FirebaseStorage {
  storageInstance ??= getStorage(getFirebaseApp());
  return storageInstance;
}
