import { cookies } from "next/headers";

import { getRequestSessionUser } from "@/lib/auth/session";
import { getThemePreference } from "@/lib/firestore/preferences";
import { THEME_COOKIE, readTheme, resolveTheme, type Theme } from "@/lib/theme";

/**
 * The theme a workspace page draws its mountain in, by the shell's own precedence: the
 * cookie, then — only when no cookie says — the stored preference. The same answer the app
 * layout reached for this request, so the page and the shell never disagree.
 */
export async function workspaceTheme(uid: string): Promise<Theme> {
  const cookieTheme = (await cookies()).get(THEME_COOKIE)?.value;
  return resolveTheme(cookieTheme, readTheme(cookieTheme) ? null : await getThemePreference(uid));
}

/**
 * The theme a loading boundary draws in: the same precedence as workspaceTheme, so a
 * skeleton and the page that replaces it never disagree (MOBILE-GLITCH-001).
 *
 * The cookie answers almost every request with no further work. Only without a valid cookie
 * does it ask the session (the per-request cached verification the shell shares) and the
 * stored preference, exactly as the shell does. Null, never a
 * guess, when there is no signed-in user or either read fails: a loading frame must not throw.
 */
export async function loadingTheme(): Promise<Theme | null> {
  const cookieTheme = readTheme((await cookies()).get(THEME_COOKIE)?.value);
  if (cookieTheme) return cookieTheme;
  try {
    const user = await getRequestSessionUser();
    return user ? await workspaceTheme(user.uid) : null;
  } catch {
    return null;
  }
}
