import "server-only";

import { getStorage } from "firebase-admin/storage";
import type { Bucket } from "@google-cloud/storage";

import { getAdminApp } from "@/lib/auth/admin";

/**
 * Cloud Storage, server side.
 *
 * `import "server-only"` first, for the same reason as lib/firestore/admin: if this is
 * ever pulled into a client component the build fails rather than shipping privileged
 * bucket access to a browser.
 *
 * ─── Why no browser holds Storage authority ────────────────────────────────────────
 *
 * storage.rules denies every client path, exactly as firestore.rules does. The browser
 * can PUT one validated image to a short-lived, server-minted signed URL; it never gets
 * general bucket access. Reads and deletes go through server code that derives the
 * owner's uid from the verified session cookie. A trader therefore cannot choose an
 * arbitrary owner or object path.
 *
 * Images are served through short-lived signed URLs minted per request. Nothing is ever
 * made public, and no download URL is stored as though it were a fact about the trade.
 */
let bucketInstance: Bucket | undefined;

/**
 * The bucket name.
 *
 * Prefers an explicit server-side variable and falls back to the public one that the
 * Firebase web config already carries, so this needs no new environment configuration
 * to run. The name is not a secret — it identifies the bucket; the rules and the
 * credential are what protect it.
 */
export function storageBucketName(): string {
  const name =
    process.env.FIREBASE_STORAGE_BUCKET ??
    process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET;

  if (!name) {
    throw new Error(
      "No Storage bucket configured. Set FIREBASE_STORAGE_BUCKET or NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET.",
    );
  }

  // A gs:// prefix is how the console presents it; the SDK wants the bare host.
  return name.replace(/^gs:\/\//, "").replace(/\/$/, "");
}

export function getAdminBucket(): Bucket {
  bucketInstance ??= getStorage(getAdminApp()).bucket(storageBucketName());
  return bucketInstance;
}
