import { cookies } from "next/headers";

import { AppPage } from "@/components/layout/AppPage";
import { THEME_COOKIE, readTheme } from "@/lib/theme";

import {
  IdentityPlaceholder,
  SETTINGS_COLUMN,
  SETTINGS_GROUPS,
  SETTINGS_NOW,
  SettingsAccount,
  SettingsAppearance,
  SettingsHeader,
  SettingsUpcoming,
} from "./settings-screen";

/*
 * Settings while the session is read: the page itself, with only the signed-in identity held.
 *
 * Settings is the same page for every trader, so there is no state to choose between: its
 * heading, its Account section (whose one row — who is signed in, and the way out — is the
 * only thing that depends on the session), its Appearance control set from the theme cookie
 * the page itself starts from, and the list of what is still to come. It reads that cookie and
 * nothing else: no session, no database.
 */
export default async function Loading() {
  const theme = readTheme((await cookies()).get(THEME_COOKIE)?.value);
  return (
    <AppPage>
      <div data-route-loading="Settings" className={SETTINGS_COLUMN}>
        <span role="status" aria-live="polite" className="sr-only">Loading Settings…</span>
        <SettingsHeader />
        <div className={SETTINGS_GROUPS}>
          <div className={SETTINGS_NOW}>
            <SettingsAccount>
              <IdentityPlaceholder />
            </SettingsAccount>
            <SettingsAppearance theme={theme} />
          </div>
          <SettingsUpcoming />
        </div>
      </div>
    </AppPage>
  );
}
