import Image from "next/image";
import Link from "next/link";

import { ButtonLink } from "@/components/ui/Button";
import { Plus, Upload } from "lucide-react";

import { cn } from "@/lib/cn";

import type { Theme } from "@/lib/theme";
import type { TradingAccount } from "@/lib/trading/accounts";
import { CalendarAccountSelect } from "@/components/app/CalendarAccountSelect";
import insightsDesk from "@/public/brand/insights-desk.png";
import insightsDeskLight from "@/public/brand/insights-desk-light.png";

/*
 * Next fingerprints an imported asset and serves it immutably, which is what production
 * wants. The dev server does not fingerprint, and a stale entry for the old file is the
 * usual cause of "the artwork did not change" — so development asks for the file by path
 * and skips the optimiser. Same picture, two ways of fetching it.
 */
const INSIGHTS_ARTWORK_IS_DIRECT = process.env.NODE_ENV === "development";

/**
 * Two desks, not one desk and a filter.
 *
 * The same lit bulb photographed twice: once against a night wall lit only by the bulb
 * and the lamp, once against a day wall lit through the window beside it. Neither is
 * derived from the other — there is no filter, no inversion and no recolouring anywhere
 * in this file — because what changes between them is where the light comes from, not
 * how much of it there is. The rail, the Development room and the Playbook desk are all
 * arranged this same way, for the same reason.
 */
const INSIGHTS_DESK = {
  dark: { asset: insightsDesk, path: "/brand/insights-desk.png" },
  light: { asset: insightsDeskLight, path: "/brand/insights-desk-light.png" },
} as const;

function deskFor(theme: Theme) {
  const desk = INSIGHTS_DESK[theme];
  return INSIGHTS_ARTWORK_IS_DIRECT ? desk.path : desk.asset;
}

/**
 * Insights, before there are any.
 *
 * ─── What this screen is ───────────────────────────────────────────────────────────
 *
 * Insights reads a trader's own trade history for the patterns in it — what keeps
 * working, what keeps costing them, where the evidence is strong enough to call it a
 * pattern rather than a story. None of that exists until there is history to read, so
 * this is what stands in its place: an invitation lit the way the finished feature will
 * be, rather than a blank panel saying to come back later.
 *
 * It is explicitly not a market call. The bulb's chart climbs because the idea of
 * insight is a chart that climbs, not because this screen has an opinion about a
 * symbol — Vertsai has never done that, and this screen does not start.
 *
 * ─── The desk, and why the copy stands beside it rather than on it ─────────────────
 *
 * Development and Playbook write their copy onto the desk itself, because the wood is
 * the page's own ground and the words are standing on it. This desk is different: the
 * wall behind it is the room's darkest surface, close enough to the product's own
 * ground that the two are nearly one colour, so the copy stands in that wall rather
 * than on the wood — a column beside the desk, not a caption under it.
 *
 * The photograph is not cropped down to make room for that column. It is the same
 * full-bleed plate as the other two hires, still covering the entire section; what
 * changes is only where object-position sends its own empty wall, which is what lets
 * the words sit inside the photograph instead of beside a cropped copy of it.
 */
export function InsightsFirstRun({
  theme,
  accounts,
  account,
  accountHref,
  chooser,
  progress,
  action = { href: "/app/accounts/new", label: "Add an account" },
}: {
  /*
   * The one thing this component is told about the theme, and the only thing it could
   * not work out from tokens: which desk it is standing at. Ink, hairlines, the accent
   * and the button are all tokens that re-point themselves, which is why the branch
   * below reaches only the plate and the veil laid over it.
   */
  theme: Theme;
  accounts: readonly TradingAccount[];
  /** Absent only for a trader with no accounts at all, who gets no chooser. */
  account: TradingAccount | undefined;
  accountHref: (next: { account: string }) => string;
  /**
   * What stands in the header's chooser place: the Insights scope chooser (All accounts or one)
   * when the page has a trader with history still building, or, while Insights loads, the
   * chooser's own box with nothing in it.
   */
  chooser?: React.ReactNode;
  /**
   * How far this scope's history has to go before Insights can begin: closed trades so far, and
   * how many it needs. Absent for a trader with no accounts.
   */
  progress?: { trades: number; needed: number };
  /**
   * Where the next step is: recording trades on the account in view, or adding an account for a
   * trader with none. Defaults to adding an account.
   */
  action?: { href: string; label: string };
}) {
  const light = theme === "light";

  return (
    /*
     * The hero owns the whole window, not the remainder of it.
     *
     * Unlike Development's hero, which sits below a separate header row the page draws
     * first, this section's own header is its first child — there is no external chrome
     * above it to subtract. So its floor is the viewport's own height, full stop, not a
     * height minus a guess at somebody else's header; if a header ever does move above
     * it, this stops being correct and has to change with it, which is the honest
     * trade-off for not guessing a constant today.
     *
     * The negative margins cancel the shell's own right and bottom padding so the plate
     * reaches those edges; the left edge is not cancelled, because nothing here needs to
     * touch the rail. min-h rather than h: a floor, not a fixed size, so a page that
     * somehow needed to grow past one viewport could still scroll instead of clipping.
     */
    <section
      className={cn(
        "relative isolate -mx-5 -mb-24 flex min-h-[max(32rem,100dvh)] flex-col overflow-hidden sm:-mx-10",
        /*
         * ─── Why this section owns the whole width, not just its right bleed ────────
         *
         * The header and the content column each carry their own px-5 sm:px-10 so they
         * land where the shell's padding would have put them; cancelling the shell's own
         * padding here is what lets the plate reach every edge, left included, rather
         * than sitting in a box the shell drew for it.
         *
         * The left edge is where daylight actually broke. The shell's padding used to be
         * left alone on that side, so the strip between the rail and where the wash took
         * over stayed the product's plain white ground — and against the wash's own
         * grey, rgb(204, 210, 216), that is a sixty-level step with nothing to blend it.
         * Ten units did this to Development's dark plate before the fix reached it; here
         * it was forty-eight, and in daylight forty-eight is not a seam, it is a line.
         *
         * In the night theme the same strip was always the ground already, so the step
         * was never there to find — cancelling the padding changes nothing to look at,
         * only where the plate's own left corner happens to sit, which is invisible for
         * the same reason the top blend needs almost no gradient at all.
         */
        light && "bg-[var(--insights-wall)]",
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
         * ─── Why this is object-cover on the section itself, not an oversized box ────
         *
         * A taller box was tried — scaling against a box past the section's own edges
         * so object-position's y would have room to mean something, the way it does
         * when width is the constraining side. It bought the bulb a few correct pixels
         * of height and spent the top of the frame and the whole of the laptop to pay
         * for them: object-cover does not know which of a plate's edges matter, only
         * that some edge has to give, and asked for more zoom than the section needed
         * it gave up content the reference never cropped away. That trade was the
         * wrong one — the frame and the laptop finishing the composition matter more
         * than the bulb's centre landing on an exact row.
         *
         * So the box is the section, plainly, and object-position's y is left at its
         * default for the reason stated where the horizontal one is picked: this box
         * is narrower, relative to its height, than the plate is — 1672 by 941 against
         * a section closer to square — which makes object-cover scale by height alone
         * and leaves the vertical half of the pair nothing to move. Every landmark's
         * row is fixed by that ratio once the width is settled; what is left to choose
         * is only ever the column.
         */
        className="-z-20 object-cover object-[83%_50%]"
        unoptimized={INSIGHTS_ARTWORK_IS_DIRECT}
      />

      {light ? (
        <>
          {/*
           * ─── The day wall's top blend ─────────────────────────────────────────────
           *
           * Measured, this plate's wall near the ceiling is rgb(163, 178, 193) — a cool
           * blue-grey nothing like the product's own rgb(252, 252, 254) ground, the same
           * hundred-odd-level gap Development met and answered the same way: the page
           * wears the wall instead of the plate trying to arrive out of paper.
           *
           * Spent entirely on bare wall. The frame's top edge and the plant are both
           * well below the ceiling band this closes across, so nothing drawn is touched.
           */}
          <div
            aria-hidden="true"
            className="from-[var(--insights-wall)] via-[var(--insights-wall-soft)] absolute inset-0 -z-10 bg-linear-to-b via-6% to-transparent to-16%"
          />

          {/*
           * ─── The day wall's reading wash ──────────────────────────────────────────
           *
           * Weaker than Development's, because this wall does not need to carry as much
           * of the frame — the copy sits inside a column of it rather than running the
           * width of the desk. Full at the left edge, where the column begins, and
           * cleared well before the plant so nothing actually drawn is dimmed.
           */}
          <div
            aria-hidden="true"
            className="from-[var(--insights-wall)] via-[var(--insights-wall-soft)] absolute inset-0 -z-10 bg-linear-to-r via-38% to-[var(--insights-room-veil)] md:via-38% md:to-[var(--insights-room-veil)] xl:via-22% xl:to-transparent xl:to-46%"
          />
        </>
      ) : (
        <>
          {/*
           * ─── The top blend ────────────────────────────────────────────────────────
           *
           * Measured, this plate's own wall is rgb(0, 14, 22) at its darkest and the
           * ground behind the header above it is rgb(0, 17, 25) — three levels apart at
           * most, closer than either Development's or Playbook's plate came without any
           * blend at all. What little there is closes over the top sixth, which is bare
           * wall in this plate too: the frame and the top of the plant both sit below it.
           */}
          <div
            aria-hidden="true"
            className="from-bg absolute inset-0 -z-10 bg-linear-to-b to-transparent to-16%"
          />

          {/*
           * ─── The reading wash ─────────────────────────────────────────────────────
           *
           * The wall this plate is photographed against already reads as the product's
           * own ground — the measurement above is the proof of it — so this is doing
           * almost no colour correction at all. What it is still for is the one place a
           * flat wall cannot help by itself: the plant's leaf catches the bulb's light
           * at the column's own right edge, and without this the brightest leaf in the
           * frame would sit directly behind the last word of a line.
           *
           * It and the top blend are the same colour on purpose: two layers of one
           * ground can only ever add up to more of that ground, so there is no line to
           * find where the vertical one ends and this one begins.
           */}
          <div
            aria-hidden="true"
            className="from-bg via-bg/85 absolute inset-0 -z-10 bg-linear-to-r via-38% to-[var(--insights-room-veil)] md:via-38% md:to-[var(--insights-room-veil)] xl:via-22% xl:to-transparent xl:to-46%"
          />
        </>
      )}

      {/*
       * On a phone the copy runs the plate's full width, so no left-to-right wash can keep the
       * mug and notebook from sitting behind the meter and the lines under it: the plate is held
       * back as a whole there, still visible, never behind words at full strength.
       */}
      <div aria-hidden="true" className="bg-bg/75 absolute inset-0 -z-10 md:hidden" />

      {/*
       * The header row: the account chooser and nothing beside it. Insights reads one
       * account's own trade history — a different account is a different history to
       * read, the same reasoning Calendar and Development already scope by — so the
       * control is real rather than a drawing of one, and it is the only thing this row
       * holds. The reference sets no page title beside it; the heading below already
       * names the section, and a second "Insights" above it would only repeat the word.
       */}
      <header className="relative flex items-start justify-end px-5 pt-6 sm:px-10">
        {/*
         * A trader with no accounts gets no chooser, because there is nothing to choose
         * between and an empty control is furniture.
         */}
        {chooser ?? (account ? (
          <CalendarAccountSelect accounts={accounts} account={account} href={accountHref} />
        ) : null)}
      </header>

      {/*
       * The copy column, set against the wall rather than the desk. It takes the space
       * the header leaves rather than a fixed offset, so it is centred in whatever room
       * a given window actually has — which on the reference's own frame lands it a
       * little above true centre, because the header above it and the empty desk below
       * it are not the same height.
       */}
      <div className="relative flex flex-1 items-center px-5 sm:px-10">
        <div className="max-w-[26rem] pt-0 pb-20 md:max-w-[20rem] xl:max-w-[26rem]">
          {/*
           * The rule above the eyebrow is the reference's own, and it is drawn rather
           * than written — a short hairline the type hangs from. In accent, not the
           * neutral hairline Development and Playbook use: this plate's rules are the
           * same green as the word "Insights" itself, not a division of the wall.
           */}
          <span aria-hidden="true" className="bg-accent mb-8 block h-px w-10" />

          {/* Accent on the dark desk; on the day wall, where the accent is 1.5:1 against the plate, the ink tone with the accent rule above it. */}
          <p className="label text-accent-ink in-[[data-theme=light]]:text-text/75">Insights</p>

          <h1 className="text-text mt-9 text-[clamp(1.875rem,3.6vw,2.75rem)] leading-[1.12] font-bold tracking-[-0.03em]">
            Turn your
            <br />
            data into
            <br />
            {/* The word the whole screen is named for is the one word in accent. */}
            <span className="text-accent-ink">Insights</span>
          </h1>

          <p className="text-muted mt-6 max-w-[19.5rem] text-[1.0625rem] leading-[1.6]">
            Discover patterns, spot opportunities, and make smarter trading decisions.
          </p>

          {/*
           * ─── The one action ──────────────────────────────────────────────────────────
           *
           * What moves the trader toward their first Insight: recording trades on the account in
           * view (or adding an account, for a trader with none). A real link, never a button that
           * looks pressable and does nothing.
           */}
          {/* The same primary action every first run uses (Finance, Accounts): one button family across Vertsai. */}
          <ButtonLink href={action.href} variant="primary" size="lg" className="mt-10 h-[3.25rem] gap-3 rounded-lg! px-8 text-[1.0625rem] font-bold!">
            <Plus className="size-4 shrink-0" strokeWidth={3} aria-hidden="true" />
            {action.label}
          </ButtonLink>

          {/*
           * Where the history stands: closed trades so far against what Insights needs to say
           * anything with confidence (lib/insights/directive), one step per trade.
           */}
          {progress ? (
            <div className="mt-6 max-w-[19.5rem]">
              <div className="flex gap-[3px]" role="img" aria-label={`${Math.min(progress.trades, progress.needed)} of ${progress.needed} closed trades`}>
                {Array.from({ length: progress.needed }, (_, i) => (
                  <span key={i} className={cn("h-1.5 flex-1 rounded-full", i < progress.trades ? "bg-accent" : "bg-text/15")} />
                ))}
              </div>
              <p className="text-muted mt-3 text-small text-pretty">
                {progress.trades === 0
                  ? `Insights begin at ${progress.needed} closed trades. None in this view yet.`
                  : `${progress.trades} of ${progress.needed} closed trades. ${Math.max(0, progress.needed - progress.trades)} more and Vertsai starts looking for patterns.`}
              </p>
              <Link
                href="/app/trades/import"
                className="text-muted hover:text-text focus-visible:outline-accent-ink mt-1 inline-flex min-h-10 items-center gap-1.5 rounded-md text-small font-medium underline-offset-4 transition-colors duration-150 hover:underline focus-visible:outline-2"
              >
                <Upload className="size-3.5" strokeWidth={2} aria-hidden="true" />
                Or import trades from a file
              </Link>
            </div>
          ) : null}

          <span aria-hidden="true" className="bg-accent mt-10 block h-px w-10" />

          <p className="text-muted mt-8 text-[0.9375rem] italic">
            Small insights.
            <br />
            Big progress.
          </p>

          <span aria-hidden="true" className="bg-accent mt-6 ml-8 block h-px w-12" />
        </div>
      </div>
    </section>
  );
}
