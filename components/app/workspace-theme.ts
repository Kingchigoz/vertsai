import { cookies } from "next/headers";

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
