import { cookies } from "next/headers";

import { AppPage } from "@/components/layout/AppPage";
import { SidebarUser } from "@/components/layout/SidebarUser";
import { getSessionUser } from "@/lib/auth/session";
import { getThemePreference } from "@/lib/firestore/preferences";
import { THEME_COOKIE, readTheme, resolveTheme } from "@/lib/theme";

import {
  SETTINGS_COLUMN,
  SETTINGS_GROUPS,
  SETTINGS_NOW,
  SettingsAccount,
  SettingsAppearance,
  SettingsHeader,
  SettingsUpcoming,
} from "./settings-screen";

export const metadata = { title: "Settings" };

/**
 * Settings: who is signed in, how Vertsai looks, and what is still to come.
 *
 * The sections are shared with the loading screen (settings-screen), which draws this same
 * page with only the signed-in identity held, so arriving here replaces that one row and
 * nothing else. The theme is resolved by the shell's own precedence: the cookie, then the
 * stored preference for a browser that has never been told.
 */
export default async function SettingsPage() {
  const user = await getSessionUser();
  const cookieTheme = (await cookies()).get(THEME_COOKIE)?.value;
  const theme = resolveTheme(
    cookieTheme,
    readTheme(cookieTheme) || !user ? null : await getThemePreference(user.uid),
  );

  return (
    <AppPage>
      <div className={SETTINGS_COLUMN}>
        <SettingsHeader />

        <div className={SETTINGS_GROUPS}>
          <div className={SETTINGS_NOW}>
            {user ? (
              <SettingsAccount>
                <SidebarUser name={user.name} email={user.email} />
              </SettingsAccount>
            ) : null}

            <SettingsAppearance theme={theme} />
          </div>

          <SettingsUpcoming />
        </div>
      </div>
    </AppPage>
  );
}
