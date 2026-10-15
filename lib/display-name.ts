/**
 * The name Vertsai shows a trader by, set in Settings (King, 2026-10-14).
 *
 * Separate from Coach's "what should I call you" (`preferredName` in the coach profile),
 * which Coach keeps for itself. Spaces are tidied, an empty name is refused and so is one
 * longer than DISPLAY_NAME_MAX, so what is saved is exactly what the screen showed.
 */
export const DISPLAY_NAME_MAX = 60;

export type DisplayNameCheck = { ok: true; name: string } | { ok: false; message: string };

export function tidyDisplayName(value: unknown): string {
  return typeof value === "string" ? value.trim().replace(/\s+/gu, " ") : "";
}

export function checkDisplayName(value: unknown): DisplayNameCheck {
  const name = tidyDisplayName(value);
  if (!name) return { ok: false, message: "Enter a name." };
  if ([...name].length > DISPLAY_NAME_MAX) return { ok: false, message: `Keep it to ${DISPLAY_NAME_MAX} characters.` };
  return { ok: true, name };
}

/** A stored value read back: a valid name, or nothing (so the sign-in name is used). */
export function readDisplayName(value: unknown): string | null {
  const check = checkDisplayName(value);
  return check.ok ? check.name : null;
}
