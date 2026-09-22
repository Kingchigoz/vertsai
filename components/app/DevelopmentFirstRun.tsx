import Image from "next/image";
import { Plus } from "lucide-react";

import { SectionLabel } from "@/components/ui/SectionLabel";
import developmentHero from "@/public/brand/development-hero-scene.png";

const DEVELOPMENT_ARTWORK_IS_DIRECT = process.env.NODE_ENV === "development";
const DEVELOPMENT_HERO_SOURCE = DEVELOPMENT_ARTWORK_IS_DIRECT
  ? "/brand/development-hero-scene.png"
  : developmentHero;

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
 * ─── One tree, and later two environments ──────────────────────────────────────────
 *
 * Built against the dark reference, but not built *into* it. Ground, ink, hairlines and the
 * ink on the emerald resolve through names the shell already re-points, and the artwork is one
 * cutout again rather than two — the figures and the table they sit at composed onto the same
 * transparent plate, so there is nothing in it for a second environment to disagree with and
 * nothing left to keep in register against anything else. It sits directly on this page's own
 * ground. Nothing below branches on a theme and no second copy of this page has to exist for
 * the light one.
 */
export function DevelopmentFirstRun() {
  return (
    /*
     * ─── One screen ────────────────────────────────────────────────────────────────
     *
     * The reference is a composition for a whole window, not a page that happens to start at
     * the top of one: label, hero, question, copy, button and the quieter line under it are
     * all meant to be seen together, with air left over.
     *
     * So the window is the canvas, and every block on it — the artwork included — is sized to
     * share it rather than to individually fill it. The artwork sits inset in the column, not
     * flush to its edges, which is the same restraint the invitation below it is held to: each
     * reads at the size its place in the hierarchy earns rather than the size the space would
     * allow.
     *
     * The content is budgeted against the window's own height — every gap below is a clamp
     * with a dvh term, so a short window pulls them in together rather than one gap alone
     * taking the loss, and the artwork's own cap is stated the same way.
     *
     * The shell's closing pb-24 is cancelled again. It was left in place for one pass, on the
     * argument that a scrollbar is a fair price for air under the last line — but with the
     * footnote gone the last line is the button, the page otherwise ends inside the window,
     * and that padding was the only thing still producing a scrollbar. Ninety-six pixels of
     * empty padding is not worth making a screen that fits look like a screen that does not.
     * The air under the button is the window's own remainder now, which is the same air
     * without the scroll.
    */
    <div className="-mb-24">
      {/*
       * The label, and the mark opposite it. The reference sets them across the top of the
       * content area, above the artwork rather than over it, and they stay off it here for
       * the same reason: the band is cropped, so what is along its top edge changes with the
       * window, and type laid over that would be legible at one height and not at another.
       */}
      <header className="flex items-start justify-between gap-8 pt-[clamp(1rem,2.2dvh,1.5rem)]">
        <SectionLabel as="p" tone="muted">
          Development
        </SectionLabel>

        {/*
         * Presentational, and hidden from anything that reads the page aloud — it is a mark,
         * not a sentence, and it is said properly elsewhere in the product.
         */}
        <p aria-hidden="true" className="label text-muted hidden text-right leading-[2.1] sm:block">
          A better
          <br />
          trader
          <br />
          a brighter you.
          <span className="bg-accent mt-3 ml-auto block h-px w-14" />
        </p>
      </header>

      {/*
       * ─── The hero ────────────────────────────────────────────────────────────────
       *
       * Large and edge-to-edge in the column, because a small centred illustration was the
       * actual complaint this pass exists to fix — not the desk, not the fade, the scale. The
       * fix for "the hero reads as floating in empty space" is not a shorter frame with more
       * air trimmed out of everything below it; it is a frame the artwork actually fills.
       *
       * ── Why this is contain, and stays contain ──
       *
       * A previous pass got the scale right by cropping to a 5:2 frame with cover, on the
       * theory that what a 2:1 plate loses at that ratio is only the air it carries above the
       * chart. That theory was wrong and the render proved it: the plate's own content starts
       * a tenth of the way down, the crop took a sixth off the top, and the difference came
       * out of the candles and both heads. Cover cannot be trusted with a plate whose subject
       * reaches this close to its own edges, at any object-position — there is no setting that
       * trims air on one side without taking content from the other.
       *
       * So the frame is the plate's own 2:1 and the fit is contain, which cannot crop by
       * definition. Scale is bought with width instead — 92% of the column, near enough the
       * full content area — and the height that implies is affordable now only because the
       * footnote that used to sit under the button is gone. When a short window makes even
       * that too tall, max-height takes it, and contain answers by drawing the whole scene
       * smaller with a sliver of the column's own ground either side. Smaller, never cut.
       *
       * Production uses the import's dimensions and content-hashed URL. During development,
       * the same file is served directly without image optimization so an in-place artwork
       * replacement is revalidated instead of remaining behind an immutable optimized URL.
       *
       * ── One wash, weighted toward the table ──
       *
       * The figures were already lit close to this room's own tone. The desk was not — it was
       * rendered brighter and warmer than anything else in the plate, which is exactly the
       * "second, different-coloured surface" this page keeps having to fade out. A flat wash
       * strong enough to correct the desk would grey the faces doing nothing to deserve it, so
       * there are two: a faint one over the whole plate, the same small correction the figures
       * have always worn, and a second that only exists from the middle of the frame down,
       * strengthening toward the bottom edge — exactly where the desk is and the faces are not.
       * Both are the page's own ground, so what they add is never a colour of their own, only
       * less of the plate's. A narrow fade at the plate's own left, right and bottom edges does
       * the last of it: the desk's own render has a real edge, a few crisp pixels rather than a
       * soft one, and even correctly toned that edge is a line the wash alone will not dissolve.
       * The fade lets alpha do what colour-matching cannot — reach zero. Both fades are held
       * narrow and kept off the subject: the sides run out inside the plate's own transparent
       * margin, and the bottom one starts below the desk's front lip rather than across it, so
       * what dissolves is the edge of the render and never the edge of the table.
       */}
      <div className="relative mx-auto mt-[clamp(0.25rem,1dvh,0.625rem)] w-[92%]">
        {/*
         * ─── The room the scene is in ──────────────────────────────────────────────
         *
         * The plate is a clean cutout, which is what stopped it reading as a pasted
         * rectangle — and is also why the desk kept reading as a standalone slab. A cutout
         * meets flat ground along a perfectly legible silhouette; there is nothing between
         * the table and the page for the eye to lose the edge in, so it finds it every time.
         *
         * The reference does not solve that at the artwork's edge, and measuring it says
         * why: its ground is not flat. Behind the scene the content area sits a few levels
         * up and falls back to the page's own ground toward the margins and by the time it
         * reaches the copy — a pool the scene is in rather than on. This is that pool, and
         * the whole of its craft is restraint: a few levels at its centre, no more, on an
         * ellipse wide and soft enough that it has no locatable edge of its own, reaching a
         * little past the plate on both sides and further below it so the desk's ends and
         * the ground under the headline are the same continuous tone. It is the
         * environment's own surface token, never a colour invented for this page.
         */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -inset-x-[4%] -top-[6%] -bottom-[52%] bg-[radial-gradient(ellipse_64%_54%_at_50%_40%,color-mix(in_oklab,var(--color-surface-raised)_30%,transparent)_0%,color-mix(in_oklab,var(--color-surface-raised)_18%,transparent)_46%,color-mix(in_oklab,var(--color-surface-raised)_6%,transparent)_74%,transparent_100%)]"
        />
        <Image
          src={DEVELOPMENT_HERO_SOURCE}
          alt=""
          width={developmentHero.width}
          height={developmentHero.height}
          sizes="(min-width: 1024px) calc(0.92 * (100vw - 21rem)), 92vw"
          priority
          unoptimized={DEVELOPMENT_ARTWORK_IS_DIRECT}
          className="relative mx-auto block h-auto w-auto max-h-[clamp(9rem,53dvh,32rem)] max-w-full object-contain object-center [mask-composite:intersect] [mask-image:linear-gradient(to_right,transparent_0%,#000_6.5%,#000_94%,transparent_100%),linear-gradient(to_bottom,#000_0%,#000_95%,transparent_100%)]"
        />
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[var(--color-bg)] opacity-[0.08]" />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_bottom,transparent_0%,transparent_52%,var(--color-bg)_100%)] opacity-[0.26]"
        />
      </div>

      {/*
       * The question, and the one thing there is to do about it. Centred under the middle of
       * the artwork rather than ranged left, because the two people in it are looking at each
       * other across that centre line and the type belongs on it.
       *
       * A large hero earns the headline a real gap off it rather than a token one — the two
       * need to read as separate weights in the composition, not as one block running into
       * the next. Under the headline, though, the copy sits close: it is a single supporting
       * line, not a second thought, and the tight rhythm there is what keeps the eye moving
       * heading → copy → button rather than resting between each one.
       */}
      <div className="mx-auto mt-[clamp(0.5rem,1.4dvh,1rem)] max-w-[42rem] text-center">
        <h1 className="text-[clamp(1.875rem,2.6vw,2.5rem)] leading-[1.2] font-semibold tracking-[-0.02em] text-balance">
          What are you working on?
        </h1>

        {/*
         * Secondary, not quiet: a trader still has to read this to know what the button
         * commits them to, so it stays at a size that asks to be read rather than skimmed —
         * the demotion from the heading comes from weight and from the plain colour, not
         * from shrinking it toward the footnote two sections down.
         */}
        <p className="text-muted mx-auto mt-[clamp(0.5rem,1.4dvh,0.875rem)] max-w-[34rem] text-[1.0625rem] leading-[1.6] font-normal text-pretty">
          Choose something in your trading you want to improve. Vertsai will help you follow it
          through your trades and reviews.
        </p>

        <div className="mt-[clamp(1.25rem,3.2dvh,2rem)]">
          {/*
           * ─── Why this does nothing yet ─────────────────────────────────────────────
           *
           * What happens after a trader presses this is a product decision that has not been
           * made: what a focus is, what it is measured against, and what it costs to change
           * one. Building a destination now would be inventing that answer in passing and
           * then living with it.
           *
           * So it is drawn exactly as the design draws it and announces itself as not yet
           * available to anything reading the page aloud, rather than leading somewhere that
           * does not exist or quietly swallowing the press.
           *
           * ── And why it is sized to lead ──
           *
           * A fixed 400px box read as a bar stretched to a number rather than a button asking
           * to be pressed. Letting its own padding set the width, at a height that matches the
           * headline's own weight rather than a form control's, is what makes this the one
           * thing on the screen besides the heading that a glance lands on.
           */}
          <button
            type="button"
            aria-disabled="true"
            className="from-accent-light to-accent text-on-accent ease-out-soft inline-flex h-14 max-w-full cursor-default items-center justify-center gap-2.5 rounded-xl bg-linear-to-r px-9 text-base font-semibold whitespace-nowrap transition-colors duration-150 hover:from-accent hover:to-accent-deep"
          >
            <Plus className="size-[18px]" strokeWidth={2.5} aria-hidden="true" />
            Start a development focus
            <span className="sr-only">— not available yet</span>
          </button>
        </div>
      </div>

      {/*
       * ─── What used to be here ────────────────────────────────────────────────────
       *
       * A quieter second door — "not sure where to start?", and a line pointing at the
       * record — used to close this screen. It is gone deliberately, not lost: on a first
       * run there is exactly one thing to do, and a second suggestion under the button was
       * asking a trader to weigh an alternative before they had considered the first. The
       * height it was taking is what now pays for the artwork above being whole and large,
       * which is the better use of it.
       */}
    </div>
  );
}
