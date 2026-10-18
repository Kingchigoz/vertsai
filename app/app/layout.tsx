import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { Sidebar } from "@/components/layout/Sidebar";
import { MobileNav } from "@/components/layout/MobileNav";
import { SessionSync } from "@/components/auth/SessionSync";
import { FirstRunProvider } from "@/components/app/FirstRunMotion";
import { RouteFreshness } from "@/components/app/RouteFreshness";
import { PaidAccessGate } from "@/components/app/trial/PaidAccessGate";
import { TrialEnded } from "@/components/app/trial/TrialNotices";
import { TransitionStyles } from "@/components/app/TransitionStyles";
import { AskSophiaButton } from "@/components/app/support/AskSophiaButton";
import { getRequestSessionUser } from "@/lib/auth/session";
import { getBillingState } from "@/lib/billing/access";
import { readEndedScreen } from "@/lib/billing/trial-note-store";
import { DAY_MS, TRIAL_DAYS } from "@/lib/billing/entitlement";
import type { CoachId } from "@/lib/coach";
import { getCoachProfile } from "@/lib/firestore/coach";
import { getThemePreference } from "@/lib/firestore/preferences";
import { THEME_COOKIE, readTheme, resolveTheme } from "@/lib/theme";
import { FIRST_RUN_COOKIE, parseFirstRunPlayed } from "@/lib/first-run";

/**
 * The private application shell, and the authoritative authentication gate.
 *
 * This is a server component, so an unauthenticated request is redirected before any
 * shell markup is rendered or sent. Nothing leaks to the browser and there is no
 * loading flash to suppress — which is why there is no client-side AuthGuard here.
 *
 * proxy.ts performs a cheap cookie-presence check first; a forged or expired cookie
 * gets past that and is rejected here.
 */
export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await getRequestSessionUser();

  if (!user) {
    // Absent, expired, malformed, tampered with, or revoked.
    //
    // The stale cookie is deliberately NOT cleared here: a Server Component may not
    // modify cookies — only Server Actions and Route Handlers can — and calling
    // cookies().set() during render throws. Leaving it costs nothing, because it
    // grants nothing: the proxy waves the request through on cookie presence alone
    // and this check rejects it every time. Signing in overwrites it; signing out
    // clears it through the route handler.
    redirect("/login");
  }

  /*
   * The theme, resolved once for the whole signed-in surface.
   *
   * The cookie decides, because it is what <html> was already stamped with in the root
   * layout and the two must agree. The stored preference is the fallback for a browser that
   * has never been told — a second machine, or a cleared cookie jar — so the account's
   * choice is honoured there too rather than silently becoming the default.
   */
  const jar = await cookies();
  const cookieTheme = jar.get(THEME_COOKIE)?.value;
  const theme = resolveTheme(
    cookieTheme,
    readTheme(cookieTheme) ? null : await getThemePreference(user.uid),
  );

  /*
   * Billing (lib/billing; nothing is read while it is switched off). A trader whose trial or
   * subscription has ended sees the trial-ended screen instead of the page (PaidAccessGate),
   * except in Settings; while the trial runs, today's reminder sits above the page. Every paid
   * server action also refuses on its own, so this screen is the interface, not the lock.
   */
  const billing = await getBillingState(user.uid);
  const access = billing.access;
  const locked = !access.hasPaidAccess;
  /* An ended trial or subscription: the trader's own week, findings and coach note, read once here. */
  const screen = access.kind === "expired" ? await readEndedScreen(user.uid, user.name, access.reason, access.trialEndsAtMs) : null;
  const profile = billing.notice === "day6" && !screen ? await getCoachProfile(user.uid) : null;
  const coachId: CoachId = screen?.coachId ?? profile?.coachId ?? "female";
  const written = screen?.stored?.status === "ready" && screen.stored.text ? [screen.stored.text] : [];
  const ended =
    access.kind === "expired" && screen ? (
      <TrialEnded
        coachId={coachId}
        traderName={screen.firstName}
        note={written}
        requestNote={access.reason === "trial_ended" && !screen.stored && screen.facts !== null}
        week={screen.week}
        findings={screen.findings}
        reason={access.reason}
        billingHref="/app/settings#billing"
      />
    ) : null;
  const lock = access.kind === "expired" && screen ? { coachId, reason: access.reason, kept: screen.kept } : null;
  const notice =
    access.kind === "trial" && billing.notice ? { kind: billing.notice, startMs: access.trialEndsAtMs - TRIAL_DAYS * DAY_MS, coachId } : null;

  /* Empty-screen examples already watched this visit are drawn finished (components/app/FirstRunMotion). */
  const firstRunPlayed = parseFirstRunPlayed(jar.get(FIRST_RUN_COOKIE)?.value);

  /*
   * data-environment is what makes the signed-in product one place.
   *
   * It re-points the theme's own token names — ground, surfaces, hairlines, the two greys —
   * at the deeper values the approved Account design is drawn in, for everything inside the
   * shell and nothing outside it. Marketing, the login screen and the error pages keep the
   * lighter system, which is what they were designed against.
   *
   * It is declared here rather than page by page so a route added tomorrow is in the same
   * environment without being told: a page styled bg-surface or border-line is already
   * correct, and no page needs a colour of its own. Lifting it off this one element is also
   * the whole of the way back, which is what makes a direction this broad safe to take.
   */
  return (
    <div
      data-environment="depth"
      data-theme={theme}
      className="bg-bg flex min-h-screen flex-col lg:flex-row"
    >
      <TransitionStyles />
      <SessionSync />
      <RouteFreshness />
      <Sidebar theme={theme} />
      <div className="flex min-w-0 flex-1 flex-col">
        <MobileNav />
        <main className="flex-1 px-5 pb-24 sm:px-10">
          <FirstRunProvider played={firstRunPlayed}>
            <PaidAccessGate locked={locked} ended={ended} lock={lock} notice={notice}>
              {children}
            </PaidAccessGate>
          </FirstRunProvider>
        </main>
      </div>
      {/* SUP-001: the Ask Sophia support button, signed-in shell only. */}
      <AskSophiaButton />
    </div>
  );
}
