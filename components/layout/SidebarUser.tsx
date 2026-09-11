"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { LogOut } from "lucide-react";

import { signOutEverywhereOnThisDevice } from "@/lib/auth/client";
import { cn } from "@/lib/cn";

/**
 * Identity and sign-out, in the sidebar footer where the tagline used to sit.
 *
 * Deliberately not a new top bar: the shell had no room reserved for one, and adding
 * chrome was not part of this milestone.
 */
export function SidebarUser({
  name,
  email,
}: {
  name: string | null;
  email: string | null;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);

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
    try {
      await signOutEverywhereOnThisDevice();
      router.replace("/login");
      router.refresh();
    } catch {
      setPending(false);
    }
  }

  return (
    <div className="border-line border-t px-4 py-4">
      <div className="flex items-center gap-3 px-3 py-2">
        <span
          aria-hidden="true"
          className="border-line bg-surface text-muted flex size-8 shrink-0 items-center justify-center rounded-full border text-[11px] font-medium"
        >
          {initials}
        </span>
        <span className="min-w-0 flex-1">
          <span className="text-small block truncate">{label}</span>
          {name && email ? (
            <span className="text-faint block truncate text-xs">{email}</span>
          ) : null}
        </span>
      </div>

      <button
        type="button"
        onClick={handleSignOut}
        disabled={pending}
        className={cn(
          "text-muted hover:text-text mt-1 flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-small transition-colors duration-150",
          pending && "opacity-50",
        )}
      >
        <LogOut className="text-faint size-[18px] shrink-0" strokeWidth={1.5} aria-hidden="true" />
        {pending ? "Signing out…" : "Sign out"}
      </button>
    </div>
  );
}
