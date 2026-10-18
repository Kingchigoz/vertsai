/** Shared guard before tombstones, path construction or customer search interpolation. */
export function validateDeletionUid(uid: string): void {
  if (typeof uid !== "string" || !uid.trim() || uid.length > 128 ||
    uid === "." || uid === ".." || /[/\\'"\x00-\x1f\x7f-\x9f]/.test(uid)) {
    throw new TypeError("uid must be one safe path segment");
  }
}
