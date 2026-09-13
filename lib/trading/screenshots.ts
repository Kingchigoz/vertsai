/**
 * Screenshots attached to a trade.
 *
 * Evidence, not arithmetic. A screenshot explains why a trade looked like a trade —
 * the chart before the entry, the Level 2 at the moment of it, the broker fill, the
 * review afterwards. None of it touches what the trade is worth.
 *
 * That separation is structural, not a convention. Screenshots live in their own
 * subcollection beneath the trade rather than inside the trade document, so attaching
 * or removing one cannot alter the account, the capital kind, the currency, the
 * executions, the trading day or any P&L figure, and cannot bump the trade's revision.
 * A trader uploading a chart while a second tab holds an open edit form is not a
 * conflict, because the two never write the same document.
 *
 * ─── On the legacy field ───────────────────────────────────────────────────────────
 *
 * TradeJournal.screenshots is superseded and stays unused. It sits inside the trade
 * document, which updateTrade rebuilds wholesale — a screenshot added between opening
 * an edit form and saving it would have been erased by the save, silently. That is not
 * a risk worth taking with a trader's evidence.
 */
export const SCREENSHOT_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;
export type ScreenshotType = (typeof SCREENSHOT_TYPES)[number];

/**
 * Fifteen megabytes, per screenshot.
 *
 * Chosen for the machine a trader actually journals from. A full-screen capture of a
 * multi-monitor TradingView layout on a 5K display is a lossless PNG in the 8–12 MB
 * range; refusing it would send traders away to compress their own evidence, which is
 * exactly the detail they came to keep.
 */
export const MAX_SCREENSHOT_BYTES = 15 * 1024 * 1024;

/**
 * Twenty per trade.
 *
 * Enough for before, entry, each scale, exit and review on a long multi-leg day, with
 * room to spare. A cap exists so one trade cannot become an unbounded photo album.
 */
export const MAX_SCREENSHOTS_PER_TRADE = 20;

/** The widest edge of the generated preview. Enough to read a chart's shape at a glance. */
export const PREVIEW_MAX_EDGE = 720;

/** WebP quality for previews. Not applied to the original, which is never re-encoded. */
export const PREVIEW_QUALITY = 78;

export interface TradeScreenshot {
  id: string;
  tradeId: string;
  /** Object path of the untouched upload. Never a public URL. */
  storagePath: string;
  /** Object path of the generated preview, or null when generation was refused. */
  previewPath: string | null;
  contentType: ScreenshotType;
  byteSize: number;
  width: number;
  height: number;
  /** What the file was called on the trader's machine. Metadata only — never a path. */
  originalFilename: string | null;
  /** Ordering within the trade, ascending. Gaps are allowed. */
  position: number;
  createdAt: string;
  /**
   * Fields belonging to whatever this image is attached to, carried through the shared
   * pipeline without being interpreted by it.
   *
   * A trade's screenshot has none. A setup's example keeps its classification and
   * caption here — the engine stores and returns them, and only the Playbook adapter
   * knows what they mean. That is what stops one image system growing a second set of
   * opinions about every kind of thing it might be attached to.
   */
  extra?: Record<string, unknown> | null;
}

/* ──────────────────────────────────────────────────────────── validation ───── */

export type ScreenshotRefusal =
  | { reason: "empty" }
  | { reason: "too-large"; byteSize: number; limit: number }
  | { reason: "unsupported-type"; declared: string | null }
  | { reason: "content-mismatch"; declared: string; actual: ScreenshotType | null }
  | { reason: "trade-full"; limit: number };

export function describeRefusal(refusal: ScreenshotRefusal): string {
  switch (refusal.reason) {
    case "empty":
      return "That file is empty.";
    case "too-large":
      return `That screenshot is ${formatBytes(refusal.byteSize)}. The limit is ${formatBytes(refusal.limit)} — capture a smaller area, or save it as JPEG.`;
    case "unsupported-type":
      return "Screenshots must be PNG, JPEG or WEBP.";
    case "content-mismatch":
      return refusal.actual
        ? `That file says it is ${refusal.declared} but its contents are ${refusal.actual}. Re-save it and try again.`
        : "That file is not a PNG, JPEG or WEBP image, whatever its name says.";
    case "trade-full":
      return `This trade already has ${refusal.limit} screenshots, which is the most Vertsai keeps for one trade. Remove one to add another.`;
  }
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function isScreenshotType(value: unknown): value is ScreenshotType {
  return typeof value === "string" && (SCREENSHOT_TYPES as readonly string[]).includes(value);
}

/**
 * What a file actually is, read from its first bytes.
 *
 * The browser's Content-Type is a claim, the extension is a suggestion, and both are
 * chosen by whoever sent the request. This reads the signature the encoder wrote, which
 * is the only part of an upload that is evidence rather than assertion.
 *
 * Returns null for anything that is not one of the three supported formats — including
 * a perfectly valid GIF, a PDF, or a script named chart.png.
 */
export function sniffImageType(bytes: Uint8Array): ScreenshotType | null {
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "image/png";
  }

  // JPEG: every variant begins FF D8 FF.
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }

  // WEBP: "RIFF" .... "WEBP" — the size field sits between the two markers.
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }

  return null;
}

export interface UploadCandidate {
  byteSize: number;
  declaredType: string | null;
  head: Uint8Array;
  existingCount: number;
}

/**
 * Everything that can be decided before a byte is written.
 *
 * Order matters: the cheapest and least forgiving checks run first, so an oversized
 * file is refused without ever being sniffed, and a full trade is refused without
 * anything being uploaded at all.
 */
export function checkUpload(candidate: UploadCandidate): ScreenshotRefusal | null {
  if (candidate.existingCount >= MAX_SCREENSHOTS_PER_TRADE) {
    return { reason: "trade-full", limit: MAX_SCREENSHOTS_PER_TRADE };
  }
  if (candidate.byteSize <= 0) return { reason: "empty" };
  if (candidate.byteSize > MAX_SCREENSHOT_BYTES) {
    return { reason: "too-large", byteSize: candidate.byteSize, limit: MAX_SCREENSHOT_BYTES };
  }

  const actual = sniffImageType(candidate.head);
  if (actual === null) {
    return candidate.declaredType && isScreenshotType(candidate.declaredType)
      ? { reason: "content-mismatch", declared: candidate.declaredType, actual: null }
      : { reason: "unsupported-type", declared: candidate.declaredType };
  }

  /*
   * A declared type that disagrees with the contents is reported rather than quietly
   * corrected. The stored type is always the sniffed one regardless — a caller cannot
   * label a JPEG as a PNG and change how it is served.
   */
  if (
    candidate.declaredType &&
    isScreenshotType(candidate.declaredType) &&
    candidate.declaredType !== actual
  ) {
    return { reason: "content-mismatch", declared: candidate.declaredType, actual };
  }

  return null;
}

/* ───────────────────────────────────────────────────────────────── paths ───── */

const ID = /^[A-Za-z0-9_-]{1,64}$/;

/** Ids are server-generated; this is the gate that keeps a supplied one out of a path. */
export function isSafeId(value: unknown): value is string {
  return typeof value === "string" && ID.test(value);
}

export const EXTENSIONS: Record<ScreenshotType, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
};

/**
 * Where one screenshot's files live.
 *
 * A directory per screenshot, so removing it — on its own or with its trade — is a
 * single prefix delete that takes the original, the preview and anything derived later
 * without needing a list of what exists. Nothing a caller supplies reaches this path:
 * the ids are generated server-side and checked against isSafeId, and the original
 * filename is kept as metadata only. There is no string here a trader can steer.
 */
export function attachmentPathPrefix(
  uid: string,
  parent: string,
  parentId: string,
  child: string,
  imageId: string,
): string {
  if (!isSafeId(uid) || !isSafeId(parentId) || !isSafeId(imageId)) {
    throw new Error("Refusing to build a storage path from an unsafe identifier.");
  }
  return `users/${uid}/${parent}/${parentId}/${child}/${imageId}`;
}

/** The trade case, which is where this shape started. */
export function screenshotPrefix(uid: string, tradeId: string, screenshotId: string): string {
  return attachmentPathPrefix(uid, "trades", tradeId, "screenshots", screenshotId);
}

/** Every screenshot belonging to one trade, for cascade deletion. */
export function attachmentParentPrefix(
  uid: string,
  parent: string,
  parentId: string,
  child: string,
): string {
  if (!isSafeId(uid) || !isSafeId(parentId)) {
    throw new Error("Refusing to build a storage path from an unsafe identifier.");
  }
  return `users/${uid}/${parent}/${parentId}/${child}`;
}

/** Every screenshot belonging to one trade, for cascade deletion. */
export function tradeScreenshotPrefix(uid: string, tradeId: string): string {
  return attachmentParentPrefix(uid, "trades", tradeId, "screenshots");
}

export function originalPath(prefix: string, contentType: ScreenshotType): string {
  return `${prefix}/original.${EXTENSIONS[contentType]}`;
}

export function previewPath(prefix: string): string {
  return `${prefix}/preview.webp`;
}

/**
 * A filename worth keeping, or null.
 *
 * Stored so a trader recognises their own capture, and never used to build anything.
 * Directory separators and control characters are stripped rather than rejected: the
 * name is decoration, and refusing an upload over it would be theatre.
 */
export function safeFilename(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const cleaned = value
    .replace(/[/\\]/g, " ")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim()
    .slice(0, 120);
  return cleaned === "" ? null : cleaned;
}

/** The next ordering slot, so a new screenshot lands after the ones already there. */
export function nextPosition(existing: readonly { position: number }[]): number {
  return existing.reduce((highest, item) => Math.max(highest, item.position), -1) + 1;
}

/** Presentation order: explicit position, then age, so ties never shuffle on reload. */
export function sortScreenshots(screenshots: readonly TradeScreenshot[]): TradeScreenshot[] {
  return [...screenshots].sort(
    (a, b) =>
      a.position - b.position ||
      a.createdAt.localeCompare(b.createdAt) ||
      a.id.localeCompare(b.id),
  );
}

/** Preview dimensions, preserving the original aspect ratio. Never upscales. */
export function previewSize(width: number, height: number): { width: number; height: number } {
  const longest = Math.max(width, height);
  if (longest <= PREVIEW_MAX_EDGE) return { width, height };
  const scale = PREVIEW_MAX_EDGE / longest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}
