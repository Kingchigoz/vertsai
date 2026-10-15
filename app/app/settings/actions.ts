"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { getSessionUser } from "@/lib/auth/session";
import { readCoachId, readStyle } from "@/lib/coach";
import { checkDisplayName } from "@/lib/display-name";
import { chooseCoach, getCoachProfile, saveCoachProfile } from "@/lib/firestore/coach";
import { setDisplayNamePreference, setThemePreference } from "@/lib/firestore/preferences";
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

export interface DisplayNameState {
  saved: string | null;
  message: string | null;
}

/**
 * Saving the name Vertsai shows the trader by (Settings, Edit name).
 *
 * The same rules as the field (lib/display-name), checked again here because the form is
 * only a convenience. Saved under the signed-in uid only; Home and Settings read it back.
 */
export async function saveDisplayNameAction(
  _previous: DisplayNameState,
  formData: FormData,
): Promise<DisplayNameState> {
  const uid = await requireUid();
  const check = checkDisplayName(formData.get("name"));
  if (!check.ok) return { saved: null, message: check.message };

  try {
    await setDisplayNamePreference(uid, check.name);
  } catch (error) {
    console.error("[settings] display name not saved", error);
    return { saved: null, message: "Your name could not be saved. Try again." };
  }

  revalidatePath("/app", "layout");
  return { saved: check.name, message: null };
}

/**
 * Changing coach from Settings (King, 2026-10-14: "change coach in settings" without going through
 * Coach). Exactly Coach's own change (`chooseCoach`, as chooseCoachAction stores it): only the
 * coach changes, every other answer stays. A trader who has not chosen a coach yet chooses one in
 * Coach's setup, so this only changes an existing choice. Anything that is not one of the coaches
 * writes nothing. No model is called.
 */
export async function saveCoachChoiceAction(formData: FormData): Promise<void> {
  const uid = await requireUid();
  const coachId = readCoachId(formData.get("coach"));
  if (!coachId) return;
  const profile = await getCoachProfile(uid);
  if (!profile.coachId || profile.coachId === coachId) return;
  await chooseCoach(uid, coachId);
  revalidatePath("/app/settings");
  revalidatePath("/app/ai-coach", "layout");
}

/**
 * Changing coaching style from Settings, without opening Coach's setup. Only `style` is written,
 * from the same catalogue the setup's Rhythm step uses (lib/coach STYLES); the rhythm, the note and
 * every other answer stay. Anything else writes nothing.
 */
export async function saveCoachStyleAction(formData: FormData): Promise<void> {
  const uid = await requireUid();
  const style = readStyle(formData.get("style"));
  if (!style) return;
  const profile = await getCoachProfile(uid);
  if (!profile.coachId || profile.style === style) return;
  await saveCoachProfile(uid, { style });
  revalidatePath("/app/settings");
  revalidatePath("/app/ai-coach", "layout");
}
