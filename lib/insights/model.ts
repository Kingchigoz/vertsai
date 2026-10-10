/**
 * The one place Insights' language model is chosen and configured. Separate from Coach's
 * (lib/coach-model): Insights words findings, Coach converses, and either can change model
 * without touching the other.
 *
 * As in Coach, no sampling parameters are sent: Firebase AI Logic lists them as unsupported for
 * current Gemini 3.x models.
 */

export const INSIGHTS_MODEL = "gemini-3.8-flash";
export const INSIGHTS_THINKING_LEVEL = "LOW" as const;
/** Five findings, a sentence or two each, and a summary of a few sentences, as JSON. */
export const INSIGHTS_MAX_OUTPUT_TOKENS = 1_400;
export const INSIGHTS_REQUEST_TIMEOUT_MS = 30_000;
/** How long a dispatched wording request blocks another for the same version. Never re-sent on its own. */
export const INSIGHTS_LEASE_MS = INSIGHTS_REQUEST_TIMEOUT_MS * 3;
/**
 * Wordings one trader may start in a day. A wording is made once per changed history, so a
 * trader importing, editing and coming back meets this only by churning their records; it exists
 * against abuse, not normal use.
 */
export const INSIGHTS_DAILY_LIMIT = 20;

/** Whether Insights may send anything to the model at all (development only: see lib/insights/provider). */
export const INSIGHTS_AI_ENABLED = true;

export function insightsGenerationConfig() {
  return {
    maxOutputTokens: INSIGHTS_MAX_OUTPUT_TOKENS,
    responseMimeType: "application/json",
    thinkingConfig: { thinkingLevel: INSIGHTS_THINKING_LEVEL },
  };
}
