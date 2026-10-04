/*
 * How the coaching brief's loading screen may draw the wait (components/app/coach/CoachBriefEntry
 * explains the screens).
 *
 * The brief is one address with two faces — the end of setup, and the confirmed brief — and only
 * the stored profile, read by the page, decides which. The loading screen mounts before that read,
 * so without help it draws neither: the neutral frame. A link whose own screen was drawn from the
 * profile, and which leads only into the brief, may leave a mark saying which face it expects:
 * "completed" from the confirmed workspace and from confirmed Cancel/Keep, "setup" from Cancel/Keep
 * of an answered but unconfirmed brief.
 *
 * The mark is presentation and nothing else. It lives in this module's memory in the browser: no
 * address, cookie, storage or server, and nothing that survives a reload. Nothing on the server
 * reads it. It is set only by a click, so on the server, and after any reload, there is none.
 *
 * Its lifecycle is one entry into the brief:
 * - the loading screen takes it as it mounts, and settles it;
 * - the brief page settles it when it mounts, which covers an entry whose loading screen never
 *   appeared;
 * - an entry that ends neither way (abandoned before either mounted) leaves it for at most
 *   MARK_LIFETIME_MS, after which it is ignored.
 * Within that last window a different way into the brief could inherit it; the worst that does is
 * draw the other face's frame until the page arrives. A wait longer than the window falls back to
 * the neutral frame, never to a guess.
 */

export type BriefPresentation = "setup" | "completed";

export type BriefLoadingFrame = BriefPresentation | "neutral";

export const MARK_LIFETIME_MS = 5000;

let mark: { presentation: BriefPresentation; at: number } | null = null;

/** A click into the brief from a screen that knows, from the profile it was drawn with, which face is coming. */
export function markBriefEntry(presentation: BriefPresentation, now = Date.now()) {
  mark = { presentation, at: now };
}

/** How the loading screen mounting now may draw the wait: the marked face, or neutral. */
export function briefLoadingFrame(now = Date.now()): BriefLoadingFrame {
  if (mark === null) return "neutral";
  const age = now - mark.at;
  return age >= 0 && age < MARK_LIFETIME_MS ? mark.presentation : "neutral";
}

/** The entry is over (its loading screen or the brief itself has mounted): no later entry inherits the mark. */
export function settleBriefEntry() {
  mark = null;
}
