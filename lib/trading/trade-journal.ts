/** Independent journal prose. Never part of trade/account accounting. */
export const JOURNAL_FIELDS = ["preTrade", "duringTrade", "postTrade", "keyTakeaway"] as const;
export type JournalField = (typeof JOURNAL_FIELDS)[number];
export const MAX_JOURNAL_TEXT = 1_000;
export const JOURNAL_FIELD_LABELS: Record<JournalField, string> = {
  preTrade: "Pre-Trade", duringTrade: "During Trade", postTrade: "Post-Trade", keyTakeaway: "Key Takeaway",
};
export type TradeJournalContent = Record<JournalField, string | null>;
export type JournalDraft = Record<JournalField, string>;
export interface TradeJournalView extends TradeJournalContent {
  schemaVersion: 1;
  revision: number | null;
  createdAt: string | null;
  updatedAt: string | null;
}
export interface JournalSaveInput extends TradeJournalContent { expectedRevision: number | null }
export type JournalFieldErrors = Partial<Record<JournalField | "expectedRevision" | "input", string>>;
export type JournalValidation =
  | { ok: true; input: JournalSaveInput }
  | { ok: false; errors: JournalFieldErrors };
export type JournalSaveResult =
  | { status: "saved"; journal: TradeJournalView }
  | { status: "invalid"; errors: JournalFieldErrors; message: string }
  | { status: "conflict"; current: TradeJournalView; message: string }
  | { status: "unavailable" | "error"; message: string };
export type JournalLoadResult =
  | { status: "loaded"; journal: TradeJournalView }
  | { status: "unavailable" | "error"; message: string };

export function emptyTradeJournal(): TradeJournalView {
  return { schemaVersion: 1, preTrade: null, duringTrade: null, postTrade: null, keyTakeaway: null,
    revision: null, createdAt: null, updatedAt: null };
}

/** Length is the raw JavaScript string length (UTF-16), checked before trimming. */
export function validateJournalSaveInput(source: unknown): JournalValidation {
  if (typeof source !== "object" || source === null || Array.isArray(source)) {
    return { ok: false, errors: { input: "Journal input is invalid." } };
  }
  const value = source as Record<string, unknown>;
  const keys = [...JOURNAL_FIELDS, "expectedRevision"];
  if (Object.keys(value).length !== keys.length || Object.keys(value).some((key) => !keys.includes(key))) {
    return { ok: false, errors: { input: "Submit exactly the four journal fields and expected revision." } };
  }
  const errors: JournalFieldErrors = {};
  const content = {} as TradeJournalContent;
  for (const field of JOURNAL_FIELDS) {
    const raw = value[field];
    if (raw === null) content[field] = null;
    else if (typeof raw !== "string") errors[field] = "Enter text or clear this field.";
    else if (raw.length > MAX_JOURNAL_TEXT) errors[field] = "Use at most 1,000 characters.";
    else content[field] = raw.trim() || null;
  }
  const expectedRevision = value.expectedRevision;
  if (expectedRevision !== null && (typeof expectedRevision !== "number" ||
    !Number.isSafeInteger(expectedRevision) || expectedRevision < 1)) {
    errors.expectedRevision = "A valid saved revision is required.";
  }
  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, input: { ...content, expectedRevision: expectedRevision as number | null } };
}

export function journalDraft(journal: TradeJournalContent): JournalDraft {
  return Object.fromEntries(JOURNAL_FIELDS.map((field) => [field, journal[field] ?? ""])) as JournalDraft;
}

/** Keep even whitespace edits until an explicit save/discard. */
export function isJournalDraftDirty(draft: JournalDraft, saved: TradeJournalContent): boolean {
  return JOURNAL_FIELDS.some((field) => draft[field] !== (saved[field] ?? ""));
}
