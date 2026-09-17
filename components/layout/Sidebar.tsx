"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import Image from "next/image";
import { Logo } from "@/components/brand/Logo";
import { SidebarUser } from "@/components/layout/SidebarUser";
import { NAV_GROUPS, navInGroup, isActiveRoute } from "@/lib/navigation";
import { cn } from "@/lib/cn";

/**
 * The desktop rail.
 *
 * ─── Why it is sticky and exactly one viewport tall ───────────────────────────────
 *
 * The shell is a flex row, so by default this column was stretched to the height of the
 * page beside it — and every authenticated page is a different height. A long Trades table
 * made the rail three thousand pixels tall: the artwork stretched with it, the account
 * block sat at the bottom of that column far below the fold, and the whole lower half of
 * the rail moved every time you changed route. Only the active link was supposed to move.
 *
 * `h-dvh` fixes the height to the viewport and `self-start` stops the row stretching it
 * back; `sticky top-0` keeps it in place while the page scrolls underneath. The page can
 * now be any length at all and the rail is geometrically identical on every route.
 *
 * Document scrolling is deliberately left alone. Moving the scroll to an inner container
 * would also have worked, but it would have made that container a clipping context for
 * every popover inside it and taken over scroll restoration from the browser — a lot of
 * blast radius for a column that only needed to stop being stretched.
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
    <aside className="border-line bg-bg sticky top-0 hidden h-dvh w-64 shrink-0 flex-col self-start overflow-hidden border-r lg:flex">
      {/* A single emerald breath at the top of the rail, at the edge of visibility. */}
      <div
        aria-hidden="true"
        className="from-accent/8 pointer-events-none absolute inset-x-0 top-0 h-64 bg-linear-to-b to-transparent"
      />

      <div className="relative z-10 shrink-0 px-7 pt-8 pb-9">
        <Link href="/app" aria-label="Vertsai home">
          <Logo variant="horizontal" className="h-7 w-auto" priority />
        </Link>
        <p className="label text-faint mt-4 leading-[1.6]">
          Discipline today.
          <br />A better tomorrow.
        </p>
      </div>

      <nav aria-label="Sections" className="relative z-10 min-h-0 flex-auto overflow-y-auto px-4 pb-2">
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

      {/*
       * ─── The earth ─────────────────────────────────────────────────────────────────
       *
       * A major part of the rail, not a texture on it. The lit limb crosses the full width
       * with the terrain and the city lights legible beneath it, and the rail simply becomes
       * the planet towards its foot — no card, no border, no rounded corner, nothing marking
       * where an image begins.
       *
       * ─── Why it has a fixed height ────────────────────────────────────────────────
       *
       * It sits in the column between the navigation and the footer with a height of its
       * own, and the navigation above it absorbs whatever slack there is.
       *
       * The two of them also share any shortfall. The nav is sized from its own content
       * rather than from nothing, so on a window too short for both, the artwork gives way
       * first and the links stay reachable — instead of the band holding its full height
       * while three sections disappear below the fold. On a window with room to spare the
       * band is exactly its stated height and the nav takes the remainder, so the picture is
       * the same on every route at a given size. Sized by leftover
       * space instead, it would be a different band on every screen — and while the rail was
       * being stretched by the page, a different band on every *route*, which is precisely
       * how it came to move about. A fixed band and a viewport-height rail mean its crop,
       * its scale and its horizon are a function of the window and nothing else.
       *
       * ─── Why there is no blend mode ───────────────────────────────────────────────
       *
       * There was one, guarding against a photograph's sky reading as a darker rectangle.
       * Measuring settled it: the plate's sky is rgb(9,20,22) against a rail of rgb(13,21,25)
       * — four levels, which nobody can see. The sky already is this colour, so the image is
       * simply drawn, and the one thing here that depended on how a browser resolves blending
       * inside a stacking context is gone. No blend, no opacity, no height query: every
       * mechanism that could hide it has been removed, because one of them silently did.
       *
       * ─── Where the offset comes from ─────────────────────────────────────────────
       *
       * It is measured, not eyeballed, and getting it wrong is what made the artwork vanish
       * once already. At three times the rail's width the plate is drawn at 0.512 scale, and
       * its lit limb sits at source row 526. Pulled up by 182px that lands 87px down this
       * band — about a third of the way, and comfortably below the point where the fade above
       * reaches full opacity. Pulled up by 269px, as it was, the limb landed exactly *inside*
       * that fade: the only bright thing in the picture was erased, and everything left was
       * the night side, seven levels out of 255 above this rail's own background. Technically
       * rendering, visibly nothing.
       *
       * So the band shows, top to bottom: deep space fading in (which blends perfectly,
       * being already this colour), then the limb, then terrain and city lights.
       */}
      <div data-rail-zone="world" className="relative h-64 shrink overflow-hidden [mask-image:linear-gradient(to_bottom,transparent_0%,#000_22%,#000_100%)]">
        <Image
          src="/brand/earth.png"
          alt=""
          width={1536}
          height={1024}
          sizes="800px"
          priority
          aria-hidden="true"
          className="pointer-events-none absolute left-0 w-[307%] max-w-none"
          style={{ top: "-182px" }}
        />
      </div>

      <p className="text-faint relative z-10 shrink-0 px-7 py-7 text-xs leading-relaxed">
        Develop the trader behind the trade.
      </p>

      <div className="relative z-10">
        <SidebarUser name={userName} email={userEmail} />
      </div>
    </aside>
  );
}
