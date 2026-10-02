"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { LogOut } from "lucide-react";

import { signOutEverywhereOnThisDevice } from "@/lib/auth/client";
import { cn } from "@/lib/cn";

/**
 * Who is signed in, and signing out, as a row in Settings.
 *
 * This lived at the foot of the sidebar and the mobile drawer. Both now end on Settings, so
 * the account block moved inside it. It is still the one sign-out in the app: the same
 * session DELETE, Firebase sign-out and return to /login, only placed differently.
 */
export function SidebarUser({ name, email }: { name: string | null; email: string | null }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  const label = name?.trim() || email || "Signed in";
  const initials = (name?.trim() || email || "?")
    .split(/[\s@.]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("");

  async function handleSignOut() {
    if (pending) return;
    setPending(true);
    setFailed(false);
    try {
      await signOutEverywhereOnThisDevice();
      router.replace("/login");
      router.refresh();
    } catch {
      setPending(false);
      setFailed(true);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-4">
      <div className="flex min-w-0 flex-1 basis-56 items-center gap-3">
        <span
          aria-hidden="true"
          className="border-line bg-surface text-muted flex size-10 shrink-0 items-center justify-center rounded-full border text-[12px] font-medium"
        >
          {initials}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate">{label}</span>
          {name && email ? <span className="text-muted block truncate text-small">{email}</span> : null}
        </span>
      </div>

      <button
        type="button"
        onClick={handleSignOut}
        disabled={pending}
        aria-busy={pending}
        className={cn(
          "border-line-strong text-text hover:bg-surface-raised inline-flex h-11 shrink-0 cursor-pointer items-center gap-2 rounded-full border px-5 text-small transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed",
          pending && "opacity-50",
        )}
      >
        <LogOut className="text-muted size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
        {pending ? "Signing out…" : "Sign out"}
      </button>

      {failed ? (
        <p role="alert" className="text-text basis-full text-small">
          Could not sign out. Check your connection and try again.
        </p>
      ) : null}
    </div>
  );
}
