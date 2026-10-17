/**
 * Which of the two visual systems the signed-in product is wearing.
 *
 * ─── Why this is a module and not a boolean ───────────────────────────────────────
 *
 * The choice arrives from three places that disagree — a cookie the browser sends, a
 * preference stored on the account, and the absence of both — and every one of them is an
 * untrusted string until something checks it. So the two ids, the cookie's name, the parser
 * and the order of precedence live together, and nothing else in the product decides what a
 * theme is.
 *
 * ─── Why dark is the default and the operating system is never asked ──────────────
 *
 * A trader opening Vertsai for the first time gets the dark system (King, 2026-10-14: the
 * app is dark the first time anyone opens it; choose light and it stays light). `prefers-color-scheme` is deliberately not consulted at any
 * point: someone who has chosen dark here has chosen it for Vertsai, and a laptop that
 * switches itself at sunset must not quietly overrule them. The only thing that changes a
 * saved preference is the person changing it.
 */

export const THEMES = ["light", "dark"] as const;
export type Theme = (typeof THEMES)[number];

/** What a trader who has never chosen sees. */
export const DEFAULT_THEME: Theme = "dark";

/**
 * Readable by the server on the very first request, which is the whole point of it: the
 * theme has to be decided before any markup is sent or the page arrives in one system and
 * repaints into the other.
 */
export const THEME_COOKIE = "vertsai_theme";

/** A year. The preference is not a session; it is how the product looks to this person. */
export const THEME_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

/**
 * A theme, or nothing.
 *
 * Returns null rather than falling back, so that "no opinion" stays distinguishable from
 * "chose light" all the way up to the one place that applies the default. A mistyped cookie
 * is not a choice and must not be recorded as one.
 */
export function readTheme(value: unknown): Theme | null {
  return typeof value === "string" && (THEMES as readonly string[]).includes(value)
    ? (value as Theme)
    : null;
}

/**
 * The precedence, in one place: what this browser was told, then what the account remembers,
 * then the default. The cookie wins because it is the most recent explicit act on this
 * device — and because it is the only one of the three the first byte of a response can know.
 */
export function resolveTheme(
  cookieValue: unknown,
  storedPreference?: Theme | null,
): Theme {
  return readTheme(cookieValue) ?? storedPreference ?? DEFAULT_THEME;
}

/**
 * The theme cookie to write when a session is established or renewed.
 *
 * `preference` is the account's stored choice: a theme, null for "never chose", or undefined
 * when the read failed. Only a successful read may change what this browser shows; a failed
 * read keeps the browser's current valid theme, and falls to the default only when there is
 * none (MOBILE-GLITCH-001).
 */
export function themeAfterSessionSync(
  preference: Theme | null | undefined,
  current: Theme | null,
): Theme {
  if (preference === undefined) return current ?? DEFAULT_THEME;
  return preference ?? DEFAULT_THEME;
}
