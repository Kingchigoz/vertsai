/**
 * Why a coach reply did not arrive: an internal category, and the plain Vertsai problem the
 * trader is shown for it.
 *
 * Nothing a provider says ever reaches the browser or the log. Errors are read here only to
 * decide a category (and, for the log, an HTTP status), and the message itself is dropped:
 * it can echo the prompt, which holds the trader's words and records.
 *
 * ─── Did a generation happen? ───────────────────────────────────────────────────────
 *
 * That is what decides whether asking again could pay twice, so every provider failure is
 * also marked with what is known about it:
 *
 *   "none"     refused before anything was sent (configuration, our own checks)
 *   "rejected" the provider answered with an error status: it delivered nothing to keep
 *   "unknown"  no answer came back (timeout, dropped connection, gateway timeout). Gemini
 *              may have generated and billed a reply nobody will see.
 *
 * Coach never asks again by itself in any of these cases. An unknown outcome is recorded as
 * unresolved, and only the trader pressing "ask again" starts another attempt.
 */

export const FAILURE_CATEGORIES = [
  "session",
  "not-found",
  "app-check",
  "throttled",
  "unavailable",
  "config",
  "blocked",
  "empty",
  "malformed",
  "truncated",
  "ambiguous",
  "oversized",
  "in-progress",
  "unresolved",
  "limit",
  "trial-limit",
  "full",
  "unconfigured",
] as const;
export type FailureCategory = (typeof FAILURE_CATEGORIES)[number];

export type Dispatch = "none" | "rejected" | "unknown";

/** What the conversation screen can say. Unchanged from before: the categories map onto it. */
export type ReplyProblem = "unconfigured" | "waiting" | "limit" | "trial-limit" | "blocked" | "full" | "failed" | null;

export function problemFor(category: FailureCategory): Exclude<ReplyProblem, null> {
  switch (category) {
    case "unconfigured":
      return "unconfigured";
    case "in-progress":
      return "waiting";
    case "limit":
      return "limit";
    case "trial-limit":
      return "trial-limit";
    case "blocked":
      return "blocked";
    case "full":
      return "full";
    default:
      return "failed";
  }
}

export function isFailureCategory(value: unknown): value is FailureCategory {
  return typeof value === "string" && (FAILURE_CATEGORIES as readonly string[]).includes(value);
}

export interface ClassifiedFailure {
  category: FailureCategory;
  dispatch: Dispatch;
  /** The provider's HTTP status, when there was one. The only provider detail ever logged. */
  status: number | null;
}

/* Codes the Firebase AI SDK raises before a request leaves (bad setup, bad input). */
const BEFORE_DISPATCH = new Set(["no-api-key", "no-app-id", "no-project-id", "no-model", "invalid-content", "invalid-schema", "request-error", "api-not-enabled"]);

/**
 * A provider error, classified. Reads the SDK's code and status and, only to tell an App
 * Check or billing refusal from another 4xx, its message, which is never returned.
 */
export function classifyProviderError(error: unknown): ClassifiedFailure {
  const e = (error && typeof error === "object" ? error : {}) as {
    name?: unknown;
    code?: unknown;
    message?: unknown;
    customErrorData?: { status?: unknown };
  };

  /* The SDK's own timeout, or any abort: the request may have been received. */
  if (e.name === "AbortError" || e.name === "TimeoutError") return { category: "ambiguous", dispatch: "unknown", status: null };

  const code = typeof e.code === "string" ? e.code : "";
  if (BEFORE_DISPATCH.has(code)) return { category: "config", dispatch: "none", status: null };

  const status = typeof e.customErrorData?.status === "number" ? e.customErrorData.status : null;
  if (code === "fetch-error" && status !== null) {
    const message = typeof e.message === "string" ? e.message : "";
    if (status === 504) return { category: "ambiguous", dispatch: "unknown", status };
    if (status === 429) return { category: /billing/i.test(message) ? "config" : "throttled", dispatch: "rejected", status };
    if (status === 401 || (status === 403 && /app ?check/i.test(message))) return { category: "app-check", dispatch: "rejected", status };
    if (status >= 500) return { category: "unavailable", dispatch: "rejected", status };
    if (status === 400 && /token|too long|exceeds/i.test(message)) return { category: "oversized", dispatch: "rejected", status };
    return { category: "config", dispatch: "rejected", status };
  }

  /* Wrapped network failures and anything unrecognised: no answer, so the outcome is unknown. */
  return { category: "ambiguous", dispatch: "unknown", status };
}
