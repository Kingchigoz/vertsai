/**
 * Validation for the `next` query parameter.
 *
 * The only acceptable destination is an internal path inside the private app. Anything
 * else — an absolute URL, a protocol-relative `//host`, a backslash variant, a traversal
 * attempt, or an encoded version of any of those — collapses to `/app`, so this parameter
 * can never become an open redirect.
 *
 * Pure and dependency-free, so it can be reasoned about and tested directly.
 */
export const DEFAULT_NEXT = "/app";

export function safeNext(raw: string | null | undefined): string {
  if (!raw) return DEFAULT_NEXT;

  let value = raw;

  // Decode once, so a single layer of percent-encoding cannot smuggle a scheme or an
  // authority past the checks below. A malformed sequence is rejected outright.
  try {
    value = decodeURIComponent(raw);
  } catch {
    return DEFAULT_NEXT;
  }

  // Control characters — browsers strip some of these from URLs, which can change
  // where a string actually points.
  if (/[\u0000-\u001f\u007f]/.test(value)) return DEFAULT_NEXT;

  // Some browsers treat a backslash as a slash, so "/\evil.com" can navigate away.
  if (value.includes("\\")) return DEFAULT_NEXT;

  // Must be a path, and must not be protocol-relative ("//evil.com").
  if (!value.startsWith("/") || value.startsWith("//")) return DEFAULT_NEXT;

  // No scheme, no authority, no credentials.
  if (value.includes(":") || value.includes("@")) return DEFAULT_NEXT;

  // Traversal cannot escape the app here, but reject rather than normalise.
  if (value.includes("..")) return DEFAULT_NEXT;

  // Finally: it has to be inside the private application.
  if (value !== "/app" && !value.startsWith("/app/") && !value.startsWith("/app?")) {
    return DEFAULT_NEXT;
  }

  return value;
}
