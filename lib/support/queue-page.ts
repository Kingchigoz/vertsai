/** Dashboard cursors are opaque base64url JSON [createdAt milliseconds, document id]. */
export const SUPPORT_QUEUE_PAGE_SIZE = 50;

export function encodeIssueCursor(createdAt: Date, id: string): string {
  return Buffer.from(JSON.stringify([createdAt.getTime(), id])).toString("base64url");
}

/** Invalid cursors restart at page one without passing unsafe values to Firestore. */
export function decodeIssueCursor(cursor?: string | null): { createdAt: Date; id: string } | null {
  if (!cursor || cursor.length > 4096 || !/^[A-Za-z0-9_-]+$/.test(cursor)) return null;
  try {
    const raw = Buffer.from(cursor, "base64url");
    if (raw.toString("base64url") !== cursor) return null;
    const value: unknown = JSON.parse(raw.toString("utf8"));
    if (!Array.isArray(value) || value.length !== 2) return null;
    const [ms, id] = value;
    if (!Number.isSafeInteger(ms) || !Number.isFinite(new Date(ms).getTime())) return null;
    if (typeof id !== "string" || !id || Buffer.byteLength(id) > 1500 || id.includes("/") || id === "." || id === ".." || /^__.*__$/.test(id)) return null;
    return { createdAt: new Date(ms), id };
  } catch {
    return null;
  }
}
