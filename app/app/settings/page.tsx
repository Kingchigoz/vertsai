import { cookies } from "next/headers";

import { AppPage } from "@/components/layout/AppPage";
import { SidebarUser } from "@/components/layout/SidebarUser";
import { BillingPanel, type BillingResult, type BillingView } from "@/components/app/trial/BillingScreen";
import { getRequestSessionUser } from "@/lib/auth/session";
import { getBillingState } from "@/lib/billing/access";
import { DAY_MS, TRIAL_DAYS, type Access } from "@/lib/billing/entitlement";
import { STYLES, coachById } from "@/lib/coach";
import { getCoachProfile } from "@/lib/firestore/coach";
import { getDisplayNamePreference, getThemePreference } from "@/lib/firestore/preferences";
import { THEME_COOKIE, readTheme, resolveTheme } from "@/lib/theme";

import { saveDisplayNameAction } from "./actions";
import {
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

export const metadata = { title: "Settings" };

/**
 * Settings: who is signed in and their name, how Vertsai looks, their coach, and help.
 *
 * The sections are shared with the loading screen (settings-screen), which draws this same
 * page with only the identity and the coach held. The theme is resolved by the shell's own
 * precedence: the cookie, then the stored preference for a browser that has never been told.
 */
const billingDate = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/* The billing state as the panel draws it; null while billing is switched off (nothing to show). */
function billingView(access: Access): BillingView | null {
  switch (access.kind) {
    case "open":
      return null;
    case "trial":
      return { kind: "trial", startMs: access.trialEndsAtMs - TRIAL_DAYS * DAY_MS, day: access.day };
    case "subscribed": {
      /* Cancelled: the day it ends (Stripe's cancel_at when given); otherwise the next renewal. */
      const dayMs = access.cancelAtPeriodEnd ? (access.cancelAtMs ?? access.currentPeriodEndMs) : access.currentPeriodEndMs;
      return { kind: "subscribed", renewsOn: dayMs ? billingDate.format(dayMs) : null, cancelAtPeriodEnd: access.cancelAtPeriodEnd };
    }
    case "payment_issue":
      return { kind: "payment_issue", retryOn: null };
    case "expired":
      return { kind: "expired", reason: access.reason };
  }
}

/* What Stripe sent the trader back with (app/api/billing/checkout and portal). */
function billingResult(params: Record<string, string | string[] | undefined>): BillingResult {
  const checkout = params.checkout;
  if (checkout === "success" || checkout === "canceled" || checkout === "error") return checkout;
  if (params.portal === "error") return "portal-error";
  return params.portal === "returned" ? "portal-returned" : null;
}

export default async function SettingsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await getRequestSessionUser();
  const params = await searchParams;
  const cookieTheme = (await cookies()).get(THEME_COOKIE)?.value;
  const [stored, displayName, profile, billing] = user
    ? await Promise.all([
        readTheme(cookieTheme) ? null : getThemePreference(user.uid),
        getDisplayNamePreference(user.uid),
        getCoachProfile(user.uid),
        getBillingState(user.uid),
      ])
    : [null, null, null, null];
  const plan = billing ? billingView(billing.access) : null;
  const theme = resolveTheme(cookieTheme, stored);
  const name = displayName ?? user?.name ?? null;
  const style = STYLES.find((s) => s.id === profile?.style) ?? null;

  return (
    <AppPage>
      <div className={SETTINGS_COLUMN}>
        <SettingsHeader />

        <div className={SETTINGS_GROUPS}>
          <div className={SETTINGS_NOW}>
            {user ? (
              <SettingsAccount>
                <SidebarUser name={name} email={user.email} saveName={saveDisplayNameAction} />
              </SettingsAccount>
            ) : null}

            {plan ? (
              <SettingsBilling>
                <BillingPanel view={plan} result={billingResult(params)} />
              </SettingsBilling>
            ) : null}

            <SettingsAppearance theme={theme} />
          </div>

          <div className={SETTINGS_MORE}>
            <SettingsCoach coach={coachById(profile?.coachId ?? null)} style={style} />
            <SettingsHelp />
          </div>
        </div>
      </div>
    </AppPage>
  );
}
