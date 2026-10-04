import Link from "next/link";
import { ArrowLeft } from "lucide-react";

/*
 * The coaching brief's frame, shared by the page (app/app/ai-coach/brief/page.tsx) and its
 * loading screen, so what the loading screen draws is the page's own geometry rather than a
 * copy of it that can drift: the column, the grid, the heading's type, the brief's card, and
 * the two ways back to Coach that a confirmed brief shows.
 */

export const BRIEF_PAGE = "mx-auto w-full max-w-[75rem] pt-6 lg:pt-10";

export const BRIEF_GRID =
  "mt-4 grid gap-10 lg:mt-8 lg:grid-cols-[minmax(0,1fr)_19rem] lg:items-start xl:grid-cols-[minmax(0,1fr)_21rem] xl:gap-16";

export const BRIEF_HEADING = "text-[clamp(2rem,3vw+0.6rem,3.25rem)] leading-[1.05] font-semibold tracking-[-0.035em]";

export const BRIEF_INTRO = "text-muted mt-3 max-w-[34rem] text-body";

export const BRIEF_CARD =
  "border-line-strong bg-surface mt-8 max-w-[44rem] rounded-3xl border p-6 shadow-[0_28px_70px_-40px_rgba(7,29,39,0.28)] sm:p-9";

/* min-w-0: under the card (narrower than lg) the column is shared, and a long name must not widen it. */
export const BRIEF_ASIDE = "min-w-0 lg:sticky lg:top-10 lg:pt-24";

export const BRIEF_NOTE = "text-muted mt-8 text-small leading-relaxed";

export const ACCENT_TEXT = "text-accent in-[[data-environment=depth][data-theme=light]]:text-accent-deep";

/** The portrait and the coach's signature: side by side under the card, stacked beside it. */
export const SIGNATURE_ROW = "flex items-center gap-4 lg:block";

export const SIGNATURE_TEXT = "min-w-0 lg:mt-5";

/* A name may be up to 40 letters with no space in it; it wraps rather than run off a phone. */
export const SIGN_OFF = "font-hand text-text text-[1.875rem] leading-[1.15] break-words";

/** A confirmed brief's heading. Before confirmation the page greets the trader instead. */
export const CONFIRMED_BRIEF_HEADING = "Your coaching brief";

/** The end of setup's heading, with the coach's name in `coach`. */
export function SetupBriefHeading({ coach }: { coach: React.ReactNode }) {
  return (
    <>
      <span className={ACCENT_TEXT}>{coach}</span> is ready.
    </>
  );
}

/** The end of setup's line under the heading. */
export function SetupBriefIntro() {
  return <p className={BRIEF_INTRO}>Here is your coaching brief. Read it through, and change anything that isn&apos;t quite right.</p>;
}

/** A confirmed brief's line under the heading, with the coach's name in `coach`. */
export function ConfirmedBriefIntro({ coach }: { coach: React.ReactNode }) {
  return (
    <p className={BRIEF_INTRO}>
      What you&apos;ve told {coach}. Change any part of it whenever you like.
    </p>
  );
}

/** The note under the coach's signature, with the coach's name in `coach`. */
export function BriefNote({ coach }: { coach: React.ReactNode }) {
  return (
    <p className={BRIEF_NOTE}>
      Coaching sessions open as Vertsai Coach comes online. {coach} will work from your trades, Playbook and
      Development, and you can change this brief anytime.
    </p>
  );
}

/** The row above a confirmed brief: back to Coach. */
export function BriefBackLink() {
  return (
    <Link
      href="/app/ai-coach"
      className="text-muted hover:text-text focus-visible:ring-accent/60 -ml-2 inline-flex h-10 items-center gap-2 rounded-full px-2 text-small transition-colors focus-visible:ring-2 focus-visible:outline-none"
    >
      <ArrowLeft className="size-4" aria-hidden="true" />
      Vertsai Coach
    </Link>
  );
}

/** A confirmed brief's way out, under the signature. */
export function BriefReturnLink() {
  return (
    <Link
      href="/app/ai-coach"
      className="border-line-strong hover:bg-surface-raised focus-visible:ring-accent/60 mt-6 inline-flex h-12 items-center justify-center gap-2 rounded-full border px-6 text-body font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none"
    >
      Back to Vertsai Coach
    </Link>
  );
}
