"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { Logo } from "@/components/brand/Logo";
import { SidebarUser } from "@/components/layout/SidebarUser";
import { NAV_GROUPS, navInGroup, isActiveRoute } from "@/lib/navigation";
import { cn } from "@/lib/cn";

/**
 * The desktop rail.
 *
 * Still quiet — no counts, no badges — but no longer a flat list of eight equal links.
 * The brand line sits under the mark, the seven product sections are separated from
 * the account block, and the active item carries a short emerald marker on the rail's
 * edge rather than relying on a filled pill alone. A rail is looked at all day, so it
 * should be legible at a glance and silent the rest of the time.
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
    <aside className="border-line bg-bg relative hidden w-64 shrink-0 flex-col border-r lg:flex">
      {/* A single emerald breath at the top of the rail, at the edge of visibility. */}
      <div
        aria-hidden="true"
        className="from-accent/8 pointer-events-none absolute inset-x-0 top-0 h-64 bg-linear-to-b to-transparent"
      />

      <div className="relative px-7 pt-8 pb-9">
        <Link href="/app" aria-label="Vertsai home">
          <Logo variant="horizontal" className="h-7 w-auto" priority />
        </Link>
        <p className="label text-faint mt-4 leading-[1.6]">
          Discipline today.
          <br />A better tomorrow.
        </p>
      </div>

      <nav aria-label="Sections" className="relative flex-1 px-4">
        {NAV_GROUPS.map((group) => (
          <div key={group.id} className={cn(group.label && "mt-8")}>
            {group.label ? (
              <p className="label text-faint px-3 pb-3">{group.label}</p>
            ) : null}

            <ul className="space-y-0.5">
              {navInGroup(group.id).map((item) => {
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
                          : "text-muted hover:bg-surface/50 hover:text-text",
                      )}
                    >
                      {/* The marker on the rail's own edge. */}
                      <span
                        aria-hidden="true"
                        className={cn(
                          "bg-accent absolute top-1/2 -left-4 h-5 w-[3px] -translate-y-1/2 rounded-r-full transition-opacity duration-150",
                          active ? "opacity-100" : "opacity-0",
                        )}
                      />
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
          </div>
        ))}
      </nav>

      <p className="text-faint relative px-7 py-8 text-xs leading-relaxed">
        Develop the trader behind the trade.
      </p>

      <div className="relative">
        <SidebarUser name={userName} email={userEmail} />
      </div>
    </aside>
  );
}
