"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { Logo } from "@/components/brand/Logo";
import { SidebarUser } from "@/components/layout/SidebarUser";
import { APP_NAV, isActiveRoute } from "@/lib/navigation";
import { cn } from "@/lib/cn";

/**
 * The desktop rail. Deliberately quiet: no counts, no badges, no section groups.
 * Emerald appears exactly once here — on the active item.
 */
export function Sidebar({
  userName,
  userEmail,
}: {
  userName: string | null;
  userEmail: string | null;
}) {
  const pathname = usePathname();

  return (
    <aside className="border-line bg-bg hidden w-64 shrink-0 flex-col border-r lg:flex">
      <div className="px-7 pt-8 pb-10">
        <Link href="/app" aria-label="Vertsai home">
          <Logo variant="horizontal" className="h-7 w-auto" priority />
        </Link>
      </div>

      <nav aria-label="Sections" className="flex-1 px-4">
        <ul className="space-y-0.5">
          {APP_NAV.map((item) => {
            const active = isActiveRoute(pathname, item.href);
            const Icon = item.icon;

            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "group relative flex items-center gap-3 rounded-lg px-3 py-2.5 text-small transition-colors duration-150 ease-out-soft",
                    active
                      ? "bg-surface text-text"
                      : "text-muted hover:text-text",
                  )}
                >
                  <Icon
                    className={cn(
                      "size-[18px] shrink-0 transition-colors duration-150",
                      active ? "text-accent" : "text-faint group-hover:text-muted",
                    )}
                    strokeWidth={1.5}
                    aria-hidden="true"
                  />
                  {item.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      <SidebarUser name={userName} email={userEmail} />
    </aside>
  );
}
