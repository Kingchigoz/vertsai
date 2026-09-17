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
    <aside className="border-line bg-rail sticky top-0 hidden h-dvh w-64 shrink-0 flex-col self-start overflow-hidden border-r lg:flex">
      {/*
       * A single emerald breath at the top of the rail, at the edge of visibility.
       *
       * It was heavier, and heavy enough to read as a different region: the green channel
       * ran sixteen levels above the ground before it faded out, so the half of the rail
       * behind the navigation looked like a lighter panel sitting on top of the half with
       * the planet in it. Softened and drawn out over a longer run, it reads as what it is —
       * a tint on one continuous surface rather than a boundary across it.
       */}
      <div
        aria-hidden="true"
        className="from-accent/4 pointer-events-none absolute inset-x-0 top-0 h-96 bg-linear-to-b to-transparent"
      />

      <div className="relative z-10 shrink-0 px-7 pt-6 pb-5">
        <Link href="/app" aria-label="Vertsai home">
          <Logo variant="horizontal" className="h-7 w-auto" priority />
        </Link>
        <p className="label text-faint mt-3 leading-[1.6]">
          Discipline today.
          <br />A better tomorrow.
        </p>
      </div>

      <nav aria-label="Sections" className="relative z-10 shrink-0 px-4">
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
                          ? "bg-selected text-text"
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
       * The lower half of the rail, not a picture sitting in it.
       *
       * It used to be a band in the column, which is why the rail read as four stacked
       * sections — navigation, then an image, then a dark strip with a line of copy, then a
       * bordered account block. The reference has none of those seams: its planet simply
       * continues to the bottom edge, darkening as it goes, and the words and the controls
       * sit on top of it.
       *
       * So this is out of the flow entirely. It fills the space the navigation does not use
       * and then keeps going, past the brand line and the account block, to the rail's own
       * floor — that is what the negative bottom is for. Being absolute, it also cannot push
       * anything: the navigation's height is its own, and nothing below moves because of it.
       *
       * It begins exactly where the navigation ends, because it is positioned inside the gap
       * rather than at a guessed offset, and it needs no fade to get there: the top of the
       * crop is deep space, already this rail's colour, so there is nothing to blend.
       *
       * ─── What actually makes it read as a planet ─────────────────────────────────
       *
       * Not brightness. Measured against the reference, an earlier attempt here was the
       * brighter of the two and still looked like nothing. What reads is the lit rim — one
       * sharp arc against black — and every version that hid it hid the planet, whether the
       * thing doing the hiding was a fade, a scrim or a crop.
       *
       * So the rim gets the only part of this rail with no type over it, untouched by both.
       * Below it the terrain runs behind the brand line, and the plate's own night side —
       * which is genuinely dark, not darkened — is what the account block sits on. That is
       * the reference's trick: the planet supplies its own ground for the footer.
       *
       * The scale is what puts that night side on screen. Drawn larger, the visible strip
       * held only sky and the lit limb — and the limb landed directly behind the brand line,
       * which is the brightest thing in the picture sitting under the one piece of small
       * type. Pulled back, the whole tonal range fits the strip instead: sky at the top, the
       * limb just under the navigation, then terrain darkening into night exactly where the
       * account block is.
       */}
      <div className="relative z-0 min-h-0 flex-1">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 -bottom-44 top-0 overflow-hidden"
        >
          <Image
            src="/brand/earth.png"
            alt=""
            width={1536}
            height={1024}
            sizes="800px"
            priority
            className="absolute bottom-0 left-0 w-[294%] max-w-none"
          />

          {/*
           * The sky, flattened to the rail's own colour.
           *
           * Two passes in the rail's own colour, clamping the sky to it from both sides:
           * `darken` pulls anything brighter down, `lighten` pushes anything darker up, and
           * what is left is exactly the rail. One pass alone leaves a residue — the plate's
           * sky straddles the rail's blue, so darken on its own dragged parts of it two to
           * four levels below the ground and put the edge back. Clamped from both directions
           * the join cannot be seen, by construction rather than by matching two numbers and
           * hoping they stay matched.
           *
           * It is also masked to the join itself. Applied across the whole plate it lifted
           * the night side as well, and the planet came out hazy — technically seamless and
           * visibly washed. Faded out over the empty sky above the limb, it does its work
           * exactly where the two surfaces meet and has stopped long before it reaches
           * anything with detail in it.
           */}
          <div
            aria-hidden="true"
            className="bg-rail absolute inset-0 mix-blend-darken [mask-image:linear-gradient(to_bottom,#000_0%,#000_14%,transparent_38%)]"
          />
          <div
            aria-hidden="true"
            className="bg-rail absolute inset-0 mix-blend-lighten [mask-image:linear-gradient(to_bottom,#000_0%,#000_14%,transparent_38%)]"
          />

          {/*
           * Just enough ground under the words.
           *
           * The picture is bright enough at this scale that the brand line would otherwise
           * sit on lit terrain, so this is not a formality — it is what makes the small type
           * legible. Heavy at the floor where the account name and sign-out control are,
           * thinning upward so the terrain behind them is still plainly there rather than
           * blacked out.
           */}
          <div className="from-rail via-rail/55 absolute inset-x-0 bottom-0 h-32 bg-linear-to-t to-transparent" />
        </div>
      </div>

      {/*
       * The brand line sits on the artwork, so it is lit rather than dimmed.
       *
       * It used to be the faint grey, which is right on flat ground and wrong here: over the
       * terrain it measured below the 4.5:1 this product holds itself to. Darkening the
       * picture behind it until a grey worked meant blacking out the earth — the reference
       * does the opposite and lets the line go light. This is the same answer.
       */}
      <p className="text-text/85 relative z-10 shrink-0 px-7 pt-5 pb-4 text-xs leading-relaxed">
        Develop the trader behind the trade.
      </p>

      <div className="relative z-10">
        <SidebarUser name={userName} email={userEmail} bordered={false} />
      </div>
    </aside>
  );
}
