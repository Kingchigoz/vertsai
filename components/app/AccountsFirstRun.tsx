import Image from "next/image";
import { Plus } from "lucide-react";

import { cn } from "@/lib/cn";
import { ButtonLink } from "@/components/ui/Button";
import type { Theme } from "@/lib/theme";
import accountsDesk from "@/public/brand/accounts-desk.png";
import accountsDeskLight from "@/public/brand/accounts-desk-light.png";

/*
 * Next fingerprints an imported asset and serves it immutably, which is what production
 * wants. The dev server does not fingerprint, and a stale entry for the old file is the
 * usual cause of "the artwork did not change" — so development asks for the file by path
 * and skips the optimiser. Same picture, two ways of fetching it.
 */
const ACCOUNTS_ARTWORK_IS_DIRECT = process.env.NODE_ENV === "development";

/**
 * Two desks, not one desk and a filter.
 *
 * The same three plates photographed twice: once by lamplight against a night window,
 * once in daylight against a plaster wall. Neither is derived from the other — the
 * Development room, the Playbook desk and the Insights desk are all arranged this same
 * way, for the same reason.
 */
const ACCOUNTS_DESK = {
  dark: { asset: accountsDesk, path: "/brand/accounts-desk.png" },
  light: { asset: accountsDeskLight, path: "/brand/accounts-desk-light.png" },
} as const;

function deskFor(theme: Theme) {
  const desk = ACCOUNTS_DESK[theme];
  return ACCOUNTS_ARTWORK_IS_DIRECT ? desk.path : desk.asset;
}

/**
 * Accounts, before there is one.
 *
 * ─── What this screen is ───────────────────────────────────────────────────────────
 *
 * A trade belongs to one account, and an account is the one thing every other section
 * of this product reads by. Nothing else can be shown correctly until at least one
 * exists — not a calendar, not a setup's performance, not an insight — so this is the
 * single most load-bearing empty state in the product, and the copy says exactly that:
 * one account, one clear history.
 *
 * ─── The desk, and why the copy stands beside it rather than on it ─────────────────
 *
 * Three plates stand on a slab to the right of an open desk, lit or lamplit the same
 * way Insights' bulb is — evidence of the shape this feature already has, not a chart
 * of numbers that do not exist yet. The copy stands in the empty wall to their left,
 * the same arrangement Insights uses and for the same reason: the plate is not cropped
 * down to make room for a column, it is the same full-bleed photograph with its own
 * empty wall doing that work.
 *
 * ─── Why there is no header here ────────────────────────────────────────────────────
 *
 * Every other first-run screen that keeps a header keeps it for an account chooser —
 * Insights and Calendar read one account's history and need the control even before
 * there is anything to show for it. This screen is what stands in for every account a
 * trader could choose between; there is nothing yet to choose, so there is nothing to
 * put in that corner, and no header is drawn rather than one drawn empty.
 */
export function AccountsFirstRun({
  theme,
  createHref,
}: {
  /*
   * The one thing this component is told about the theme, and the only thing it could
   * not work out from tokens: which desk it is standing at. Ink, hairlines, the accent
   * and the button are all tokens that re-point themselves, which is why the branch
   * below reaches only the plate and the veil laid over it.
   */
  theme: Theme;
  /**
   * Where the one action goes. Passed in rather than written here because it is the
   * product's existing route, not this screen's invention — the same /app/accounts/new
   * the populated list's own button links to.
   */
  createHref: string;
}) {
  const light = theme === "light";

  return (
    /*
     * The hero owns the whole window, not the remainder of it — the same reasoning as
     * Insights' own section: there is no external header above this one to subtract, so
     * its floor is the viewport's own height, full stop.
     *
     * The negative margins cancel the shell's own padding on every side that needs it,
     * so the plate reaches the window and the rail alike; the header and the content
     * column each carry their own px-5 sm:px-10 back, so they land where the shell's
     * padding would have put them.
     */
    <section
      className={cn(
        "relative isolate -mx-5 -mb-24 flex min-h-[max(32rem,100dvh)] flex-col overflow-hidden sm:-mx-10",
        light && "bg-[var(--accounts-wall)]",
      )}
    >
      <Image
        src={deskFor(theme)}
        alt=""
        aria-hidden="true"
        fill
        priority
        sizes="100vw"
        /*
         * The same box this plate is photographed to fit: 1672 by 941, narrower relative
         * to its height than the section is, which makes object-cover scale by height
         * alone and leaves object-position's vertical half nothing to move — the same
         * proof Insights' own plate rests on, at the same source dimensions. What is
         * left to choose is only ever the column: far enough toward the slab of plates
         * that the crop does not lose the laptop past its right edge, at every width
         * this section is asked to be.
         */
        className="-z-20 object-cover object-[78%_50%]"
        unoptimized={ACCOUNTS_ARTWORK_IS_DIRECT}
      />

      {light ? (
        <>
          {/*
           * ─── The day wall's top blend ─────────────────────────────────────────────
           *
           * Measured, this plate's wall near the ceiling averages rgb(133, 146, 165) —
           * nothing like the product's own rgb(252, 252, 254) ground, the same gap
           * Development and Insights each met and answered the same way: the page wears
           * the wall instead of the plate trying to arrive out of paper.
           */}
          <div
            aria-hidden="true"
            className="from-[var(--accounts-wall)] via-[var(--accounts-wall-soft)] absolute inset-0 -z-10 bg-linear-to-b via-6% to-transparent to-16%"
          />

          {/*
           * ─── The day wall's reading wash ──────────────────────────────────────────
           *
           * Full at the left edge, where the column begins, and cleared well before the
           * plant and the window so nothing actually drawn in the room is dimmed.
           */}
          <div
            aria-hidden="true"
            className="from-[var(--accounts-wall)] via-[var(--accounts-wall-soft)] absolute inset-0 -z-10 bg-linear-to-r via-38% to-[var(--accounts-room-veil)] md:via-38% md:to-[var(--accounts-room-veil)] xl:via-22% xl:to-transparent xl:to-46%"
          />
        </>
      ) : (
        <>
          {/*
           * ─── The top blend ────────────────────────────────────────────────────────
           *
           * Measured, this plate's own wall averages rgb(0, 13, 24) and the ground
           * behind this theme is rgb(0, 17, 25) — a few levels apart at most, closer
           * than either Development's or Playbook's plate came without any blend.
           */}
          <div
            aria-hidden="true"
            className="from-bg absolute inset-0 -z-10 bg-linear-to-b to-transparent to-16%"
          />

          {/*
           * ─── The reading wash ─────────────────────────────────────────────────────
           *
           * Doing almost no colour correction, for the reason above — mostly settling
           * the slab's own lit edge and the window behind it out from under the type.
           */}
          <div
            aria-hidden="true"
            className="from-bg via-bg/85 absolute inset-0 -z-10 bg-linear-to-r via-38% to-[var(--accounts-room-veil)] md:via-38% md:to-[var(--accounts-room-veil)] xl:via-22% xl:to-transparent xl:to-46%"
          />
        </>
      )}

      {/*
       * The copy column, set against the wall rather than the desk — the same column
       * Insights stands, taking the space a header would otherwise leave rather than a
       * fixed offset, so it centres in whatever room a given window actually has.
       */}
      <div className="relative flex flex-1 items-center px-5 pt-6 sm:px-10">
        <div className="max-w-[26rem] pt-0 pb-20 md:max-w-[20rem] xl:max-w-[26rem]">
          <span aria-hidden="true" className="bg-accent mb-8 block h-px w-10" />

          <p className="label text-accent">Accounts</p>

          <h1 className="text-text mt-9 text-[clamp(1.875rem,3.6vw,2.75rem)] leading-[1.12] font-bold tracking-[-0.03em]">
            One account.
            <br />
            {/*
             * In daylight, plain --color-accent sits on the plate's own bright window
             * light behind it rather than on a flat wall, and reads soft there in a way
             * it does not in the night theme. --color-accent-deep is the same family's
             * own next step down — already in the palette for exactly this, nowhere
             * else invented — used locally to this one line rather than by changing the
             * shared token every other accent on the page still reads correctly at.
             */}
            <span className={light ? "text-accent-deep" : "text-accent"}>
              One clear history.
            </span>
          </h1>

          <p className="text-muted mt-6 max-w-[19.5rem] text-[1.0625rem] leading-[1.6]">
            Keep your trades separated by where you trade.
          </p>

          {/*
           * ─── The one action, and what it does ────────────────────────────────────
           *
           * The product's existing create route, unchanged — the same
           * /app/accounts/new the populated list's own "Add account" button already
           * goes to. This screen replaces what an empty account list looked like and
           * nothing about what adding one does.
           */}
          <ButtonLink
            href={createHref}
            variant="primary"
            size="lg"
            className="mt-11 h-[3.25rem] gap-3 rounded-lg! px-9 text-[1.0625rem] font-bold! whitespace-normal"
          >
            <Plus className="size-4 shrink-0" strokeWidth={3} aria-hidden="true" />
            Add your first account
          </ButtonLink>
        </div>
      </div>
    </section>
  );
}
