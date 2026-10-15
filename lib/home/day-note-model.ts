/**
 * The one place the coach's day note chooses and configures its model (handoff 4ac). The same
 * model family as Coach and Insights, configured on its own so neither moves with it.
 * Budget: a few sentences out, thinking LOW (thinking tokens bill as output).
 */

export const DAY_NOTE_MODEL = "gemini-3.8-flash";
export const DAY_NOTE_THINKING_LEVEL = "LOW" as const;
export const DAY_NOTE_MAX_OUTPUT_TOKENS = 700;
export const DAY_NOTE_REQUEST_TIMEOUT_MS = 30_000;
/** How long a dispatched request blocks another for the same facts. Never re-sent on its own. */
export const DAY_NOTE_LEASE_MS = DAY_NOTE_REQUEST_TIMEOUT_MS * 3;

export function dayNoteGenerationConfig() {
  return {
    maxOutputTokens: DAY_NOTE_MAX_OUTPUT_TOKENS,
    responseMimeType: "text/plain",
    thinkingConfig: { thinkingLevel: DAY_NOTE_THINKING_LEVEL },
  };
}
