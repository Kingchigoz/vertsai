import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { Sidebar } from "@/components/layout/Sidebar";
import { MobileNav } from "@/components/layout/MobileNav";
import { SessionSync } from "@/components/auth/SessionSync";
import { getSessionUser } from "@/lib/auth/session";
import { getThemePreference } from "@/lib/firestore/preferences";
import { THEME_COOKIE, readTheme, resolveTheme } from "@/lib/theme";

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
  const user = await getSessionUser();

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
  const cookieTheme = (await cookies()).get(THEME_COOKIE)?.value;
  const theme = resolveTheme(
    cookieTheme,
    readTheme(cookieTheme) ? null : await getThemePreference(user.uid),
  );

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
      <SessionSync />
      <Sidebar userName={user.name} userEmail={user.email} theme={theme} />
      <div className="flex min-w-0 flex-1 flex-col">
        <MobileNav userName={user.name} userEmail={user.email} />
        <main className="flex-1 px-5 pb-24 sm:px-10">{children}</main>
      </div>
    </div>
  );
}
