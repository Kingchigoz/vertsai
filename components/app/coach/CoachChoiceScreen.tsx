import {
  CalendarDays,
  Compass,
  MessageCircleHeart,
  Target,
  UserRound,
  type LucideIcon,
} from "lucide-react";

import { CoachChooser } from "@/components/app/CoachChooser";
import type { BriefPresentation } from "@/components/app/coach/brief-entry";
import { SkeletonLine } from "@/components/ui/FormSkeleton";
import { cn } from "@/lib/cn";
import type { CoachId } from "@/lib/coach";

/**
 * The choice of coach, as one screen: shared by the first step of setup (/choose) and by
 * changing coach from the brief (/coach). Two routes, so each loads behind a skeleton that
 * says the right thing; one composition, so the two never drift apart.
 *
 * ─── The right-hand column ────────────────────────────────────────────────────────
 *
 * It says what setting up a coach involves, so the choice is not made blind. It lists only
 * what the next few screens ask, never what the coach will one day do: the coaching itself
 * is still to come, and this screen does not pretend otherwise. It drops below the cards on
 * a narrow screen, where there is no beside.
 */
const SETUP_OUTLINE: { icon: LucideIcon; label: string }[] = [
  { icon: UserRound, label: "What your coach calls you" },
  { icon: Target, label: "What a good year looks like" },
  { icon: Compass, label: "What you'd like help with" },
  { icon: MessageCircleHeart, label: "How you like to be coached" },
  { icon: CalendarDays, label: "When you'd like to hear from them" },
];

export type ChoiceMode = "start" | "resume" | "change";

export function CoachChoiceScreen({
  mode,
  chosen,
  briefPresentation = null,
}: {
  mode: ChoiceMode;
  chosen: CoachId | null;
  /** Changing coach: which brief keeping things as they are returns to, as the page read the profile. Presentation only. */
  briefPresentation?: BriefPresentation | null;
}) {
  /*
   * The choice reads no theme. It used to, for the sole purpose of deciding which render of
   * the coach to show; the coach is the same picture in both themes now, so the question is
   * gone. The surfaces around the card still change; they do it in CSS.
   */
  return (
    /*
     * A single emerald breath behind the choice, the way the design lights the middle of the
     * page. It is a background, so it is behind everything and catches no clicks.
     */
    /*
     * The whole choice, inside one screen.
     *
     * Once the two columns are side by side there is a known height to work with, so the page
     * takes exactly the viewport — cancelling the shell's bottom padding, which is meant for
     * pages that scroll — and hands the leftover to the cards.
     *
     * The fit is tied to the same breakpoint as the two-column grid, and that is the whole
     * point rather than a detail. A percentage height can only resolve against a track that
     * has a height of its own. In one column the cards' row and the reference column's row
     * are both sized by their content, so `h-full` asks a track how tall it is while that
     * track is still waiting on this answer; the chain bottoms out at nothing and the cards
     * disappear. Two columns means one row, the row is the viewport, and every height below
     * it resolves. Narrower than that, the page is an ordinary scrolling column again.
     *
     * Nothing here clips, either. If the arithmetic ever fails to fit, the page must overflow
     * where it can be scrolled to rather than swallow the thing it exists to show.
     */
    <div className="relative xl:-mb-24 xl:h-dvh">
      <div
        aria-hidden="true"
        className="from-accent/6 pointer-events-none absolute inset-x-0 -top-10 h-[34rem] bg-[radial-gradient(60%_60%_at_50%_0%,var(--tw-gradient-from),transparent_70%)]"
      />

      <div className="relative mx-auto grid w-full max-w-[1340px] gap-8 pt-6 pb-10 xl:h-full xl:grid-cols-[minmax(0,1fr)_13rem] xl:grid-rows-[minmax(0,1fr)] xl:gap-14 xl:pb-4">
        <div className="flex min-h-0 min-w-0 flex-col xl:h-full">
          <header className="shrink-0 text-center">
            <p className="label text-faint">{mode === "change" ? "Your coach" : "Welcome to"}</p>
            <h1 className="mt-2 text-[clamp(2rem,3.6vw+0.5rem,3.75rem)] leading-[1.02] font-bold tracking-[-0.035em]">
              {mode === "change" ? (
                <>
                  Change your <span className="text-accent in-[[data-environment=depth][data-theme=light]]:text-accent-deep">coach</span>
                </>
              ) : (
                <>
                  Vertsai <span className="text-accent in-[[data-environment=depth][data-theme=light]]:text-accent-deep">Coach</span>
                </>
              )}
            </h1>
            <p className="mt-2.5 text-body">
              {mode === "change"
                ? "Your brief stays as it is. Only who coaches you changes."
                : mode === "resume"
                  ? "Your setup is saved. Carry on where you left off."
                  : "Choose the coach you\u2019d like beside you as you develop as a trader."}
            </p>
          </header>

          <div className="mx-auto mt-6 flex min-h-0 w-full max-w-[58rem] flex-1 flex-col">
            <CoachChooser initial={chosen} mode={mode} briefPresentation={briefPresentation} />
          </div>
        </div>

        {/* ── what the coach is for ──────────────────────────────────────── */}
        <aside className="min-w-0 overflow-hidden xl:pt-4">
          <p className="font-hand text-text text-[2.125rem] leading-[1.12]">
            Same Discipline.
            <br />A Brighter
            <br />
            Tomorrow.
          </p>
          <Underscore />

          {/* Changing coach sets nothing up: the brief is already written. */}
          <p className={cn("label text-faint mt-10", mode === "change" && "hidden")}>What you&rsquo;ll set up</p>
          <ul className={cn("mt-5 space-y-[1.4rem]", mode === "change" && "hidden")}>
            {SETUP_OUTLINE.map(({ icon: Icon, label }) => (
              <li key={label} className="flex items-start gap-3.5">
                <Icon className="text-accent mt-px size-[22px] shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span className="text-small leading-snug">{label}</span>
              </li>
            ))}
          </ul>

          <figure className="mt-12 m-0">
            <blockquote className="font-hand text-muted text-[1.625rem] leading-[1.22]">
              &ldquo;A better trader is a more intentional you.&rdquo;
            </blockquote>
            <figcaption className="label text-faint mt-3">Vertsai</figcaption>
          </figure>
        </aside>
      </div>
    </div>
  );
}

/**
 * Changing coach, while it loads: the choice's own shape under the heading a trader with a
 * coach expects, never the first-run welcome.
 */
export function CoachChangeSkeleton() {
  return (
    <div data-route-loading="Change your coach" role="status" aria-live="polite" className="relative xl:-mb-24 xl:h-dvh">
      <span className="sr-only">Loading…</span>
      <div aria-hidden="true" className="relative mx-auto grid w-full max-w-[1340px] gap-8 pt-6 pb-10 motion-safe:animate-pulse xl:h-full xl:grid-cols-[minmax(0,1fr)_13rem] xl:gap-14 xl:pb-4">
        <div className="flex min-h-0 min-w-0 flex-col">
          <header className="shrink-0 text-center">
            <p className="label text-faint">Your coach</p>
            <h1 className="mt-2 text-[clamp(2rem,3.6vw+0.5rem,3.75rem)] leading-[1.02] font-bold tracking-[-0.035em]">
              Change your <span className="text-accent in-[[data-environment=depth][data-theme=light]]:text-accent-deep">coach</span>
            </h1>
            <SkeletonLine className="mx-auto mt-4 h-3 w-full max-w-md" />
          </header>
          <div className="mx-auto mt-6 flex min-h-0 w-full max-w-[58rem] flex-1 flex-col">
            <div className="flex flex-col items-center justify-center gap-6 sm:flex-row sm:items-stretch xl:min-h-0 xl:flex-1">
              {[0, 1].map((card) => (
                <div key={card} className="border-line-strong bg-surface/50 aspect-[454/525] w-full rounded-3xl border sm:max-w-[28rem] sm:flex-1" />
              ))}
            </div>
            <SkeletonLine className="mx-auto mt-5 h-14 w-full max-w-[21rem] rounded-xl" />
          </div>
        </div>
        <aside className="hidden min-w-0 xl:block xl:pt-4">
          <SkeletonLine className="h-8 w-40" />
          <SkeletonLine className="mt-3 h-8 w-32" />
        </aside>
      </div>
    </div>
  );
}

/**
 * The brand's underline stroke.
 *
 * Two quick tapering sweeps, the mark that sits beneath the hand-lettering everywhere in
 * Vertsai's artwork. Drawn rather than imported because it is two curves, and an image of
 * two curves would not take the accent colour.
 */
function Underscore() {
  return (
    <svg viewBox="0 0 120 18" className="text-accent mt-2.5 h-5 w-[8.5rem]" aria-hidden="true" fill="none">
      <path d="M2 11C26 4 74 2 114 5" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" />
      <path d="M16 16C38 11 76 10 104 12" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" opacity="0.75" />
    </svg>
  );
}
