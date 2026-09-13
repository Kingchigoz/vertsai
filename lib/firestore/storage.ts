import "server-only";

import { createHash } from "node:crypto";

import { getStorage } from "firebase-admin/storage";
import type { Bucket, File } from "@google-cloud/storage";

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

/** One minute is ample for the server to make a bounded internal read. */
const INTERNAL_READ_URL_TTL_MS = 60 * 1000;
const INTERNAL_READ_ATTEMPTS = 3;

export class StorageObjectReadError extends Error {}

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

/**
 * Reads one immutable object without reusing the Storage SDK's retry stream.
 *
 * `File.download()` keeps one PassThrough alive while its retry layer attaches a new
 * pipeline on each attempt. A transient failure can therefore leave enough `error` and
 * `close` handlers on that stream for Node to emit MaxListenersExceededWarning. Each
 * attempt here owns one fetch response and either consumes or cancels it before another
 * starts. The URL is pinned to the generation returned by object metadata, so a later
 * overwrite can never change the bytes being validated.
 */
export async function readStorageObject(
  file: File,
  options: { generation: string; expectedBytes: number; expectedMd5?: string },
): Promise<Buffer> {
  if (!/^\d+$/.test(options.generation)) {
    throw new StorageObjectReadError("Cloud Storage returned an invalid object generation.");
  }
  if (!Number.isSafeInteger(options.expectedBytes) || options.expectedBytes <= 0) {
    throw new StorageObjectReadError("The expected object size is invalid.");
  }

  const immutable = file.bucket.file(file.name, { generation: options.generation });
  const [url] = await immutable.getSignedUrl({
    action: "read",
    expires: Date.now() + INTERNAL_READ_URL_TTL_MS,
    version: "v4",
  });

  let lastError: unknown;
  for (let attempt = 0; attempt < INTERNAL_READ_ATTEMPTS; attempt += 1) {
    let response: Response;
    try {
      response = await fetch(url, { cache: "no-store" });
    } catch (error) {
      lastError = error;
      continue;
    }

    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      const error = new StorageObjectReadError(
        `Cloud Storage returned ${response.status} while reading the uploaded image.`,
      );
      if (response.status !== 408 && response.status !== 429 && response.status < 500) {
        throw error;
      }
      lastError = error;
      continue;
    }

    const declaredLength = response.headers.get("content-length");
    if (declaredLength !== null && Number(declaredLength) !== options.expectedBytes) {
      await response.body?.cancel().catch(() => {});
      throw new StorageObjectReadError("Cloud Storage returned an unexpected object size.");
    }

    try {
      const bytes = Buffer.from(await response.arrayBuffer());
      if (bytes.byteLength !== options.expectedBytes) {
        lastError = new StorageObjectReadError("The object read ended before every byte arrived.");
        continue;
      }
      if (
        options.expectedMd5 &&
        createHash("md5").update(bytes).digest("base64") !== options.expectedMd5
      ) {
        lastError = new StorageObjectReadError("The uploaded image failed its integrity check.");
        continue;
      }
      return bytes;
    } catch (error) {
      // A body read can fail before it is fully consumed. Close that response before
      // starting another attempt so an interrupted socket cannot retain listeners.
      await response.body?.cancel().catch(() => {});
      lastError = error;
    }
  }

  throw new StorageObjectReadError(
    `Cloud Storage could not return the uploaded image after ${INTERNAL_READ_ATTEMPTS} attempts: ${
      lastError instanceof Error ? lastError.message : "unknown error"
    }`,
  );
}
