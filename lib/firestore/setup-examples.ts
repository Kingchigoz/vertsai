import "server-only";

import {
  abandonAttachmentUpload,
  deleteAttachment,
  finalizeAttachmentUpload,
  listReadyAttachments,
  purgeAttachments,
  reserveAttachmentUpload,
  signAttachment,
  updateAttachmentExtra,
  type AttachmentScope,
  type ReserveInput,
  type ReserveResult,
} from "@/lib/firestore/screenshots";
import { getAdminBucket } from "@/lib/firestore/storage";
import {
  MAX_EXAMPLES_PER_SETUP,
  checkCaption,
  isExampleClassification,
  pickCoverExample,
  previewLinkWindow,
  type ExampleClassification,
} from "@/lib/trading/playbook";
import type { TradeScreenshot } from "@/lib/trading/screenshots";

/**
 * The charts that define a setup.
 *
 * Deliberately not a second upload system. Everything difficult about putting an image
 * in this product — validating what actually landed rather than what was claimed,
 * binding the size into the signature, generating the preview, and unwinding cleanly
 * when any one of those fails halfway — is the shared pipeline, and this file is the
 * hundred lines that say what an example *is* on top of it.
 *
 * The pipeline stores the paths beneath users/{uid}/setups/{setupId}/examples/, so the
 * ownership model is the same property of the path it is everywhere else: a uid from a
 * verified session, a setup id resolved beneath it, and no string from a request in
 * between.
 *
 * What this file owns is the classification and the caption. The engine carries them as
 * opaque fields and never interprets them, which is what stops one image system growing
 * a second set of opinions about everything it might be attached to.
 */
export interface SetupExample {
  id: string;
  setupId: string;
  storagePath: string;
  previewPath: string | null;
  contentType: string;
  byteSize: number;
  width: number;
  height: number;
  originalFilename: string | null;
  position: number;
  createdAt: string;
  classification: ExampleClassification;
  caption: string | null;
}

export function setupScope(uid: string, setupId: string): AttachmentScope {
  return {
    uid,
    parent: "setups",
    parentId: setupId,
    child: "examples",
    limit: MAX_EXAMPLES_PER_SETUP,
  };
}

/**
 * An image record as an example.
 *
 * A record whose classification is missing or unrecognised falls back to the neutral
 * one rather than failing the read. The classification is a label a trader applies to
 * their own chart, not a financial fact — losing the whole gallery because one value is
 * unreadable would be the wrong trade, and the caption below it stays as written.
 */
function toExample(image: TradeScreenshot): SetupExample {
  const extra = image.extra ?? {};
  const classification = isExampleClassification(extra.classification)
    ? extra.classification
    : "textbook";
  const caption = typeof extra.caption === "string" && extra.caption !== "" ? extra.caption : null;

  return {
    id: image.id,
    setupId: image.tradeId,
    storagePath: image.storagePath,
    previewPath: image.previewPath,
    contentType: image.contentType,
    byteSize: image.byteSize,
    width: image.width,
    height: image.height,
    originalFilename: image.originalFilename,
    position: image.position,
    createdAt: image.createdAt,
    classification,
    caption,
  };
}

export async function listSetupExamples(uid: string, setupId: string): Promise<SetupExample[]> {
  const images = await listReadyAttachments(setupScope(uid, setupId));
  return images.map(toExample);
}

export interface ReserveExampleInput extends Omit<ReserveInput, "extra"> {
  classification: unknown;
  caption: unknown;
}

/**
 * Reserves an upload slot, with the example's own fields attached.
 *
 * The classification is decided before the bytes are sent, because a trader choosing
 * "valid setup — didn't work" is making the point of the upload, not annotating it
 * afterwards. Anything unrecognised becomes the neutral value rather than refusing an
 * upload over a label.
 */
export async function reserveSetupExampleUpload(
  uid: string,
  setupId: string,
  input: ReserveExampleInput,
): Promise<ReserveResult> {
  const caption = checkCaption(input.caption);
  if (!caption.ok) return { ok: false, refusal: { reason: "unsupported-type", declared: null } };

  return reserveAttachmentUpload(setupScope(uid, setupId), {
    declaredType: input.declaredType,
    byteSize: input.byteSize,
    filename: input.filename,
    extra: {
      classification: isExampleClassification(input.classification)
        ? input.classification
        : "textbook",
      caption: caption.caption,
    },
  });
}

export async function finalizeSetupExampleUpload(uid: string, setupId: string, exampleId: string) {
  const result = await finalizeAttachmentUpload(setupScope(uid, setupId), exampleId);
  return result.ok ? { ok: true as const, example: toExample(result.screenshot) } : result;
}

export async function abandonSetupExampleUpload(uid: string, setupId: string, exampleId: string) {
  return abandonAttachmentUpload(setupScope(uid, setupId), exampleId);
}

/**
 * Re-labels an example, or rewrites its caption.
 *
 * Only these two fields move. The image is not re-uploaded, re-encoded or re-measured —
 * a trader deciding that a chart they filed as textbook was really a valid setup that
 * lost has changed their mind about it, not changed the chart.
 */
export async function updateSetupExample(
  uid: string,
  setupId: string,
  exampleId: string,
  input: { classification: unknown; caption: unknown },
): Promise<{ ok: true } | { ok: false; message: string }> {
  if (!isExampleClassification(input.classification)) {
    return { ok: false, message: "Choose how this chart illustrates the setup." };
  }

  const caption = checkCaption(input.caption);
  if (!caption.ok) return { ok: false, message: caption.message };

  await updateAttachmentExtra(setupScope(uid, setupId), exampleId, {
    classification: input.classification,
    caption: caption.caption,
  });

  return { ok: true };
}

/**
 * Removes one example permanently.
 *
 * Bytes first, record second, exactly as a trade's screenshot — so a trader is never
 * told an example is gone while the image is still in the bucket.
 */
export async function deleteSetupExample(uid: string, setupId: string, exampleId: string) {
  return deleteAttachment(setupScope(uid, setupId), exampleId);
}

/** Every example belonging to a setup, for the cascade when one is permanently deleted. */
export async function purgeSetupExamples(uid: string, setupId: string) {
  return purgeAttachments(setupScope(uid, setupId));
}

export async function signSetupExample(
  uid: string,
  setupId: string,
  exampleId: string,
  which: "original" | "preview",
) {
  return signAttachment(setupScope(uid, setupId), exampleId, which);
}

/**
 * Previews only; the originals are signed fresh when a trader opens one.
 *
 * Signs setup previews with a link that stays the same for a thirty-minute window
 * (previewLinkWindow), so returning to the Playbook reuses the covers the browser already
 * has. Setup previews only: the shared screenshot signer, which Trades uses, is untouched
 * and still signs each link fresh. The objects stay private; only the link is reused.
 */
export async function signSetupExamplePreviews(
  examples: readonly SetupExample[],
  now: number = Date.now(),
): Promise<Map<string, string>> {
  const { accessibleAt, expires } = previewLinkWindow(now);
  const signed = new Map<string, string>();
  await Promise.all(
    examples.map(async (example) => {
      if (!example.previewPath) {
        // Keep evidence visible through the existing adapter, without signing its original.
        signed.set(example.id, `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="720" height="480" viewBox="0 0 720 480"><rect width="720" height="480" fill="#eeeeee"/><text x="360" y="240" text-anchor="middle" fill="#333333" font-family="sans-serif" font-size="24">Preview unavailable</text></svg>')}`);
        return;
      }
      try {
        const [url] = await getAdminBucket()
          .file(example.previewPath)
          .getSignedUrl({ action: "read", version: "v4", accessibleAt: new Date(accessibleAt), expires });
        signed.set(example.id, url);
      } catch (error) {
        console.error(`[setup-examples] could not sign ${example.id}: ${error instanceof Error ? error.message : "unknown error"}`);
      }
    }),
  );
  return signed;
}

export interface SetupExampleSummary {
  count: number;
  /** The chart that represents this setup in a list, or null when it has none. */
  cover: SetupExample | null;
}

/**
 * What each setup has to show for itself, for the Playbook list.
 *
 * One subcollection read per setup, run together. A playbook is a handful of setups by
 * nature, so this is a handful of small reads rather than something worth denormalising
 * a count onto the setup document for — a stored count is a second source of truth that
 * drifts the first time an upload half-fails.
 *
 * Only the cover is returned, not the gallery: a list needs one image per setup and
 * signing twenty per row would cost a page load to show nothing extra.
 */
export async function summariseSetupExamples(
  uid: string,
  setupIds: readonly string[],
): Promise<Map<string, SetupExampleSummary>> {
  const summaries = new Map<string, SetupExampleSummary>();

  await Promise.all(
    setupIds.map(async (setupId) => {
      try {
        const examples = await listSetupExamples(uid, setupId);
        summaries.set(setupId, { count: examples.length, cover: pickCoverExample(examples) });
      } catch (error) {
        // A setup whose examples cannot be read still belongs in the list; it simply
        // shows without a cover rather than taking the whole page down with it.
        console.error(
          `[playbook] could not summarise examples for ${setupId}: ${
            error instanceof Error ? error.message : "unknown error"
          }`,
        );
        summaries.set(setupId, { count: 0, cover: null });
      }
    }),
  );

  return summaries;
}
