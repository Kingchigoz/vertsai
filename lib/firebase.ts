import { getApp, getApps, initializeApp, type FirebaseApp } from "firebase/app";
import { getAuth, type Auth } from "firebase/auth";
import { getFirestore, type Firestore } from "firebase/firestore";
import { getStorage, type FirebaseStorage } from "firebase/storage";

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
