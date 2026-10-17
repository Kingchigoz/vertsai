/**
 * COACH-CAP-001: every word a trader reads about the trial's Coach allowance, in one place, so
 * the wording can change without touching the logic. Final wording: Victoria, CR-009.
 *
 * The cap itself lives here too, so the copy and the enforcement can never disagree
 * (lib/coach-cap.ts reads COACH_TRIAL_CAP from this file).
 */

/** Coach replies included in a capped free trial: the whole trial, not per day. */
export const COACH_TRIAL_CAP = 20;

export const COACH_CAP_COPY = {
  /** Shown in place of a reply when a capped trial has used every reply. */
  limitReached:
    "You've used all 20 Coach replies included in your free trial. Subscribe to keep using Coach. Your journal and analytics stay available for the rest of your trial.",
  /** The one action beside it. A single constant so it can later read "Subscribe". */
  button: "See plans",
  /** Where that action goes. */
  buttonHref: "/pricing",
  /** Under the composer, for capped trial traders only. {n} is the number left. */
  counter: "{n} of 20 trial replies left",
  /** Pricing and sign-up line, beside "7 days free" (rendered by the copy commit, not here). */
  pricingLine: "Includes 20 AI Coach replies during the trial.",
} as const;

/** The counter with its number filled in. */
export function trialRepliesLeftLabel(left: number): string {
  return COACH_CAP_COPY.counter.replace("{n}", String(Math.max(0, Math.trunc(left))));
}
