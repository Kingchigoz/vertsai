/**
 * Which empty-screen examples this trader has already watched in this visit.
 *
 * Each empty screen (Home, Accounts, Trades, Calendar, Finance, Playbook, Insights,
 * Development) plays a short example once. Coming back to it in the same visit shows the
 * example's last frame, still and complete, the way a high-end app does not replay its
 * introduction every time a tab is opened. A new visit (the browser closed, or a new sign-in)
 * plays it again.
 *
 * Presentation only: a session cookie, read on the server so a refreshed page is drawn finished
 * from its first frame, and written in the browser when an example ends. It holds screen names,
 * nothing about the trader. Signing out clears it (app/api/auth/session/route.ts).
 */

export const FIRST_RUN_COOKIE = "vertsai_first_run";

export const FIRST_RUN_SCREENS = ["home", "accounts", "trades", "calendar", "finance", "playbook", "insights", "development"] as const;

export type FirstRunScreen = (typeof FIRST_RUN_SCREENS)[number];

const isScreen = (value: string): value is FirstRunScreen => (FIRST_RUN_SCREENS as readonly string[]).includes(value);

/** The screens named in the cookie's value; anything unknown is ignored. */
export function parseFirstRunPlayed(value: string | undefined | null): FirstRunScreen[] {
  if (!value) return [];
  return [...new Set(value.split(".").filter(isScreen))];
}

export function serializeFirstRunPlayed(screens: Iterable<FirstRunScreen>): string {
  return [...new Set(screens)].filter(isScreen).sort().join(".");
}
