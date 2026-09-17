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
       * ─── The mountain ──────────────────────────────────────────────────────────────
       *
       * The lower half of the rail, not a picture sitting in it.
       *
       * It used to be a band in the column, which is why the rail read as four stacked
       * sections — navigation, then an image, then a dark strip with a line of copy, then a
       * bordered account block. The reference has none of those seams: the photograph simply
       * continues to the bottom edge, darkening as it goes, and the words and the controls
       * sit on top of it.
       *
       * So this is out of the flow entirely. It fills the space the navigation does not use
       * and then keeps going, past the brand lettering and the account block, to the rail's
       * own floor and a little beyond — that is what the negative bottom is for, and why it
       * overshoots rather than being measured: the rail clips its own overflow, so a value
       * past the floor costs nothing, while one short of it leaves the account block sitting
       * on bare ground with the photograph ending in a line above it. Being absolute, it
       * also cannot push anything: the navigation's height is its own, and nothing below
       * moves because of it. It begins exactly where the navigation ends, because it is
       * positioned inside the gap rather than at a guessed offset.
       *
       * How much room that gap leaves is a property of the window, not of this file. With
       * eight sections and an account group the rail is nearly full at laptop height, so the
       * picture is mostly the region behind the lettering and the account block; on a taller
       * screen the same crop opens upward and more of the peak comes in. That is why it is
       * anchored near its foot — the hillside is the part that has to be there at every
       * height, because it is what the words are read against.
       *
       * ─── Covered, then pushed in, from the foot ──────────────────────────────────
       *
       * Covering the slot exactly was the obvious thing and it was wrong. Fitted to the gap
       * the whole plate lands in it at once, and the gap is short — so the sunrise, the
       * brightest part of the picture, arrives directly behind the lettering. The words went
       * illegible over lit cloud, and the reference does the opposite: its type is read
       * against dark hillside with the lit peak above it.
       *
       * Sizing the plate off the rail's width instead fixed that and broke something else:
       * a picture with a height of its own is right for one window and wrong for every other
       * one. It was a little taller than the gap on a laptop and shorter than it on a large
       * display, where the rail ran out of picture and the sky began at a line partway down.
       *
       * So it covers — which is the only rule that holds at every height — and is then
       * pushed in by half from its foot. Cover guarantees the gap is always full, and the
       * scale decides how much of the plate that means: the foot stays put and the top is
       * what is given up, so the ground under the lettering is dark whatever the window
       * does, and more of the peak comes back as the rail grows.
       *
       * ─── The sky has to be faded, not clamped ────────────────────────────────────
       *
       * The previous plate opened on deep space, which was already this rail's colour, so
       * its join could be clamped to the ground exactly and needed no fade. A sunrise has no
       * such luxury: the top of this picture is lit, twenty to forty levels above the rail,
       * and any hard stop across it reads as the edge of a photograph.
       *
       * The fade belongs to this window, not to the image inside it. Put on the image it
       * measured from the image's own top edge — which, now that the plate is drawn taller
       * than the slot, is above the visible area and clipped away, so the fade ran entirely
       * off-screen and left exactly the hard line it was there to prevent. On the window it
       * measures from where the picture actually starts, which is the edge a person sees.
       */}
      <div className="relative z-0 min-h-0 flex-1">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 -bottom-72 top-0 overflow-hidden"
        >
          <Image
            src="/brand/mountain.png"
            alt=""
            fill
            sizes="420px"
            priority
            className="origin-bottom scale-150 object-cover object-bottom"
          />

          {/*
           * The sky, brought up out of the rail.
           *
           * Painted rather than masked. A mask on this window should have done the same job
           * in one declaration, and measured against the render it did not ramp the way its
           * own gradient reads — the picture arrived at a step instead of a fade. A gradient
           * in the rail's colour is the technique already holding the foot of this artwork,
           * it composites the same way every time, and it can be measured. Predictability
           * wins over elegance on the one edge in this rail that has to be invisible.
           */}
          <div className="from-rail via-rail/70 absolute inset-x-0 top-0 h-40 bg-linear-to-b to-transparent" />

          {/*
           * Ground under the words.
           *
           * The lettering and the account block both sit on this picture, and the hillside
           * behind them is lit in places. Heavy at the floor where the account name and
           * sign-out control are, thinning upward so the trees behind the lettering are
           * still plainly there rather than blacked out — the reference lets its terrain
           * show through the type, and darkening the photograph until a grey worked would
           * mean losing the thing we just put in.
           */}
          <div className="from-rail via-rail/45 absolute inset-x-0 bottom-0 h-44 bg-linear-to-t to-transparent" />
        </div>
      </div>

      {/*
       * ─── The brand lettering ───────────────────────────────────────────────────────
       *
       * Set on the artwork rather than under it, and lit rather than dimmed. The faint grey
       * this replaced is right on flat ground and wrong over a photograph — it measured
       * below the 4.5:1 this product holds itself to once there was terrain behind it.
       *
       * Written in sentence case and uppercased by the stylesheet, so a screen reader is
       * given words rather than four shouted acronyms, and the line breaks are authored
       * because they are the composition: four lines, two thoughts, the second pair
       * answering the first.
       *
       * ─── Why it stands down on a short window ──────────────────────────────────────
       *
       * This rail is close to full: the mark, eight sections, an account group, these four
       * lines and the account block come to 751px, measured rather than estimated. Below
       * that the flexible gap above the lettering is already at nothing, so the next pixel
       * comes out of the account name and the sign-out control, which the rail's own
       * clipping then hides — the words would arrive and the controls would leave, silently.
       *
       * So the number in the query is that measurement plus a few pixels for the fact that
       * type does not render identically everywhere. It is not a guess at what a laptop is,
       * and it is deliberately not a screen size: a display 768 pixels tall hands the page
       * somewhere between about 650 and 768 depending on whether the browser is showing its
       * own chrome, and only the page's own height can say whether this fits. Where it does,
       * the lettering is there; where it does not, it is the thing that goes.
       *
       * So below the height where both fit, the lettering is the thing that goes. It is the
       * decoration and they are the function, and that is not a close call. The photograph
       * stays either way, because it costs no layout height at all; only the words wait for
       * a window that has room for them. Hiding is deliberate rather than shrinking: at the
       * sizes that would have fitted, the type was too small to be read and too small to be
       * the statement it is.
       */}
      <div className="relative z-10 shrink-0 px-7 pt-3 pb-2 [@media(max-height:759px)]:hidden">
        <p className="text-accent-light text-[1rem] leading-[1.42] font-semibold tracking-[0.1em] uppercase [text-shadow:0_0_20px_color-mix(in_oklab,var(--color-accent)_40%,transparent)]">
          Same
          <br />
          Discipline
          <br />A brighter
          <br />
          Tomorrow.
        </p>
        <BrandStroke />
      </div>

      <div className="relative z-10">
        <SidebarUser name={userName} email={userEmail} bordered={false} />
      </div>
    </aside>
  );
}

/**
 * The brand's underline stroke.
 *
 * Two tapering sweeps, the mark that sits beneath the hand-lettering throughout Vertsai's
 * artwork and beneath this lettering in the reference. Drawn rather than imported because
 * it is two curves, and an image of two curves would not take the accent colour.
 */
function BrandStroke() {
  return (
    <svg
      viewBox="0 0 120 18"
      className="text-accent mt-2 ml-3 h-3.5 w-[4.75rem]"
      aria-hidden="true"
      fill="none"
    >
      <path d="M2 11C26 4 74 2 114 5" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" />
      <path
        d="M16 16C38 11 76 10 104 12"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
        opacity="0.75"
      />
    </svg>
  );
}
