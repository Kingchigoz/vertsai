/**
 * The note a trader writes on a trade.
 *
 * Small enough to live in one file, and separate from the action so the rule about what
 * a note *is* can be read and tested without a server, and so the browser can apply the
 * same limit the server enforces rather than a second one that drifts from it.
 *
 * The note is a field on the trade's journal. There is no separate notes collection and
 * no second source of truth: a note belongs to exactly one trade, is read in the same
 * breath as it, and would gain nothing from a document of its own.
 */
export const MAX_NOTE_LENGTH = 5000;

export type NoteCheck =
  | { ok: true; note: string | null }
  | { ok: false; message: string };

/**
 * What a submitted note becomes.
 *
 * Trimmed, because trailing whitespace is never meant, and an empty result is stored as
 * no note at all. Clearing the box is how a trader removes a note — treating it as a
 * mistake and keeping the old text would leave them no way to take one back.
 */
export function checkNote(value: unknown): NoteCheck {
  if (typeof value !== "string") return { ok: false, message: "That note could not be read." };

  if (value.length > MAX_NOTE_LENGTH) {
    return {
      ok: false,
      message: `That note is ${value.length} characters. The limit is ${MAX_NOTE_LENGTH}.`,
    };
  }

  const trimmed = value.trim();
  return { ok: true, note: trimmed === "" ? null : trimmed };
}

/** True when saving this draft over this stored note would remove it. */
export function clearsNote(stored: string | null, draft: string): boolean {
  return stored !== null && draft.trim() === "";
}
