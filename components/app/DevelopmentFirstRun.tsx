import Image from "next/image";
import Link from "next/link";
import { Plus } from "lucide-react";

import { cn } from "@/lib/cn";

import type { Theme } from "@/lib/theme";
import developmentRoom from "@/public/brand/development-room.png";
import developmentRoomLight from "@/public/brand/development-room-light.png";

/*
 * Next fingerprints an imported asset and serves it immutably, which is what production
 * wants. The dev server does not fingerprint, and a stale entry for the old file was the
 * cause of an afternoon of "the artwork did not change" — so development asks for the file
 * by path and skips the optimiser. Same picture, two ways of fetching it.
 */
const DEVELOPMENT_ARTWORK_IS_DIRECT = process.env.NODE_ENV === "development";

/**
 * Two rooms, not one room and a filter.
 *
 * The same desk photographed under two lights: a night room lit by a lamp, and a day room
 * lit through the window. Neither is derived from the other — there is no filter, no
 * inversion and no recolouring anywhere in this file — because the thing that changes
 * between them is not brightness. The shadow the window throws across the left wall only
 * exists in daylight; the lamp's pool on the desk only exists at night. A filtered version
 * of either would keep the wrong light and simply raise it, which is what makes filtered
 * artwork look like a photograph of the other theme.
 *
 * This is the rail's own arrangement — one plate per theme, chosen by the theme the server
 * already resolved — and for the same reason.
 */
const DEVELOPMENT_ROOM = {
  dark: { asset: developmentRoom, path: "/brand/development-room.png" },
  light: { asset: developmentRoomLight, path: "/brand/development-room-light.png" },
} as const;

function roomFor(theme: Theme) {
  const room = DEVELOPMENT_ROOM[theme];
  return DEVELOPMENT_ARTWORK_IS_DIRECT ? room.path : room.asset;
}

/**
 * Development, before there is a Development.
 *
 * ─── What this screen is ───────────────────────────────────────────────────────────
 *
 * The state a trader is in the first time they open the section, and every time afterwards
 * that they are not working on anything in particular. It is not "the Development page" —
 * it is the half of it that exists when the subject does not, which is why the largest words
 * on it are a question rather than a figure.
 *
 * It asks rather than instructs. Somebody here has not decided what to work on, which is
 * precisely why they are on this screen, and an imperative would be restating their problem
 * back at them as an order.
 *
 * ─── The room, and why the copy sits inside it ─────────────────────────────────────
 *
 * The artwork is not an illustration beside the text; it is the room the text is spoken in.
 * So it is the section's own ground rather than a picture in a card — no rim, no radius, no
 * inner margin — and it runs out to the edges the shell would otherwise pad, because a desk
 * that stops short of the window looks like a photograph of a desk.
 *
 * The left third of the plate is empty wall by design, which is where the copy goes. A wash
 * of the page's own ground is laid over that side so the words keep their contrast at every
 * width, including the ones where the crop has pulled the desk further left than the design
 * drew it. It fades out before the plant, so nothing that is actually drawn is dimmed.
 */
export function DevelopmentFirstRun({
  theme,
  action,
  children,
}: {
  /**
   * Where the one action goes: starting a focus for a trader with accounts, adding an account for
   * one without. Null on the loading frame, which draws the same button without a destination.
   */
  action: { href: string; label: string } | null;
  /** What follows the action: Insights Development can follow, and the last focus, when there are any. */
  children?: React.ReactNode;
  /*
   * The one thing this component is told, and the only thing it could not work out from
   * tokens: which room it is standing in. Ink, hairlines, the accent and the button are all
   * tokens that re-point themselves, which is why the branch below reaches the plate and
   * the two washes laid over it and nothing else — one copy block, one button, one layout,
   * in both themes.
   */
  theme: Theme;
}) {
  const light = theme === "light";

  return (
    /*
     * The hero owns the rest of the window.
     *
     * Its height is the viewport's remainder rather than a number: the header above it is a
     * known block, so subtracting it leaves the hero exactly the room that is left and the
     * room reaches the bottom of the window instead of ending in a horizontal seam — which
     * is what makes it the page's ground rather than a picture on it. The floor stops it
     * collapsing to a band in a short window, where the page scrolls instead.
     *
     * The negative margins cancel the shell's own padding — the one the app frame puts on
     * every page — so this section can reach the window's right and bottom edges. That is
     * the difference between a room and a picture of one; it is not positioning the artwork
     * by eye, and nothing inside depends on either number.
     */
    <section className="relative isolate -mr-5 -mb-24 flex min-h-[max(26rem,calc(100dvh-7rem))] items-center overflow-hidden sm:-mr-10">
      <Image
        src={roomFor(theme)}
        alt=""
        aria-hidden="true"
        fill
        priority
        sizes="100vw"
        /*
         * Anchored to its right: the desk, the chair and the window are what must survive a
         * crop, and the empty wall on the left is what can be given up when the column is
         * narrower than the plate. object-cover keeps the room's own proportions at every
         * width, so nothing in it is ever stretched.
         */
        className="-z-20 object-cover object-[78%_50%]"
        unoptimized={DEVELOPMENT_ARTWORK_IS_DIRECT}
      />

      {light ? (
        <>
          {/*
           * ─── The day room's top blend ────────────────────────────────────────────
           *
           * Almost nothing to do, now that the page above it is the wall rather than the
           * product's ground. What is left is the difference between the wall the header
           * is set on, rgb(206, 210, 216), and the wall at the top of the plate, which the
           * window's light never reaches at rgb(133, 142, 151) — about seventy levels
           * instead of a hundred and nineteen, and no change of hue at all.
           *
           * It is spent on bare wall. The framed print's top edge is a tenth of the way
           * down and the plant a little below that; the blend is all but finished before
           * either, so the gradient is blending two greys rather than hiding a mismatch.
           * Its slope tapers to nothing so the end of it is not a line of its own.
           */}
          <div
            aria-hidden="true"
            className="from-[var(--development-wall)] via-[var(--development-wall-soft)] absolute inset-0 -z-10 bg-linear-to-b via-5% to-transparent to-15%"
          />

          {/*
           * ─── The day room's reading wash ─────────────────────────────────────────
           *
           * The night room needed this to keep light type off a lit monitor. The day room
           * needs it for the opposite pairing: dark type on a wall that is rgb(120, 130,
           * 140) in its own shadow, which measures about 4.5 to 1 — enough for a heading
           * and not enough for the sentence underneath it.
           *
           * It is also weaker than the night room's, and it has to be. The left of this
           * plate is not empty: it carries the shadow the window throws across the wall,
           * which is the day room's equivalent of the lamp and the best thing in it. A wash
           * strong enough to guarantee the type would flatten that shadow into paper. So it
           * is laid as daylight rather than as a panel — full at the very edge where the
           * copy begins, thinning through the shadow, gone before the plant — and the type
           * gets its contrast from the brightest part of the wall rather than from a rim.
           *
           * It is the wall, not the page, for the same reason the blend above it is: the
           * section's left edge sits against the surface the header is set on, and two
           * different greys meeting there would put a vertical line where the horizontal
           * one used to be. One colour, laid in two directions.
           */}
          <div
            aria-hidden="true"
            className="from-[var(--development-wall)] via-[var(--development-wall-soft)] absolute inset-0 -z-10 bg-linear-to-r via-46% to-[var(--development-room-veil)] md:via-46% md:to-transparent md:to-70% xl:via-36% xl:to-62%"
          />
        </>
      ) : (
        <>
        {/*
         * ─── The top blend ───────────────────────────────────────────────────────────
         *
         * The room's wall is not the page's ground. Measured, the plate's upper band is
         * rgb(3, 21, 35) and the ground behind the header above it is rgb(0, 17, 25) — three
         * red, four green and ten blue apart. Ten units of blue is nothing as a colour and a
         * great deal as an *edge*: laid side by side at this luminance it draws a hard
         * horizontal rule across the page and announces where the picture starts, which is
         * the one thing this section must not do.
         *
         * So the plate does not start; it arrives. The page's own ground lies over the top of
         * it at full strength — so the first row of the section is the same colour as the row
         * above it, by construction rather than by matching — and lifts off over the top
         * sixth. Closing a ten-unit gap over that distance is a change of well under one unit
         * per row: there is no edge left to find.
         *
         * The distance is the reference's. In dev.jpeg the wall is still the page's ground at
         * the top of the frame and the window behind the desk only resolves about a sixth of
         * the way down; the framed print's lit border, the first genuinely bright thing in
         * the room, sits below that and is never touched.
         */}
        <div
          aria-hidden="true"
          className="from-bg absolute inset-0 -z-10 bg-linear-to-b to-transparent to-16%"
        />

        {/*
         * The reading wash: the page's own ground laid over the wall so the copy keeps its
         * contrast against a plate that is dark in both themes.
         *
         * Its stops move with the width rather than being set once, because the thing they
         * have to cover moves too. In a wide window the copy sits well inside the empty left
         * of the room and the wash can end early, leaving the desk untouched. In a narrower
         * one the same words occupy proportionally more of the section — and the crop has
         * pulled the monitor further left to meet them — so the wash reaches further before
         * it clears.
         *
         * On a phone it never clears. There is no empty side left to run along: the crop has
         * thrown away the wall and kept the lit half of the desk, and the copy runs the width
         * of it, so the wash thins to a veil rather than to nothing and the room is a texture
         * behind the words instead of a scene beside them. How much veil is the theme's to
         * say — light type over a dark room needs almost none, dark type over the same room
         * needs most of the page laid over it — so it is a token rather than a number here.
         *
         * Light mode is what decides all three. Dark type on a lit monitor is the pairing
         * that fails first, and it fails at the end of a line — which is exactly where a
         * stop that was set once stops covering.
         *
         * It and the top blend are the same colour, which is why there are two of them and
         * no seam between them. Two layers of one ground can only ever add up to more of
         * that ground: wherever they overlap the result is still the page's own colour, so
         * there is no line to find where one ends and the other begins.
         */}
        <div
          aria-hidden="true"
          className="from-bg via-bg/90 absolute inset-0 -z-10 bg-linear-to-r via-55% to-[var(--development-room-veil)] md:via-45% md:to-transparent md:to-85% xl:via-35% xl:to-65%"
        />
        </>
      )}

      {/*
       * Centred in the room, then lifted: the extra padding underneath is what raises the
       * block's optical centre above the section's, which is where the reference sets it.
       * The quote and its rule are part of the block, so they rise with it.
       *
       * The width has three settings for three situations. On a phone the crop has left a
       * strip of the room rather than a scene, the copy is the page, and it takes the
       * column. Between there and a wide window the two compete, so the copy takes a share
       * of the section instead of a fixed width — narrower lines, not smaller type — and
       * stays inside the wash that makes it readable rather than running out over the desk.
       * In a wide window there is room for both and the reference's own width is right
       * again. The low end is a floor as much as a cap: one line of this is a button, and a
       * share of a phone is narrower than the words on it.
       */}
      <div
        className={cn(
          "relative max-w-[34rem] px-1 pt-8 pb-24 sm:pl-2 xl:max-w-[34rem]",
          /*
           * The middle band is the only place the two rooms want different room.
           *
           * Between a phone and a wide window the crop has to give something up, and what
           * it gives up is the empty wall the copy stands on — so the copy takes a share of
           * the section rather than a fixed width, and the share is the width of the wall
           * that is left. The day room's wall runs out sooner: its desk and plant sit
           * further into the frame, so the same share of it would put the last words of a
           * sentence on a monitor, which is a contrast failure in a theme whose type is
           * dark. It takes the narrower share and keeps its feet on the wall.
           */
          light ? "md:max-w-[46%]" : "md:max-w-[54%]",
        )}
      >
<h2 className="text-text text-[clamp(2.125rem,4.2vw,3.25rem)] leading-[1.08] font-semibold tracking-[-0.03em]">
          What are you
          <br />
          {/* The question is the accent, not the whole heading: one emphasis, on the ask. */}
          <span className="text-accent">working on?</span>
        </h2>

        <p className="text-muted mt-6 max-w-[30rem] text-[1.0625rem] leading-[1.65]">
          Choose one behaviour to work on. Vertsai records where you are starting, then follows every situation where it matters.
        </p>

        {/*
         * ─── The one action ──────────────────────────────────────────────────────────
         *
         * Starts a focus: the choice of behaviour and accounts, then a proposal the trader reads
         * before anything is recorded. A trader with no account is sent to add one first, because
         * there is nothing yet for Development to follow. The loading frame draws the same button
         * with no destination, so nothing moves when the page arrives.
         */}
        {action ? (
          <Link
            href={action.href}
            className="from-accent-light to-accent text-on-accent ease-out-soft focus-visible:outline-accent-ink mt-8 inline-flex h-14 max-w-full items-center justify-center gap-2.5 rounded-xl bg-linear-to-r px-8 text-base font-semibold whitespace-nowrap relative overflow-hidden transition-[scale] duration-150 after:pointer-events-none after:absolute after:inset-0 after:bg-white/12 after:opacity-0 after:transition-opacity after:duration-150 hover:after:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-2 active:scale-[0.98]"
          >
            <Plus className="size-[18px]" strokeWidth={2.5} aria-hidden="true" />
            {action.label}
          </Link>
        ) : (
          <span aria-hidden="true" className="from-accent-light to-accent text-on-accent mt-8 inline-flex h-14 max-w-full items-center justify-center gap-2.5 rounded-xl bg-linear-to-r px-8 text-base font-semibold whitespace-nowrap">
            <Plus className="size-[18px]" strokeWidth={2.5} aria-hidden="true" />
            Start a development focus
          </span>
        )}

        {children}

      </div>
    </section>
  );
}
