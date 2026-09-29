import Image from "next/image";
import { BarChart3, FileText, Plus, Target } from "lucide-react";

import { ButtonLink } from "@/components/ui/Button";
import type { Theme } from "@/lib/theme";
import playbookDesk from "@/public/brand/playbook-desk.png";
import playbookDeskLight from "@/public/brand/playbook-desk-light.png";

/*
 * Next fingerprints an imported asset and serves it immutably, which is what production
 * wants. The dev server does not fingerprint, and a stale entry for the old file is the
 * usual cause of "the artwork did not change" — so development asks for the file by path
 * and skips the optimiser. Same picture, two ways of fetching it.
 */
const PLAYBOOK_ARTWORK_IS_DIRECT = process.env.NODE_ENV === "development";

/**
 * Two desks, not one desk and a filter.
 *
 * The same page of the same notebook, photographed twice: once by lamplight against a
 * navy wall, once in daylight against a white one. Neither is derived from the other.
 * What separates them is not brightness — it is the window's shadow falling across the
 * light wall and the lamp's pool spilling down the dark desk — and a filtered copy of
 * either would keep the wrong light and merely raise it. The rail and the Development
 * room are arranged the same way, for the same reason.
 */
const PLAYBOOK_DESK = {
  dark: { asset: playbookDesk, path: "/brand/playbook-desk.png" },
  light: { asset: playbookDeskLight, path: "/brand/playbook-desk-light.png" },
} as const;

function deskFor(theme: Theme) {
  const desk = PLAYBOOK_DESK[theme];
  return PLAYBOOK_ARTWORK_IS_DIRECT ? desk.path : desk.asset;
}

/**
 * Three things a written playbook gives back. Short enough to be read in one pass, and
 * claims about the practice rather than about the product — nothing here is a number
 * Vertsai would have to know.
 */
const BENEFITS = [
  { icon: FileText, first: "Capture", second: "your rules" },
  { icon: Target, first: "Stay", second: "consistent" },
  { icon: BarChart3, first: "Trade", second: "with clarity" },
] as const;

/**
 * The Playbook, before there is a playbook.
 *
 * ─── What this screen is ───────────────────────────────────────────────────────────
 *
 * The state a trader is in before they have written anything down. It is not the
 * Playbook — it is the invitation to start one, and it exists because an empty library
 * is the least persuasive possible argument for keeping a library.
 *
 * So the argument is made by the desk rather than by the copy. The notebook is open, the
 * plan is already written in it, and the page it is open at is the one this product is
 * asking the trader to write. The words underneath only name what the picture is already
 * showing.
 *
 * ─── Why the whole screen is this component ────────────────────────────────────────
 *
 * Because the reference gives the plate the top of the page, the full width of it, and
 * the room behind the heading and the subtitle. That is the reason
 * it has no seam to solve: there is no band of page above the picture to join it to, and
 * the header is simply lit by the same room it is standing in. Leaving the header outside
 * this component would put a strip of page ground above the plate and reintroduce exactly
 * the edge this composition does not have.
 *
 * Nothing is baked in. The heading, the subtitle, every word underneath and the button
 * are all real markup over the picture — which is also why they can be read in
 * both themes without the artwork being touched.
 */
export function PlaybookFirstRun({
  theme,
  createHref,
}: {
  /*
   * The one thing this component is told about the theme, and the only thing it could not
   * work out from tokens: which desk it is standing at. Ink, hairlines, the accent and the
   * button are tokens that re-point themselves, which is why the branch below reaches the
   * plate, the veil and the page's own surface and nothing else — one header, one copy
   * block, one button, one layout, in both themes.
   */
  theme: Theme;
  /**
   * Where the one action goes. Passed in rather than written here because it is the
   * product's existing route, not this screen's invention — the same /app/playbook/new
   * the populated library's button links to.
   */
  createHref: string;
}) {
  const light = theme === "light";

  return (
    /*
     * The screen owns the content area.
     *
     * The negative margins cancel the shell's own padding on both sides and below, so the
     * desk reaches the window and the top of the page in one piece. A viewport tall,
     * because the reference is a composed single screen: the plate, the words and the
     * three notes under them are meant to be taken in together rather than scrolled
     * through, and every measure below is a share of that screen rather than a number.
     *
     * In daylight the page underneath is the room's own surface rather than the product's
     * near-white ground — stated beside the token, and the reason the desk can fade into
     * the page at its foot instead of stopping on it.
     */
    <section
      className={
        light
          ? "bg-[var(--playbook-surface)] relative isolate -mx-5 -mb-24 flex min-h-dvh flex-col overflow-hidden sm:-mx-10"
          : "relative isolate -mx-5 -mb-24 flex min-h-dvh flex-col overflow-hidden sm:-mx-10"
      }
    >
      {/*
       * The real header, standing in the room rather than above it: the heading and the
       * line under it, and nothing on the right.
       *
       * ─── Why there is no account chooser here ─────────────────────────────────────
       *
       * Because a playbook is not an account's. A setup is the trader's strategy — it is
       * stored at users/{uid}/setups with no account on it, deliberately, and one setup
       * is taken on as many accounts as the trader holds. A chooser in this corner would
       * say the opposite: that switching it would show a different playbook. It would
       * not, so it is not here, and the room the picture has in that corner is simply
       * the room.
       *
       * It also means this screen needs no account at all. A trader who has not added
       * one yet can open it, read it and start writing, which is the right order: the
       * plan comes before the account it is traded on.
       */}
      {/*
        * In daylight the top of the photograph is the darkest part of the room, and the
        * page's ink heading sat straight on it. A wash of the room's own surface behind the
        * header band, on a wide window where the header stands over the plate, gives the
        * words the page back without covering the scene. The dark room needs none.
        */}
      {light ? (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 -z-10 hidden h-52 bg-linear-to-b from-[var(--playbook-surface)] from-55% to-transparent lg:block"
        />
      ) : null}
      <header className="relative px-5 pt-6 sm:px-10">
        <h1 className="text-text text-[2rem] leading-tight font-semibold tracking-[-0.02em]">
          Playbook
        </h1>
        <p className="text-muted mt-1 text-[0.9375rem]">Turn your trading plan into action.</p>
      </header>

      {/*
       * ─── The plate ───────────────────────────────────────────────────────────────
       *
       * Full width, its own proportions, anchored to the top of the page — which is the
       * reference's arrangement read back off it rather than a choice. Measured there,
       * the notebook is about four fifths the size it is in the source file, and four
       * fifths is exactly what the content column does to a picture this wide; and the
       * notebook's top edge lands where it would if the picture began at the very top of
       * the content area. So the plate is given the width and allowed to take the height
       * that follows, and nothing about it is positioned by eye.
       *
       * Stating it as an aspect rather than a height is what makes that hold at every
       * window: the scene keeps its proportions and its scale relative to the column, so
       * the notebook never becomes a stamp on a wide screen or a wall on a narrow one.
       *
       * The sliver of negative offset is the reference's too, and measured off it: there
       * the picture begins a fraction above the content area rather than exactly at it,
       * which is what puts the notebook's top edge where it is. Stated as a share of the
       * screen rather than a count of pixels, so it is the same fraction at every window
       * instead of a number borrowed from one screenshot.
       *
       * ─── And why it stops being that below a wide window ──────────────────────────
       *
       * Two things break at once when the column narrows, and they break together. A
       * picture this wide laid across a phone is two hundred pixels tall: the notebook
       * becomes a stamp, and the heading, the subtitle and the chooser — which on a wide
       * screen stand in the room's empty upper wall — land on the notebook instead,
       * because there is no longer any empty wall up there to stand in.
       *
       * So below a wide window the plate stops being a backdrop and becomes a picture in
       * the page: it takes its place in the flow, under the header and above the words,
       * and it is given a taller frame so the crop is driven by height instead of width.
       * That keeps the whole height of the scene — the wall above the notebook included —
       * and draws the notebook two and a half times the size the wide crop would. The
       * reference's composition is a wide-window composition; this is what it becomes when
       * the room will not fit, rather than a smaller copy of it that no longer works.
       */}
      <div
        aria-hidden="true"
        className="relative aspect-[5/6] w-full sm:aspect-[4/3] lg:absolute lg:inset-x-0 lg:-top-[1.6%] lg:-z-20 lg:aspect-[1672/941]"
      >
        <Image
          src={deskFor(theme)}
          alt=""
          fill
          priority
          sizes="100vw"
          /*
           * The plate is given its own width, so there is nothing to crop horizontally and
           * nothing to choose: object-cover only has work to do at the extremes, where the
           * column is far narrower than the scene, and there it keeps the middle — the
           * notebook — rather than an edge.
           */
          className="object-cover object-center"
          unoptimized={PLAYBOOK_ARTWORK_IS_DIRECT}
        />

        {/*
         * The plate's head, taken into the page.
         *
         * On a wide window this sits above the top of the screen and does nothing. Below
         * one, where the plate has come down into the flow and has a top edge for the
         * first time, it is what stops that edge being a line: the wall at the top of the
         * picture and the page behind the header are close in both themes — some seventeen
         * levels in one, forty in the other — and this takes the difference out over the
         * first tenth of the plate, which is bare wall in both.
         */}
        <div
          aria-hidden="true"
          className={
            light
              ? "from-[var(--playbook-surface)] pointer-events-none absolute inset-0 bg-linear-to-b to-transparent to-10%"
              : "from-bg pointer-events-none absolute inset-0 bg-linear-to-b to-transparent to-10%"
          }
        />

        {/*
         * ─── The veil ──────────────────────────────────────────────────────────────
         *
         * One gradient doing two jobs, because they are the same job.
         *
         * It settles the desk under the words — the lamp throws a band of reflection down
         * the wood in one render and daylight throws a bright specular one down it in the
         * other, and neither is a surface type can be set on unaided — and it dissolves
         * the plate's own foot into the page, so the picture has no bottom edge either.
         *
         * It lives inside the plate rather than over the section, and that is the whole of
         * why it works at every width. Stated against the section it was a share of the
         * screen's height while the plate's foot is a share of the column's width, and the
         * two only agree on a wide window: at 1100 the plate ended a third of the way
         * through the fade and left a twenty-five level step across the page. Measured
         * from the plate, the fade is finished exactly where the picture is, by
         * construction, whatever shape the window is.
         *
         * It begins below everything the room is made of — the notebook's lower edge, the
         * mug, the books and the laptop are all above it — so nothing drawn is dimmed.
         *
         * It has two jobs on a wide window and one on a narrow one, which is why it starts
         * later there. With the plate down in the flow the words are underneath it rather
         * than on it, so there is no desk to settle beneath them — all that is left to do
         * is take the plate's own bottom edge away, and a fade that still began half way
         * up would erase the lower half of the scene to solve a problem it no longer has.
         * What it crosses is bare desk, which reads as the wood falling away rather than
         * as a panel laid over it, and it ends on exactly the colour the page is, so the
         * join is not a join.
         */}
        <div
          aria-hidden="true"
          className={
            light
              ? "to-[var(--playbook-surface)] pointer-events-none absolute inset-0 bg-linear-to-b from-transparent from-80% lg:from-44%"
              : "to-bg pointer-events-none absolute inset-0 bg-linear-to-b from-transparent from-80% lg:from-52%"
          }
        />
      </div>

      {/*
       * The copy, centred and below the notebook.
       *
       * ─── Why it is measured from the width and not from the foot of the screen ────
       *
       * Taking the bottom of the screen was the obvious arrangement and it was wrong,
       * because it anchored the words to the wrong thing. The notebook's position is set
       * by the column's *width* — the plate fills it and everything in the picture follows
       * from that — while the foot of the screen is set by its *height*, and the two are
       * independent. On a tall window they happened to agree. On a laptop they did not:
       * measured at 1440 by 900 the gap under the notebook fell from seventy-six pixels to
       * forty-seven, and at 1280 by 800 to five, at which point the heading is written
       * across the bottom of the notebook.
       *
       * So the block now clears the picture by a share of the width, which is the same
       * thing the notebook's own position is a share of: in the reference the notebook
       * ends at thirty-four per cent of the column's width from the top and the heading
       * begins a little under forty, and that relationship is what is stated here. It
       * holds at every window because both sides of it now move together, where before
       * the gap under the notebook ran from ninety-one pixels down to five.
       *
       * The share is tuned to the reference's *gap*, not to its heading's absolute
       * position. The plate here sits a few pixels higher than the reference's does — part
       * of the approved artwork, and left alone — so matching the heading's position would
       * leave more desk under the notebook than the reference has. What the reference
       * actually shows is the notebook finishing and the heading following it closely, and
       * that is the relationship kept.
       *
       * The share is smaller than the reference's own figure because it is measured from
       * where this block starts rather than from the top of the page, and the header sits
       * above it. That is the one thing here that is not pure proportion: the header is
       * type at a fixed size, so it is the same height at every width, and the share is
       * the reference's position less that constant.
       *
       * The auto margin is dropped where that share applies, and has to be: the two do not
       * cooperate, they add. Left in place it pushed the block to the foot of the screen
       * and *then* indented it again by the share, which put the heading a hundred and
       * seventy pixels below the notebook instead of seventy-six. One rule at a time — a
       * share of the width on a wide window, the foot of the screen on a narrow one, where
       * the plate is in the flow above and there is nothing to clear.
       *
       * Its own horizontal padding, because the section gave the shell's away to reach the
       * edges.
       */}
      <div
        className="relative mt-auto w-full px-5 pt-10 pb-[6.5rem] text-center sm:px-10 lg:mt-0 lg:pt-[32%] lg:pb-4"
        /*
         * ─── One unit, measured from the room that is actually left ─────────────────
         *
         * The reference is one screen, 1584 by 993, and on that screen these words were
         * matched to it within a few pixels. On a laptop they were not: a 1512 by 860
         * window scrolled ninety pixels to reach the three notes, a 1280 by 720 one a
         * hundred and fifty-five. Nothing had grown — the same pixels were simply taking a
         * larger share of a shorter screen, which is exactly what "too large" looks like.
         *
         * The picture cannot give way: its size is set by the column's width and it is
         * the approved part. So the words give way instead, and by the one measure that
         * matters — how much of the screen is left below the notebook. That is the whole
         * height, less the header, less the share of the width the notebook takes. On the
         * reference screen it comes to 475 pixels, so this unit is exactly one pixel
         * there, and every size below is written as a count of it: the reference's own
         * number at the reference size, proportionally less on a shorter screen.
         *
         * Each is clamped. The ceiling is the reference's value, so nothing ever grows
         * past it on a tall monitor; the floor is a size that is still plainly readable —
         * sixteen-pixel copy, a forty-four-pixel button — so a short screen gets a tighter
         * composition rather than a miniature one.
         *
         * The heading is the exception, and gives way least. It is the one line the whole
         * lower half hangs from, and scaled at the same rate as everything else it fell to
         * thirty pixels on a laptop and stopped reading as a heading. So only half of it
         * scales — twenty-two fixed pixels plus twenty-two of the unit — and its floor is
         * thirty-six: about thirty-nine on a 14-inch laptop against the reference's
         * forty-four, where the copy and the button beside it are allowed to go further. The space
         * under the three notes is not given a size at all: it is whatever is left, which
         * on the reference screen is the reference's margin, and which is the first thing
         * to go when there is less.
         *
         * Only the wide layout reads it. Below that the plate is in the flow and the page
         * is allowed to scroll, so the sizes there are the fixed ones.
         */
        style={
          {
            "--pb-u": "calc((100dvh - 5.8125rem - 0.32 * (100vw - 16rem)) / 475)",
          } as React.CSSProperties
        }
      >
        <h2 className="text-text text-[clamp(1.875rem,3.4vw,2.75rem)] leading-[1.1] font-bold tracking-[-0.03em] lg:text-[length:clamp(2.25rem,calc(1.375rem+var(--pb-u)*22),2.75rem)]">
          Create your <span className="text-accent">playbook</span>
        </h2>

        <p className="text-muted mx-auto mt-3 max-w-[23.5em] text-[1.125rem] leading-[1.65] lg:mt-[calc(var(--pb-u)*12)] lg:text-[length:clamp(1rem,calc(var(--pb-u)*18),1.125rem)]">
          Document your setups, rules, and execution steps so you can trade with clarity.
        </p>

        {/*
         * ─── The one action, and what it does ────────────────────────────────────────
         *
         * The product's own create route, unchanged. This screen replaces what an empty
         * playbook looked like and nothing about what writing one does: the link goes
         * where the populated library's button goes, to the same form, through the same
         * server action, into the same document. Nothing here is a new workflow.
         *
         * Its size and shape are this screen's, not the shared button's: the reference
         * draws a medium rectangle with modest corners and a bold label, 331 by 52, against
         * the product's large button, a pill at 263 by 48 in a medium weight. The weight
         * and the corners are the two overrides marked important, and have to be — the
         * shared class string is joined rather than merged, and measured in the browser
         * the base values were winning over the local ones.
         */}
        <ButtonLink
          href={createHref}
          variant="primary"
          size="lg"
          className="mt-6 h-[3.25rem] gap-4 rounded-lg! px-11 text-[1.0625rem] font-bold! lg:mt-[calc(var(--pb-u)*24)] lg:h-[clamp(2.75rem,calc(var(--pb-u)*52),3.25rem)] lg:px-[clamp(1.75rem,calc(var(--pb-u)*44),2.75rem)] lg:text-[length:clamp(0.9375rem,calc(var(--pb-u)*17),1.0625rem)]"
        >
          <Plus className="size-4" strokeWidth={3} aria-hidden="true" />
          Create your first setup
        </ButtonLink>

        {/*
         * The three, as one row that becomes one column.
         *
         * Separated by a drawn rule rather than bordered, so that when the row stacks the
         * rule goes with it instead of being left hanging off the end.
         */}
        <ul className="mx-auto mt-9 grid max-w-[49rem] grid-cols-1 gap-y-8 sm:grid-cols-3 sm:gap-y-0 lg:mt-[calc(var(--pb-u)*36)]">
          {BENEFITS.map(({ icon: Icon, first, second }, index) => (
            <li key={first} className="relative flex flex-col items-center">
              {/*
               * The rule between them is drawn rather than bordered, and it is shorter
               * than the column it divides — measured off the reference, seventy-eight
               * pixels against a hundred and eighteen of content, so it reads as a mark
               * between two things rather than as the edge of a cell. A border on the
               * item would have to be the item's full height, and would be left hanging
               * off the end of the row when it stacks.
               */}
              {index > 0 ? (
                <span
                  aria-hidden="true"
                  className="bg-[var(--playbook-rule)] absolute inset-y-5 left-0 hidden w-px sm:block"
                />
              ) : null}

              <span className="border-[var(--playbook-rule)] text-text flex size-15 items-center justify-center rounded-xl border lg:size-[clamp(3rem,calc(var(--pb-u)*60),3.75rem)]">
                <Icon
                  className="size-9 lg:size-[clamp(1.75rem,calc(var(--pb-u)*36),2.25rem)]"
                  strokeWidth={2}
                  aria-hidden="true"
                />
              </span>
              <span className="text-text mt-3 block text-[1.0625rem] leading-[1.5] lg:mt-[calc(var(--pb-u)*12)] lg:text-[length:clamp(0.9375rem,calc(var(--pb-u)*17),1.0625rem)]">
                {first}
                <br />
                {second}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
