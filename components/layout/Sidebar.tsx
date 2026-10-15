"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";

import Image from "next/image";
import { Logo } from "@/components/brand/Logo";
import { APP_ARTWORK, ContourArt, SHOW_RAIL_MOTTO } from "@/components/brand/ContourArt";
import { NAV_GROUPS, navHref, navInGroup, isActiveRoute, type NavItem } from "@/lib/navigation";
import { cn } from "@/lib/cn";
import type { Theme } from "@/lib/theme";
import mountainDark from "@/public/brand/mountain.png";
import mountainLight from "@/public/brand/mountain-light.png";

const FIXED_ARTWORK_IS_DIRECT = process.env.NODE_ENV === "development";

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
  theme,
}: {
  /*
   * The one thing this component is told about the theme, and the only thing it could not
   * work out from tokens: which photograph to fetch, and which lockup. Everything else here
   * — ground, hairlines, ink, the plate's correction, whether the fades are painted — is a
   * token that re-points itself, which is why there is no other branch in this file.
   */
  theme: Theme;
}) {
  const pathname = usePathname();
  const mountain = theme === "light" ? mountainLight : mountainDark;
  const mountainSource = FIXED_ARTWORK_IS_DIRECT
    ? theme === "light"
      ? "/brand/mountain-light.png"
      : "/brand/mountain.png"
    : mountain;

  return (
    <aside className="border-line bg-rail sticky top-0 hidden h-dvh w-56 shrink-0 flex-col self-start overflow-hidden border-r lg:flex">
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
        className="from-accent/4 pointer-events-none absolute inset-x-0 top-0 h-96 bg-linear-to-b to-transparent [opacity:var(--rail-wash)]"
      />

      {/*
       * ─── The mountain ──────────────────────────────────────────────────────────────
       *
       * The lower part of the rail, not a picture sitting in it.
       *
       * ─── Its size and place are solved off the reference, not chosen ─────────────
       *
       * Aligning the reference's rail against this plate — searching scale, and both offsets,
       * for the best correlation — puts the picture at 280 by 420 inside a rail 223 wide,
       * its top two fifths of the way down and its foot short of the floor. So: a shade
       * under half the rail's height, four fifths of the plate's width, and a band of the
       * rail's own ground beneath it. Those three numbers are this block.
       *
       * The width is the one that is easy to get wrong, and it is what makes the difference
       * between a ridge in the distance and a photograph of a mountain. A window that runs
       * to the floor is taller, so covering it scales the plate up until only the middle
       * half of its width fits the rail — and the peak fills the frame. Held to the
       * reference's proportions the same plate shows four fifths of its width, and the
       * mountain sits back where it belongs.
       *
       * It is placed against the rail rather than under the navigation because the picture's
       * top is the darkest part of its sky and reads as ground, so where exactly it begins
       * is not visible — what must not happen is the mountain itself arriving at an edge.
       */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-[var(--rail-plate-top)] h-[var(--rail-plate-h)] min-h-[var(--rail-plate-min)] overflow-hidden"
      >
        {/*
         * The plate, carried down to the rail's own weight.
         *
         * Straight, this photograph is a photograph: measured against the reference its
         * darks sat at 41 where the reference's sit at 15, and a quarter of the lower rail
         * was brighter than 100 against the reference's eleventh. It read as a bright
         * rectangle of mountain rather than as a mountain coming through a dark rail.
         *
         * ─── Why these three functions and not an SVG filter ─────────────────────────
         *
         * The curve this wants is a gamma, and CSS has no gamma, so this was an SVG filter
         * referenced by id. It produced the right picture and it is the wrong mechanism: a
         * filter reference that fails to resolve does not fall back, it stops the element
         * being rendered at all. That is a single point at which the artwork vanishes while
         * the DOM still says everything is fine — every rect right, the image loaded, the
         * filter string still reading url(#...) — which is exactly the failure that cannot
         * be seen from here and was reported from a real browser.
         *
         * So it is brightness and contrast instead, fitted to the same curve at the two
         * points that matter, with saturation doing what it did before. The picture is a
         * hair different and the difference is not visible; what is different is that no
         * value here can hide it. If any of them were dropped the mountain would come out
         * slightly brighter, which is a flaw someone can see and report, rather than an
         * absence that looks like a layout bug.
         */}
        {APP_ARTWORK !== "mountain" ? (
          /* Kept to the lower part of the window, so the art never reaches the navigation. */
          <div className="absolute inset-x-0 bottom-0 h-[58%]">
            <ContourArt name="rail" />
          </div>
        ) : (
          <Image
            src={mountainSource}
            alt=""
            fill
            sizes="420px"
            priority
            unoptimized={FIXED_ARTWORK_IS_DIRECT}
            className="object-cover object-left-top [filter:var(--rail-plate-filter)]"
          />
        )}

        {/*
         * Ground under the words.
         *
         * The lettering and the account block both sit on this picture. Heavy at the floor
         * where the account name and sign-out control are, thinning upward so the trees
         * behind the lettering are still plainly there rather than blacked out — the
         * reference lets its terrain show through the type.
         */}
        {/*
         * The top edge, dissolved.
         *
         * Without it the picture arrives at a step: measured across the join, the rail goes
         * from its own 13 to 26 in one row, which is exactly the "here begins an image" line
         * the reference does not have. Its sky comes up out of the ground instead. A share of
         * the window rather than a fixed run, so it holds at every rail height, and long
         * enough to cover the whole of the plate's upper sky — which is the part that has to
         * read as rail rather than as weather.
         */}
        <div className="from-rail absolute inset-x-0 top-0 h-[30%] bg-linear-to-b to-transparent [opacity:var(--rail-plate-fade)]" />

        {/*
         * And the foot, for the same reason at the other end.
         */}
        <div className="from-rail via-rail/45 absolute inset-x-0 bottom-0 h-[var(--rail-plate-foot)] bg-linear-to-t to-transparent [opacity:var(--rail-plate-fade)]" />
      </div>

      {/*
       * Where the picture is allowed to start.
       *
       * Measured off the rail's top rather than the picture's, because what it has to clear
       * is the navigation, and the navigation begins at the top. The reference is explicit
       * about this once it is read rather than looked at: across its last three links the
       * rail measures 20 to 23, which is its own ground, and forty pixels below the last one
       * it measures 97. The sky does not glow behind the links; the mountain simply starts
       * under them.
       *
       * So this is flat to where the links end and open by the time the picture proper
       * begins. It also does the blending at the top of the window on a tall screen, where
       * the window starts below this line — one gradient for both, since both are the same
       * thing: the rail deciding where it becomes a photograph.
       */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[31rem] bg-[linear-gradient(to_bottom,var(--color-rail)_0px,var(--color-rail)_var(--rail-clear-to),transparent_var(--rail-clear-end))]"
      />

      <div className="relative z-10 shrink-0 px-7 pt-6 pb-5">
        <Link href="/app" aria-label="Vertsai home">
          <Logo variant="horizontal" theme="follow" className="h-[var(--rail-logo-h)] w-auto" priority />
        </Link>
      </div>

      <nav aria-label="Sections" className="relative z-10 shrink-0 px-4">
        {/*
         * The product sections only. Settings is not drawn here: it closes the rail at its
         * foot (below), and the account's name, email and sign-out live inside Settings.
         */}
        {NAV_GROUPS.filter((group) => group.id === "product").map((group) => (
          <div key={group.id} className={cn(group.label && "mt-8")}>
            {group.label ? (
              <p className="label text-[var(--rail-label-ink)] px-3 pb-3">{group.label}</p>
            ) : null}

            <ul className="space-y-0.5">
              {navInGroup(group.id).map((item) => (
                <li key={item.href}>
                  <RailLink item={item} active={isActiveRoute(pathname, item.href)} />
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>

      {/*
       * The slack. It is what keeps the lettering and the account block at the rail's foot;
       * the artwork no longer lives in here, because where the picture starts is a property
       * of the rail rather than of whatever the navigation happens to leave over.
       */}
      <div className="min-h-0 flex-1" />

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
      {SHOW_RAIL_MOTTO ? (
      <div className="relative z-10 shrink-0 px-7 pt-3 pb-2 [@media(max-height:759px)]:hidden">
        <p className="text-rail-ink text-[1rem] leading-[1.42] tracking-[0.1em] uppercase [font-weight:var(--rail-ink-weight)] [text-shadow:var(--rail-ink-glow)]">
          Same
          <br />
          Discipline
          <br />A brighter
          <br />
          Tomorrow.
        </p>
        <BrandStroke />
      </div>
      ) : null}

      {/*
       * ─── Settings, closing the rail ────────────────────────────────────────────────
       *
       * The rail ends on one link rather than on an account block. Who is signed in, their
       * email and signing out are account matters and live inside Settings, so they are
       * one click away instead of always on screen.
       */}
      <nav aria-label="Account" className="relative z-10 shrink-0 px-4 pt-2 pb-5">
        <ul>
          {navInGroup("account").map((item) => (
            <li key={item.href}>
              <RailLink item={item} active={isActiveRoute(pathname, item.href)} />
            </li>
          ))}
        </ul>
      </nav>
    </aside>
  );
}

/** One section in the rail: its icon, its name, and the marker on the rail's edge when active. */
function RailLink({ item, active }: { item: NavItem; active: boolean }) {
  const Icon = item.icon;
  const pathname = usePathname();
  const accountParams = useSearchParams().getAll("account");
  return (
    <Link
      href={navHref(item, pathname, accountParams)}
      aria-current={active ? "page" : undefined}
      className={cn(
        "group relative flex items-center gap-3 rounded-lg px-3 py-2.5 text-small transition-colors duration-150 ease-out-soft",
        active ? "bg-selected text-text" : "text-muted hover:bg-surface/50 hover:text-text",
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
