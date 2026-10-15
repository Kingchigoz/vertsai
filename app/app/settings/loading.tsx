import { cookies } from "next/headers";

import { BillingPanelPlaceholder } from "@/components/app/trial/BillingScreen";
import { AppPage } from "@/components/layout/AppPage";
import { billingEnabled } from "@/lib/billing/enabled";
import { THEME_COOKIE, readTheme } from "@/lib/theme";

import {
  IdentityPlaceholder,
  SETTINGS_COLUMN,
  SETTINGS_GROUPS,
  SETTINGS_MORE,
  SETTINGS_NOW,
  SettingsAccount,
  SettingsAppearance,
  SettingsBilling,
  SettingsCoach,
  SettingsHeader,
  SettingsHelp,
} from "./settings-screen";

/*
 * Settings while the session is read: the page itself, with only the signed-in identity and
 * the coach held (each a placeholder of its own shape). It reads the theme cookie the page
 * starts from and nothing else: no session, no database.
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
            {/* Billing's box when billing is on (configuration, not a read), so Appearance does not move when the page arrives. */}
            {billingEnabled() ? (
              <SettingsBilling>
                <BillingPanelPlaceholder />
              </SettingsBilling>
            ) : null}
            <SettingsAppearance theme={theme} />
          </div>
          <div className={SETTINGS_MORE}>
            <SettingsCoach coach={undefined} style={null} />
            <SettingsHelp />
          </div>
        </div>
      </div>
    </AppPage>
  );
}
