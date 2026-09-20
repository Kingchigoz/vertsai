"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { getSessionUser } from "@/lib/auth/session";
import { setThemePreference } from "@/lib/firestore/preferences";
import { readTheme } from "@/lib/theme";
import { setThemeCookie } from "@/lib/theme-cookie";

/**
 * Identity comes from the verified session cookie and from nowhere else.
 *
 * The same rule the rest of the product's actions hold to: no action takes a uid, because an
 * action that accepts one is an action that can be asked to write to somebody else's account.
 */
async function requireUid(): Promise<string> {
  const user = await getSessionUser();
  if (!user) redirect("/login?next=%2Fapp%2Fsettings");
  return user.uid;
}

/**
 * Choosing a theme.
 *
 * Two writes, and they are not redundant. The cookie is what the next request renders from —
 * it is the only one of the two a layout can read before sending markup, which is what keeps
 * the page from opening in the wrong system and repainting. The stored preference is what
 * makes the choice belong to the trader rather than to this browser, so a different machine
 * opens the way they left it.
 *
 * A submitted value that is not one of the two ids is not a choice: nothing is written, and
 * the page re-renders showing what was already true. It is deliberately silent rather than an
 * error — there is no legitimate path that produces one, and a theme is not worth a dialog.
 */
export async function setThemeAction(formData: FormData): Promise<void> {
  const uid = await requireUid();
  const theme = readTheme(formData.get("theme"));
  if (!theme) return;

  await setThemePreference(uid, theme);
  await setThemeCookie(theme);

  /*
   * The layout, not the page: the attribute this changes lives on <html>, so re-rendering
   * only the settings route would leave the rest of the document wearing the old theme.
   */
  revalidatePath("/", "layout");
}
