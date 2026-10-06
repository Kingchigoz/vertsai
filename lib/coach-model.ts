/**
 * The one place Coach's language model is chosen and configured.
 *
 * Everything that reaches Gemini for Coach (the real reply path and the dev probe) takes its
 * model and request settings from here, so moving to another model is a change to this file
 * and nothing else. Pure, so the browser-side probe can import it too.
 *
 * ─── Why there is no sampling here ────────────────────────────────────────────────
 *
 * Firebase AI Logic lists temperature, top-K, top-P, frequency and presence penalties and
 * candidate count as unsupported for current Gemini 3.x models, and Google advises keeping
 * Gemini 3's default temperature. Coach has no concrete reason to override them, so none are
 * sent. COACH_GENERATION_KEYS below is the complete list of what is.
 */

/** Verified against Firebase AI Logic's supported-models list, 2026-10-05. Short-term availability. */
export const COACH_MODEL = "gemini-3.8-flash";

/** LOW is 3.8 Flash's default and lowest supported level (MINIMAL returns a 400). Set explicitly so a default change can't add latency. */
export const COACH_THINKING_LEVEL = "LOW" as const;

/** A coach reply is a reply, not an essay. Whether LOW thinking fits inside this is still to be measured. */
export const COACH_MAX_OUTPUT_TOKENS = 700;

/** How long one generation may take before its outcome is treated as unknown. */
export const COACH_REQUEST_TIMEOUT_MS = 30_000;

/**
 * How long a reply attempt that was dispatched and never settled blocks another. Past this
 * the attempt is reported unresolved, never re-sent on its own: only the trader asking again
 * starts another. Comfortably beyond the timeout, so a slow reply is not mistaken for a lost one.
 */
export const REPLY_STALE_MS = COACH_REQUEST_TIMEOUT_MS * 3;

/**
 * Whether the real Coach may send anything to Gemini at all.
 *
 * On, approved 2026-10-06 for personal development use: replies carry the trader's fact sheet
 * from vertsai-dev. Still development-only: coachModelConfigured (lib/coach-provider) also
 * requires a development build against vertsai-dev, so production cannot reply until
 * production App Check is configured on purpose.
 */
export const COACH_REPLIES_ENABLED = true;

export const COACH_GENERATION_KEYS = ["maxOutputTokens", "thinkingConfig"] as const;

export function coachGenerationConfig() {
  return {
    maxOutputTokens: COACH_MAX_OUTPUT_TOKENS,
    thinkingConfig: { thinkingLevel: COACH_THINKING_LEVEL },
  };
}
