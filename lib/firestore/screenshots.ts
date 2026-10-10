import "server-only";
import { randomUUID } from "node:crypto";

import sharp from "sharp";

import { getAdminDb } from "@/lib/firestore/admin";
import { getAdminBucket, readStorageObject } from "@/lib/firestore/storage";
import {
  MAX_SCREENSHOTS_PER_TRADE,
  MAX_SCREENSHOT_BYTES,
  PREVIEW_QUALITY,
  checkUpload,
  isSafeId,
  isScreenshotType,
  nextPosition,
  originalPath,
  previewPath,
  previewSize,
  safeFilename,
  attachmentPathPrefix,
  attachmentParentPrefix,
  sniffImageType,
  sortScreenshots,
  type ScreenshotRefusal,
  type ScreenshotType,
  type TradeScreenshot,
} from "@/lib/trading/screenshots";

/**
 * Screenshot storage.
 *
 * Two stores, kept deliberately in step: the bytes live in Cloud Storage under a path
 * rooted at the owner's uid, and the record of them lives in Firestore at
 * users/{uid}/trades/{tradeId}/screenshots/{id}. Both are reached only through a uid
 * taken from a verified session, so ownership is a property of the path rather than a
 * check somebody has to remember to write.
 *
 * ─── Why the bytes do not travel through our server ────────────────────────────────
 *
 * A serverless function on Vercel refuses a request body over 4.5 MB, and a Server
 * Action caps at 1 MB by default. A fifteen-megabyte screenshot cannot pass through
 * either, and raising a limit that is not ours to raise would not help.
 *
 * So the upload is two phases. The server reserves a slot: it checks the session, the
 * trade, the cap and the declared size, invents the object path itself, and returns a
 * signed URL good for one PUT to that one path for a few minutes. The browser sends the
 * bytes straight to Cloud Storage. Then the server finalises: it reads back what
 * actually landed, sniffs it, decodes it, builds the preview, and only then writes the
 * record that makes it a screenshot.
 *
 * The signed URL is not a hole in the ownership model. It authorises one PUT, to one
 * path the server chose, under a uid the server resolved, expiring in minutes — and
 * nothing uploaded through it is a screenshot until the server has looked at it. A
 * client that uploads a 15 MB executable gets it deleted and refused.
 *
 * ─── Nothing here touches money ────────────────────────────────────────────────────
 *
 * No function in this file reads, writes or recomputes a trade document. Attaching or
 * removing a screenshot cannot change an account, a capital kind, a currency, an
 * execution, a trading day or a P&L figure, and cannot move a trade's revision. The
 * only contact with the trade is a read to confirm it exists and is the caller's.
 *
 * ─── Partial failure ───────────────────────────────────────────────────────────────
 *
 * Every half-finished state has an owner:
 *
 *   Reserved but never uploaded, or uploaded but never finalised, leaves a `pending`
 *   record. It is invisible to the gallery, counts against the cap while it is warm,
 *   and is swept — record and bytes together — by the next upload once it is stale.
 *   Nothing is left to rot unreferenced.
 *
 *   Finalise fails after the bytes landed: the object is deleted before the refusal is
 *   returned. The one moment we are certain of its path is right now.
 *
 *   Deletion removes the bytes first and the record second. The reverse order would let
 *   us tell a trader their screenshot was deleted while the image was still in the
 *   bucket. If the bytes cannot be removed, nothing is deleted and the failure is
 *   reported; both steps are idempotent, so trying again simply works.
 */
export class MalformedScreenshotError extends Error {}
export class ScreenshotStorageError extends Error {}

/** How long a reserved-but-unfinished upload is left alone before it is swept. */
export const PENDING_TTL_MS = 15 * 60 * 1000;

/** How long the browser has to send the bytes. */
const UPLOAD_URL_TTL_MS = 5 * 60 * 1000;

/** Ten minutes: long enough to study a chart, short enough to be worthless if shared. */
export const SIGNED_URL_TTL_MS = 10 * 60 * 1000;

/**
 * What a set of images hangs off.
 *
 * The pipeline below — reserve, sign, finalise, sweep, delete — is the same work
 * whether the images explain a trade or define a setup, and the differences are
 * entirely a matter of where they live and how many are allowed. Naming that as a scope
 * means there is one implementation of the hard part: the order of writes, the
 * transactional re-reads, and what happens when Storage is unreachable halfway through.
 *
 * The parent kind and child collection are literals chosen in this file, never strings
 * from a request, so the path a scope produces is always one this module wrote.
 */
export interface AttachmentScope {
  uid: string;
  parent: "trades" | "setups";
  parentId: string;
  child: "screenshots" | "examples";
  /** How many finished images this parent may hold. */
  limit: number;
}

/** Trades. Exactly the paths and the cap this module has always used. */
export function tradeScope(uid: string, tradeId: string): AttachmentScope {
  return {
    uid,
    parent: "trades",
    parentId: tradeId,
    child: "screenshots",
    limit: MAX_SCREENSHOTS_PER_TRADE,
  };
}

function assertScope(scope: AttachmentScope): void {
  if (!isSafeId(scope.uid) || !isSafeId(scope.parentId)) {
    throw new MalformedScreenshotError("Unsafe identifier.");
  }
}

function attachmentsCollection(scope: AttachmentScope) {
  assertScope(scope);
  return getAdminDb()
    .collection("users")
    .doc(scope.uid)
    .collection(scope.parent)
    .doc(scope.parentId)
    .collection(scope.child);
}

function parentRef(scope: AttachmentScope) {
  assertScope(scope);
  return getAdminDb()
    .collection("users")
    .doc(scope.uid)
    .collection(scope.parent)
    .doc(scope.parentId);
}

/**
 * Where one image's files live.
 *
 * Mirrors the Firestore path exactly, so a record and its bytes are always found the
 * same way and a whole parent's images are one prefix delete.
 */
function attachmentPrefix(scope: AttachmentScope, imageId: string): string {
  assertScope(scope);
  return attachmentPathPrefix(scope.uid, scope.parent, scope.parentId, scope.child, imageId);
}

function parentPrefix(scope: AttachmentScope): string {
  assertScope(scope);
  return attachmentParentPrefix(scope.uid, scope.parent, scope.parentId, scope.child);
}

/**
 * Confirms the trade is this trader's, cheaply.
 *
 * A document beneath users/{uid}/trades/ is by construction the caller's, so existence
 * at that path is the ownership check — the same model the rest of the product uses.
 *
 * Deliberately not getTrade(): that reconciles every derived financial field and throws
 * on any disagreement. A screenshot is evidence, and being unable to attach one because
 * an unrelated P&L figure looks wrong would be the wrong failure. The trade is never
 * written here, so its contents do not need to be trusted.
 */
/** Names the thing that is missing, so the message reads as the caller's own domain. */
function parentMissing(scope: AttachmentScope): MalformedScreenshotError {
  return new MalformedScreenshotError(
    scope.parent === "trades" ? "Trade not found." : "Setup not found.",
  );
}

async function requireParent(scope: AttachmentScope): Promise<void> {
  const doc = await parentRef(scope).get();
  if (!doc.exists) throw parentMissing(scope);
}

function bad(field: string): never {
  throw new MalformedScreenshotError(`invalid or missing field: ${field}`);
}

/**
 * A stored record back as a typed screenshot.
 *
 * Nothing defaults. A width of zero would render a broken box, a missing storage path
 * would point at nothing, and a content type guessed at would decide how a browser
 * treats the bytes — so each one fails the read instead.
 */
function toScreenshot(
  scope: AttachmentScope,
  id: string,
  data: FirebaseFirestore.DocumentData,
): TradeScreenshot {
  const text = (value: unknown, field: string): string => {
    if (typeof value !== "string" || value.trim() === "") bad(field);
    return value;
  };
  const count = (value: unknown, field: string): number => {
    if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) bad(field);
    return value;
  };
  const positiveCount = (value: unknown, field: string): number => {
    const parsed = count(value, field);
    if (parsed === 0) bad(field);
    return parsed;
  };

  if (!isScreenshotType(data.contentType)) bad("contentType");

  const preview = data.previewPath;
  if (preview !== null && preview !== undefined && typeof preview !== "string") bad("previewPath");

  const prefix = attachmentPrefix(scope, id);
  const storagePath = text(data.storagePath, "storagePath");
  if (storagePath !== originalPath(prefix, data.contentType)) bad("storagePath");
  if (typeof preview === "string" && preview !== previewPath(prefix)) bad("previewPath");

  const createdAt = text(data.createdAt, "createdAt");
  if (
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(createdAt) ||
    Number.isNaN(Date.parse(createdAt)) ||
    new Date(createdAt).toISOString() !== createdAt
  ) {
    bad("createdAt");
  }

  const originalFilename = data.originalFilename;
  if (originalFilename !== null && originalFilename !== undefined) {
    if (typeof originalFilename !== "string" || safeFilename(originalFilename) !== originalFilename) {
      bad("originalFilename");
    }
  }

  return {
    id,
    tradeId: scope.parentId,
    storagePath,
    previewPath: typeof preview === "string" && preview !== "" ? preview : null,
    contentType: data.contentType,
    byteSize: positiveCount(data.byteSize, "byteSize"),
    width: positiveCount(data.width, "width"),
    height: positiveCount(data.height, "height"),
    originalFilename: typeof originalFilename === "string" ? originalFilename : null,
    position: count(data.position, "position"),
    createdAt,
    extra: isExtra(data.extra) ? data.extra : null,
  };
}

/** Adapter-owned fields, stored beside the image ones and never interpreted here. */
function isExtra(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const isReady = (data: FirebaseFirestore.DocumentData) => data.status === "ready";

/** Finished screenshots only. A reservation nobody completed is not a screenshot. */
export async function listAttachments(scope: AttachmentScope): Promise<TradeScreenshot[]> {
  const snapshot = await attachmentsCollection(scope).get();
  return sortScreenshots(
    snapshot.docs
      .filter((doc) => isReady(doc.data()))
      .map((doc) => toScreenshot(scope, doc.id, doc.data())),
  );
}

/** Ready gallery reads are bounded independently of pending upload reservations. */
export async function listReadyAttachments(scope: AttachmentScope): Promise<TradeScreenshot[]> {
  await requireParent(scope);
  const snapshot = await attachmentsCollection(scope)
    .where("status", "==", "ready")
    .limit(scope.limit + 1)
    .get();
  if (snapshot.size > scope.limit) {
    throw new MalformedScreenshotError("Screenshot limit exceeded.");
  }
  return sortScreenshots(snapshot.docs.map((doc) => toScreenshot(scope, doc.id, doc.data())));
}

/* ────────────────────────────────────────────────────────── phase one ───── */

export type ReserveResult =
  | {
      ok: true;
      screenshotId: string;
      uploadUrl: string;
      /** Exactly the headers the PUT must carry, or the signature will not match. */
      headers: Record<string, string>;
    }
  | { ok: false; refusal: ScreenshotRefusal };

export interface ReserveInput {
  declaredType: string;
  byteSize: number;
  filename: unknown;
  /**
   * Fields the calling domain owns, stored beside the image ones and carried onto the
   * finished record untouched. The engine never reads them; a setup's example keeps its
   * classification and caption here.
   */
  extra?: Record<string, unknown>;
}

/**
 * Reserves a slot and hands back a one-shot upload URL.
 *
 * Everything that can be known before the bytes exist is decided here: the session, the
 * trade's ownership, the cap, the declared size and the declared type. The path is
 * invented server-side from ids the server generated, so no string a caller supplied
 * ever reaches it.
 *
 * The size limit is bound into the signature itself through x-goog-content-length-range,
 * so Cloud Storage rejects an over-sized body before it is stored — and finalise checks
 * the real size again afterwards, because a limit worth having is worth checking where
 * it cannot be argued with.
 */
export async function reserveAttachmentUpload(
  scope: AttachmentScope,
  input: ReserveInput,
): Promise<ReserveResult> {
  await requireParent(scope);
  await sweepStalePending(scope);

  if (!isScreenshotType(input.declaredType)) {
    return { ok: false, refusal: { reason: "unsupported-type", declared: input.declaredType ?? null } };
  }
  if (!Number.isSafeInteger(input.byteSize) || input.byteSize <= 0) {
    return { ok: false, refusal: { reason: "empty" } };
  }
  if (input.byteSize > MAX_SCREENSHOT_BYTES) {
    return {
      ok: false,
      refusal: { reason: "too-large", byteSize: input.byteSize, limit: MAX_SCREENSHOT_BYTES },
    };
  }

  const contentType: ScreenshotType = input.declaredType;
  const screenshotId = randomUUID();
  const prefix = attachmentPrefix(scope, screenshotId);
  const object = originalPath(prefix, contentType);

  /*
   * The cap is claimed inside a transaction, counting reservations as well as finished
   * screenshots. Two uploads started together cannot both see nineteen and both proceed.
   */
  try {
    await getAdminDb().runTransaction(async (transaction) => {
      /*
       * Read the parent inside the same transaction that claims the slot. If deletion
       * wins this race, Firestore retries this read and no orphan subcollection is
       * created beneath the missing Trade.
       */
      const parent = await transaction.get(parentRef(scope));
      if (!parent.exists) throw parentMissing(scope);

      const live = await transaction.get(attachmentsCollection(scope));
      if (live.size >= scope.limit) throw new LimitReached();

      transaction.create(attachmentsCollection(scope).doc(screenshotId), {
        status: "pending",
        storagePath: object,
        contentType,
        declaredBytes: input.byteSize,
        originalFilename: safeFilename(input.filename),
        extra: input.extra ?? null,
        reservedAt: new Date().toISOString(),
      });
    });
  } catch (error) {
    if (error instanceof LimitReached) {
      return { ok: false, refusal: { reason: "trade-full", limit: scope.limit } };
    }
    throw error;
  }

  // The browser already knows the immutable File size, so bind that exact body length
  // into the signature rather than granting the whole fifteen-megabyte range.
  const lengthRange = `${input.byteSize},${input.byteSize}`;

  let uploadUrl: string;
  try {
    [uploadUrl] = await getAdminBucket()
      .file(object)
      .getSignedUrl({
        version: "v4",
        action: "write",
        expires: Date.now() + UPLOAD_URL_TTL_MS,
        contentType,
        extensionHeaders: { "x-goog-content-length-range": lengthRange },
        // A signed URL is otherwise reusable until it expires. This precondition makes
        // the reserved path create-only, so validated bytes cannot be replaced later.
        queryParams: { ifGenerationMatch: "0" },
      });
  } catch (error) {
    // No URL escaped, so no object can arrive. Release the claimed slot immediately.
    await attachmentsCollection(scope).doc(screenshotId).delete().catch(() => {});
    throw error;
  }

  return {
    ok: true,
    screenshotId,
    uploadUrl,
    headers: { "Content-Type": contentType, "x-goog-content-length-range": lengthRange },
  };
}

class LimitReached extends Error {}

/* ────────────────────────────────────────────────────────── phase two ───── */

export type FinalizeResult =
  | { ok: true; screenshot: TradeScreenshot }
  | { ok: false; refusal: ScreenshotRefusal };

/**
 * Reads back what actually landed, and decides whether it is a screenshot.
 *
 * This is the authoritative validation, and it runs on bytes the server fetched from
 * the bucket itself — not on anything the client said about them. The declared type is
 * compared against the file's own signature, the size against the object's real size,
 * and the dimensions come out of the decoder.
 *
 * Anything that fails is deleted before the refusal is returned. A rejected upload
 * leaves nothing behind.
 */
export async function finalizeAttachmentUpload(
  scope: AttachmentScope,
  screenshotId: string,
): Promise<FinalizeResult> {
  if (!isSafeId(screenshotId)) throw new MalformedScreenshotError("Unsafe identifier.");
  await requireParent(scope);

  const ref = attachmentsCollection(scope).doc(screenshotId);
  const doc = await ref.get();
  if (!doc.exists) throw new MalformedScreenshotError("Screenshot not found.");

  const pending = doc.data() ?? {};
  if (pending.status === "ready") {
    // Finalising twice is not an error; the second caller gets the same answer.
    return { ok: true, screenshot: toScreenshot(scope, doc.id, pending) };
  }
  if (!isScreenshotType(pending.contentType) || typeof pending.storagePath !== "string") {
    bad("pending record");
  }

  const prefix = attachmentPrefix(scope, screenshotId);
  if (pending.storagePath !== originalPath(prefix, pending.contentType)) {
    bad("pending storagePath");
  }
  const file = getAdminBucket().file(pending.storagePath);

  const discard = async (refusal: ScreenshotRefusal): Promise<FinalizeResult> => {
    try {
      await removeObjects([`${prefix}/`]);
      await ref.delete();
    } catch (error) {
      // Keep the pending record as a durable cleanup marker when Storage is unavailable.
      throw new ScreenshotStorageError(
        `The rejected upload could not be cleaned up. Try again: ${
          error instanceof Error ? error.message : "unknown error"
        }`,
      );
    }
    return { ok: false, refusal };
  };

  const [exists] = await file.exists();
  if (!exists) return discard({ reason: "empty" });

  const [metadata] = await file.getMetadata();
  const byteSize = Number(metadata.size ?? 0);

  // Refuse from object metadata before allocating a buffer. The signed request already
  // enforces this limit; this is the server-side backstop for malformed legacy objects.
  if (!Number.isSafeInteger(byteSize) || byteSize <= 0) {
    return discard({ reason: "empty" });
  }
  if (byteSize > MAX_SCREENSHOT_BYTES) {
    return discard({ reason: "too-large", byteSize, limit: MAX_SCREENSHOT_BYTES });
  }
  if (!Number.isSafeInteger(pending.declaredBytes) || pending.declaredBytes !== byteSize) {
    return discard({ reason: "content-mismatch", declared: pending.contentType, actual: null });
  }

  let buffer: Buffer;
  try {
    buffer = await readStorageObject(file, {
      generation: String(metadata.generation ?? ""),
      expectedBytes: byteSize,
      expectedMd5: typeof metadata.md5Hash === "string" ? metadata.md5Hash : undefined,
    });
  } catch (error) {
    throw new ScreenshotStorageError(
      `Could not verify the uploaded image: ${
        error instanceof Error ? error.message : "unknown error"
      }`,
    );
  }

  const refusal = checkUpload({
    byteSize,
    declaredType: pending.contentType,
    head: buffer.subarray(0, 16),
    // The cap was claimed at reservation; this record is one of the rows counted there.
    existingCount: 0,
  });
  if (refusal) return discard(refusal);

  const contentType = sniffImageType(buffer.subarray(0, 16)) as ScreenshotType;

  let width: number;
  let height: number;
  let preview: Buffer | null = null;

  try {
    const meta = await sharp(buffer, { failOn: "error" }).metadata();
    if (!meta.width || !meta.height) {
      return discard({ reason: "content-mismatch", declared: contentType, actual: null });
    }
    // EXIF orientation past 4 stores the image rotated; the displayed shape is swapped.
    const rotated = typeof meta.orientation === "number" && meta.orientation >= 5;
    width = rotated ? meta.height : meta.width;
    height = rotated ? meta.width : meta.height;
  } catch {
    // A signature can be forged; a decoder cannot be talked round.
    return discard({ reason: "content-mismatch", declared: contentType, actual: null });
  }

  /*
   * The preview is a convenience and the original is the evidence, so a decoder that
   * can measure the image but not re-encode it still yields a usable screenshot: the
   * record simply carries no preview and the gallery falls back to the original.
   */
  const target = previewSize(width, height);
  try {
    preview = await sharp(buffer, { failOn: "error" })
      .rotate()
      .resize(target.width, target.height, { fit: "inside", withoutEnlargement: true })
      .webp({ quality: PREVIEW_QUALITY })
      .toBuffer();
  } catch (error) {
    console.error(
      `[screenshots] preview generation failed for ${screenshotId}: ${
        error instanceof Error ? error.message : "unknown error"
      }`,
    );
    preview = null;
  }

  const previewObject = previewPath(prefix);
  if (preview) {
    try {
      await getAdminBucket().file(previewObject).save(preview, {
        contentType: "image/webp",
        resumable: false,
        metadata: { cacheControl: "private, max-age=31536000, immutable" },
      });
    } catch (error) {
      console.error(
        `[screenshots] preview upload failed for ${screenshotId}: ${
          error instanceof Error ? error.message : "unknown error"
        }`,
      );
      preview = null;
    }
  }

  const record = {
    status: "ready" as const,
    storagePath: pending.storagePath,
    previewPath: preview ? previewObject : null,
    contentType,
    byteSize,
    width,
    height,
    originalFilename: typeof pending.originalFilename === "string" ? pending.originalFilename : null,
    // Carried from the reservation, so the domain's own fields survive finalisation.
    extra: isExtra(pending.extra) ? pending.extra : null,
    position: 0,
    createdAt: new Date().toISOString(),
  };

  try {
    const screenshot = await getAdminDb().runTransaction(async (transaction) => {
      /*
       * Finalisation can spend time decoding a large image. Re-read both the parent and
       * reservation at the commit boundary so deletion/abandon cannot leave a ready
       * screenshot beneath a Trade that disappeared while Sharp was working.
       */
      const parent = await transaction.get(parentRef(scope));
      const latest = await transaction.get(ref);
      if (!parent.exists) throw parentMissing(scope);
      if (!latest.exists) throw new MalformedScreenshotError("Screenshot not found.");

      const latestData = latest.data() ?? {};
      if (latestData.status === "ready") {
        return toScreenshot(scope, latest.id, latestData);
      }
      if (
        latestData.status !== "pending" ||
        latestData.storagePath !== pending.storagePath ||
        latestData.contentType !== pending.contentType ||
        latestData.declaredBytes !== pending.declaredBytes
      ) {
        bad("pending record");
      }

      const live = await transaction.get(attachmentsCollection(scope));
      const existing = live.docs
        .filter((candidate) => candidate.id !== screenshotId && isReady(candidate.data()))
        .map((candidate) => toScreenshot(scope, candidate.id, candidate.data()));
      const finalRecord = { ...record, position: nextPosition(existing) };
      transaction.set(ref, finalRecord);
      return toScreenshot(scope, screenshotId, finalRecord);
    });

    return { ok: true, screenshot };
  } catch (error) {
    if (error instanceof MalformedScreenshotError) {
      // A missing Trade/reservation or malformed record can never become valid on retry.
      // Remove only this server-derived prefix; if Storage is unavailable, retain the
      // record as the cleanup marker and report the original refusal.
      try {
        await removeObjects([`${prefix}/`]);
        await ref.delete();
      } catch (cleanupError) {
        console.error(
          `[screenshots] cleanup failed after finalisation refusal for ${screenshotId}: ${
            cleanupError instanceof Error ? cleanupError.message : "unknown error"
          }`,
        );
      }
      throw error;
    }

    /*
     * A Firestore transport failure is ambiguous: another finaliser may already have
     * committed this same reservation. Deleting the shared object here could erase its
     * valid screenshot. Keep the pending record and bytes so the idempotent finalise can
     * be retried, or the stale sweep can reclaim them later.
     */
    throw new ScreenshotStorageError(
      `Could not record the screenshot: ${error instanceof Error ? error.message : "unknown error"}`,
    );
  }
}

/**
 * Gives up on a reservation, at the client's request.
 *
 * The browser calls this when its own upload fails, so the slot is freed immediately
 * rather than waiting for the sweep. Idempotent, and safe to call for something that
 * was never uploaded.
 */
export async function abandonAttachmentUpload(
  scope: AttachmentScope,
  screenshotId: string,
): Promise<void> {
  if (!isSafeId(screenshotId)) throw new MalformedScreenshotError("Unsafe identifier.");
  await requireParent(scope);

  const ref = attachmentsCollection(scope).doc(screenshotId);
  const doc = await ref.get();
  // Never cancels a finished screenshot, whatever id is supplied.
  if (!doc.exists || doc.data()?.status === "ready") return;

  await removeObjects([`${attachmentPrefix(scope, screenshotId)}/`]);
  await ref.delete();
}

/**
 * Clears reservations nobody completed.
 *
 * Runs opportunistically before a new upload rather than on a schedule: the moment
 * somebody wants a slot is exactly the moment a stale one is worth reclaiming, and it
 * avoids a background job whose failure nobody would notice.
 */
async function sweepStalePending(scope: AttachmentScope): Promise<void> {
  const snapshot = await attachmentsCollection(scope).get();
  const cutoff = Date.now() - PENDING_TTL_MS;

  const stale = snapshot.docs.filter((doc) => {
    const data = doc.data();
    if (data.status === "ready") return false;
    const reserved = typeof data.reservedAt === "string" ? Date.parse(data.reservedAt) : 0;
    return !Number.isFinite(reserved) || reserved < cutoff;
  });

  await Promise.all(
    stale.map(async (doc) => {
      try {
        await removeObjects([`${attachmentPrefix(scope, doc.id)}/`]);
        await doc.ref.delete();
      } catch (error) {
        // Keep the record so the next upload can retry the exact cleanup.
        console.error(
          `[screenshots] stale upload cleanup failed for ${doc.id}: ${
            error instanceof Error ? error.message : "unknown error"
          }`,
        );
      }
    }),
  );
}

/* ────────────────────────────────────────────────────────────── deletion ───── */

/**
 * Permanently removes one screenshot.
 *
 * Bytes first, record second — so a trader is never told a screenshot is gone while the
 * image is still in the bucket. There is no trash and no recovery: this is the same
 * permanence the rest of the product's deletions have.
 */
export async function deleteAttachment(
  scope: AttachmentScope,
  screenshotId: string,
): Promise<void> {
  if (!isSafeId(screenshotId)) throw new MalformedScreenshotError("Unsafe identifier.");
  await requireParent(scope);

  const ref = attachmentsCollection(scope).doc(screenshotId);
  const doc = await ref.get();
  if (!doc.exists) return;

  const prefix = attachmentPrefix(scope, screenshotId);

  try {
    // Takes the original, the preview, and anything derived later under the same prefix.
    await getAdminBucket().deleteFiles({ prefix: `${prefix}/` });
  } catch (error) {
    throw new ScreenshotStorageError(
      `The image files could not be removed, so nothing was deleted. Try again: ${
        error instanceof Error ? error.message : "unknown error"
      }`,
    );
  }

  await ref.delete();
}

/**
 * Removes every screenshot belonging to a trade.
 *
 * Called when the trade itself is permanently deleted, which has no recovery window —
 * so this is permanent too, and leaves nothing behind.
 *
 * The records go regardless; a bucket that is briefly unreachable must not block a
 * trader from deleting their own trade. When the bytes survive, the prefix is returned
 * so the caller can say so plainly rather than pretend the cleanup finished.
 */
export async function purgeAttachments(
  scope: AttachmentScope,
): Promise<{ removed: number; orphanedPrefix: string | null }> {
  const collection = attachmentsCollection(scope);
  const snapshot = await collection.get();
  const prefix = parentPrefix(scope);

  let orphanedPrefix: string | null = null;
  try {
    await getAdminBucket().deleteFiles({ prefix: `${prefix}/` });
  } catch (error) {
    orphanedPrefix = prefix;
    console.error(
      `[screenshots] storage cleanup failed for ${prefix}: ${
        error instanceof Error ? error.message : "unknown error"
      }`,
    );
  }

  if (!snapshot.empty) {
    const batch = getAdminDb().batch();
    for (const doc of snapshot.docs) batch.delete(doc.ref);
    await batch.commit();
  }

  return { removed: snapshot.size, orphanedPrefix };
}

/** Deletes each owned prefix or throws, allowing the caller to retain its cleanup record. */
async function removeObjects(prefixes: readonly string[]): Promise<void> {
  const bucket = getAdminBucket();
  await Promise.all(prefixes.map((prefix) => bucket.deleteFiles({ prefix })));
}

/* ─────────────────────────────────────────────────────────── signed URLs ───── */

/**
 * A temporary, read-only URL for one object.
 *
 * The object stays private. Nothing here makes anything public, and no URL produced by
 * this function is stored — a link that outlived its page would be a permanent public
 * download URL wearing a disguise.
 *
 * The path is never accepted from a caller: it is read from the screenshot record,
 * which was itself found beneath this uid.
 */
export async function signAttachment(
  scope: AttachmentScope,
  screenshotId: string,
  which: "original" | "preview",
): Promise<string | null> {
  if (!isSafeId(screenshotId)) throw new MalformedScreenshotError("Unsafe identifier.");
  await requireParent(scope);

  const doc = await attachmentsCollection(scope).doc(screenshotId).get();
  if (!doc.exists || !isReady(doc.data() ?? {})) return null;

  const screenshot = toScreenshot(scope, doc.id, doc.data() ?? {});
  const path = which === "preview" ? screenshot.previewPath : screenshot.storagePath;
  if (!path) return null;

  return signPath(path);
}

async function signPath(path: string): Promise<string> {
  const [url] = await getAdminBucket()
    .file(path)
    .getSignedUrl({ action: "read", expires: Date.now() + SIGNED_URL_TTL_MS, version: "v4" });
  return url;
}

/**
 * Signs a whole gallery in one pass.
 *
 * Previews only. Twenty originals at twelve megabytes apiece is not a page load, and a
 * trader looking at a grid of thumbnails has not asked for any of them yet — the
 * original is signed when they open one.
 */
export async function signPreviews(
  // Structural, not TradeScreenshot: every kind of attachment signs its previews the
  // same way, and only these three fields are involved.
  screenshots: readonly { id: string; previewPath: string | null; storagePath: string }[],
  options: { previewOnly?: boolean } = {},
): Promise<Map<string, string>> {
  const signed = new Map<string, string>();

  await Promise.all(
    screenshots.map(async (screenshot) => {
      if (options.previewOnly && !screenshot.previewPath) return;
      try {
        signed.set(screenshot.id, await signPath(screenshot.previewPath ?? screenshot.storagePath));
      } catch (error) {
        console.error(
          `[screenshots] could not sign ${screenshot.id}: ${
            error instanceof Error ? error.message : "unknown error"
          }`,
        );
      }
    }),
  );

  return signed;
}

/* ────────────────────────────────────────────────────── the Trade façade ───── */

/**
 * What Trades has always called.
 *
 * Every signature here is the one this module has exported since the screenshots phase,
 * and every one is now a single line over the shared pipeline. Keeping them is not
 * ceremony: it is what lets the existing suite prove, unchanged, that generalising the
 * engine did not alter a single thing about how a trade's screenshots behave.
 */
export const listScreenshots = (uid: string, tradeId: string) =>
  listAttachments(tradeScope(uid, tradeId));

export interface ScreenshotPreviewView {
  id: string;
  width: number;
  height: number;
  byteSize: number;
  contentType: string;
  originalFilename: string | null;
  position: number;
  previewUrl: string | null;
  previewExpiresAt: string | null;
}

/** Chart payload: owned bounded metadata and preview URLs, never private object paths. */
export async function getScreenshotPreviews(uid: string, tradeId: string): Promise<ScreenshotPreviewView[]> {
  const shots = await listReadyAttachments(tradeScope(uid, tradeId));
  const earliestExpiry = new Date(Date.now() + SIGNED_URL_TTL_MS).toISOString();
  const urls = await signPreviews(shots, { previewOnly: true });
  return shots.map((shot) => ({
    id: shot.id, width: shot.width, height: shot.height, byteSize: shot.byteSize,
    contentType: shot.contentType, originalFilename: shot.originalFilename, position: shot.position,
    previewUrl: urls.get(shot.id) ?? null,
    previewExpiresAt: urls.has(shot.id) ? earliestExpiry : null,
  }));
}

export const reserveScreenshotUpload = (uid: string, tradeId: string, input: ReserveInput) =>
  reserveAttachmentUpload(tradeScope(uid, tradeId), input);

export const finalizeScreenshotUpload = (uid: string, tradeId: string, screenshotId: string) =>
  finalizeAttachmentUpload(tradeScope(uid, tradeId), screenshotId);

export const abandonScreenshotUpload = (uid: string, tradeId: string, screenshotId: string) =>
  abandonAttachmentUpload(tradeScope(uid, tradeId), screenshotId);

export const deleteScreenshot = (uid: string, tradeId: string, screenshotId: string) =>
  deleteAttachment(tradeScope(uid, tradeId), screenshotId);

export const purgeTradeScreenshots = (uid: string, tradeId: string) =>
  purgeAttachments(tradeScope(uid, tradeId));

export const signScreenshot = (
  uid: string,
  tradeId: string,
  screenshotId: string,
  which: "original" | "preview",
) => signAttachment(tradeScope(uid, tradeId), screenshotId, which);

/**
 * Replaces the calling domain's own fields on a finished image.
 *
 * The engine does not know what they mean and does not touch anything else: the bytes,
 * the dimensions, the paths and the position are all left exactly as they were. This is
 * how an example's classification or caption is edited without the image being involved.
 */
export async function updateAttachmentExtra(
  scope: AttachmentScope,
  imageId: string,
  extra: Record<string, unknown>,
): Promise<void> {
  if (!isSafeId(imageId)) throw new MalformedScreenshotError("Unsafe identifier.");
  await requireParent(scope);

  const ref = attachmentsCollection(scope).doc(imageId);
  const doc = await ref.get();
  if (!doc.exists || !isReady(doc.data() ?? {})) {
    throw new MalformedScreenshotError("Image not found.");
  }

  await ref.update({ extra });
}
