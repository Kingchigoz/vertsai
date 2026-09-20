import "server-only";

import { cookies } from "next/headers";

import {
  THEME_COOKIE,
  THEME_COOKIE_MAX_AGE,
  type Theme,
} from "@/lib/theme";

/**
 * The response-cookie half of the theme preference.
 *
 * Kept beside the pure theme parser rather than repeated in Settings, login and logout:
 * those three paths must use the same scope, lifetime and transport protections or an old
 * user's browser choice can survive into a new authenticated session.
 */
export async function setThemeCookie(theme: Theme): Promise<void> {
  (await cookies()).set(THEME_COOKIE, theme, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: THEME_COOKIE_MAX_AGE,
  });
}

/** Remove this browser's rendering hint without changing the account preference. */
export async function clearThemeCookie(): Promise<void> {
  (await cookies()).set(THEME_COOKIE, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
}
