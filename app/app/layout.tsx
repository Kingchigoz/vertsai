import { redirect } from "next/navigation";

import { Sidebar } from "@/components/layout/Sidebar";
import { MobileNav } from "@/components/layout/MobileNav";
import { SessionSync } from "@/components/auth/SessionSync";
import { getSessionUser } from "@/lib/auth/session";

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

  return (
    <div className="flex min-h-screen flex-col lg:flex-row">
      <SessionSync />
      <Sidebar userName={user.name} userEmail={user.email} />
      <div className="flex min-w-0 flex-1 flex-col">
        <MobileNav userName={user.name} userEmail={user.email} />
        <main className="flex-1 px-5 pb-24 sm:px-10">{children}</main>
      </div>
    </div>
  );
}
