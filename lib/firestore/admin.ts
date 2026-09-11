import "server-only";

import { getFirestore, type Firestore } from "firebase-admin/firestore";

import { getAdminApp } from "@/lib/auth/admin";

/**
 * Firestore, server side.
 *
 * `import "server-only"` is the first line for the same reason it is in lib/auth/admin:
 * if this is ever pulled into a client component the build fails rather than shipping
 * privileged database access to a browser.
 *
 * This module holds no credentials and reads no environment variable. It attaches to
 * the App that lib/auth/admin.ts already initialised, so there is exactly one Firebase
 * Admin initialisation in the process and exactly one place where a credential is read.
 *
 * The Admin SDK bypasses security rules by design, which is why firestore.rules denies
 * every client path outright. Ownership is therefore enforced here, in server code, by
 * deriving the uid from the verified session cookie and never from request input.
 */
let dbInstance: Firestore | undefined;

export function getAdminDb(): Firestore {
  dbInstance ??= getFirestore(getAdminApp());
  return dbInstance;
}
