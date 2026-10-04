"use client";

import { useActionState, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, UsersRound } from "lucide-react";

import { chooseCoachAction, type StageFormState } from "@/app/app/ai-coach/actions";
import { briefEntryClick } from "@/components/app/coach/CoachBriefEntry";
import type { BriefPresentation } from "@/components/app/coach/brief-entry";
import { cn } from "@/lib/cn";
import { COACHES, coachById, type CoachId } from "@/lib/coach";
import coachNora from "@/public/brand/coach-nora.png";
import coachTheo from "@/public/brand/coach-theo.png";

/**
 * One image per coach, in both themes.
 *
 * There is no theme key here on purpose. This used to hold a dark render and a light one
 * and pick between them, which meant turning the lights on changed the character rather
 * than the room — the coach a trader chose looked like a different person. The theme is
 * for the surfaces around the card; the card itself is the approved artwork, always.
 */
const COACH_ART = {
  male: { imported: coachTheo, direct: "/brand/coach-theo.png" },
  female: { imported: coachNora, direct: "/brand/coach-nora.png" },
} as const;

const FIXED_ARTWORK_IS_DIRECT = process.env.NODE_ENV === "development";

/**
 * Choosing the coach who sits beside you.
 *
 * ─── What the cards are ───────────────────────────────────────────────────────────
 *
 * Each is the artwork and nothing else. The name and the three words under it are lettered
 * into the picture already, so drawing them again underneath would say everything twice and
 * leave the card looking like a photograph with a caption bolted on. What the markup adds is
 * the part a picture cannot carry: a real radio control, a name for anyone who cannot see
 * it, and a selected state.
 *
 * ─── Why radios and not buttons ───────────────────────────────────────────────────
 *
 * Because that is what this is — one choice from two, and never neither once made. Native
 * inputs give arrow-key movement between the options, a group a screen reader announces as
 * a group, and correct behaviour from the keyboard, none of which a pair of divs with click
 * handlers gets without being rebuilt badly. The input itself is invisible; the card is its
 * label, which is why the whole card is clickable.
 *
 * ─── What Continue does ───────────────────────────────────────────────────────────
 *
 * It saves the choice and carries on into setup, or back to the brief when the trader came
 * here to change coach. Only the coach's id is kept; the name on the button and the card
 * comes from the catalogue.
 *
 * ─── On a phone ───────────────────────────────────────────────────────────────────
 *
 * The cards stack, each a screen tall, so Continue stays in a slim bar at the foot of the
 * screen while they scroll past, and comes to rest under them. It is on the page's own
 * ground, takes its own space, and covers nothing.
 */
export function CoachChooser({
  initial,
  mode,
  briefPresentation = null,
}: {
  initial: CoachId | null;
  mode: "start" | "resume" | "change";
  /** Changing coach: the brief keeping things as they are returns to, as the page read the profile. Presentation only. */
  briefPresentation?: BriefPresentation | null;
}) {
  const [chosen, setChosen] = useState<CoachId | null>(initial);
  const [state, formAction, pending] = useActionState<StageFormState, FormData>(chooseCoachAction, { errors: {} });
  const name = coachById(chosen)?.displayName ?? null;

  return (
    /*
     * A column that fills whatever height it is given.
     *
     * The cards take the slack and the two controls under them keep their own size, so on a
     * wide screen the whole choice lands inside the viewport without anything being cut off
     * or scrolled to. Narrower than that there is no height to divide up and everything falls
     * back to stacking at its natural size — which is why every rule here is tied to the same
     * breakpoint the page's own height is, and not one below it.
     */
    <form action={formAction} className="flex min-h-0 flex-col xl:h-full">
      <fieldset className="min-h-0 border-0 p-0 xl:flex-1">
        <legend className="sr-only">Choose your coach</legend>

        <div className="flex flex-col items-center justify-center gap-6 sm:flex-row sm:items-stretch xl:h-full xl:min-h-0 xl:items-center">
          {COACHES.map((coach) => {
            const selected = chosen === coach.id;
            const artwork = COACH_ART[coach.id];
            return (
              <label
                key={coach.id}
                className={cn(
                  /*
                   * Sized from its height once there is a height to size from, so the picture
                   * is never squeezed: the aspect ratio fixes the width and the artwork keeps
                   * its own proportions at every viewport. The cap stops it growing past the
                   * size the design draws it at on a tall screen, and the floor is the more
                   * important half of the pair — the card is the page, so on a short window it
                   * holds its size and lets the page scroll rather than shrinking towards a
                   * thumbnail. Between them the card has a height at every viewport, which is
                   * what stops a height that fails to resolve from ever reading as zero.
                   */
                  "group relative block w-full cursor-pointer overflow-hidden rounded-3xl border transition-[border-color,box-shadow] duration-200",
                  "aspect-[454/525] sm:w-auto sm:max-w-[28rem] sm:flex-1",
                  "xl:h-full xl:max-h-[34rem] xl:min-h-[19rem] xl:w-auto xl:flex-none",
                  "focus-within:ring-accent/70 focus-within:ring-2 focus-within:ring-offset-0",
                  /*
                   * Chosen. What that looks like belongs to the environment: a glow reads on
                   * a dark ground and does nothing on paper, where a lift is what the eye
                   * takes for "in front".
                   */
                  selected
                    ? "border-accent shadow-[var(--coach-card-selected)]"
                    : "border-line-strong hover:border-muted/50",
                )}
              >
                <input
                  type="radio"
                  name="coach"
                  value={coach.id}
                  checked={selected}
                  onChange={() => setChosen(coach.id)}
                  /* Also on click: a card tapped before the page woke up is already checked, and a checked radio sends no change. */
                  onClick={() => setChosen(coach.id)}
                  className="sr-only"
                />

                {/*
                 * The artwork is the card. It is portrait and the frame is a little wider
                 * than it is tall, so it covers rather than fits — a letterboxed coach with
                 * bars above and below would read as a picture in a box instead of the card
                 * the design has. The crop is taken off the top, where there is only sky.
                 */}
                <span className="relative block h-full w-full">
                  <Image
                    src={FIXED_ARTWORK_IS_DIRECT ? artwork.direct : artwork.imported}
                    alt={coach.alt}
                    fill
                    sizes="(min-width: 640px) 28rem, 90vw"
                    className="object-cover object-[50%_35%]"
                    priority
                    unoptimized={FIXED_ARTWORK_IS_DIRECT}
                  />
                </span>

                {/* Said, not drawn: the card already shows its name. */}
                <span className="sr-only">
                  {coach.displayName}. {coach.tagline}
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>

      {mode === "change" ? null : (
        <p className="border-line-strong bg-surface text-muted mx-auto mt-6 flex w-full max-w-[42rem] shrink-0 items-center justify-center gap-3 rounded-xl border px-5 py-3.5 text-small">
          <UsersRound className="text-muted size-[18px] shrink-0" strokeWidth={1.75} aria-hidden="true" />
          You can switch coach later, from your coaching brief.
        </p>
      )}

      {/* Which coach is chosen, said once to a screen reader whenever it changes. */}
      <p className="sr-only" aria-live="polite">
        {name ? `${name} selected.` : ""}
      </p>

      <div className="bg-bg/95 border-line sticky bottom-0 z-10 -mx-5 mt-5 flex shrink-0 flex-col items-center gap-2 border-t px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-sm sm:static sm:mx-0 sm:border-0 sm:bg-transparent sm:px-0 sm:pt-0 sm:pb-1 sm:backdrop-blur-none">
        {state.failed ? (
          <p role="alert" className="text-error text-small">
            {state.failed}
          </p>
        ) : null}
        <button
          type="submit"
          disabled={chosen === null || pending}
          className={cn(
            "inline-flex h-14 w-full max-w-[21rem] items-center justify-center gap-2.5 rounded-xl text-[1.0625rem] font-semibold transition-opacity duration-150",
            chosen === null || pending
              ? "bg-surface-raised text-faint cursor-not-allowed"
              : "bg-accent text-on-accent hover:opacity-90 active:translate-y-px",
          )}
        >
          {pending
            ? "Saving…"
            : mode === "change"
              ? name
                ? `Coach with ${name}`
                : "Choose a coach"
              : mode === "resume"
                ? "Continue setup"
                : name
                  ? `Continue with ${name}`
                  : "Continue"}
          {pending ? null : <ArrowRight className="size-5" strokeWidth={2.5} aria-hidden="true" />}
        </button>
        {mode === "change" ? (
          <Link
            href="/app/ai-coach/brief"
            onClick={briefPresentation ? briefEntryClick(briefPresentation) : undefined}
            className="text-muted hover:text-text focus-visible:ring-accent/60 inline-flex min-h-11 items-center rounded-md px-2 text-small underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:outline-none"
          >
            Keep things as they are
          </Link>
        ) : null}
      </div>
    </form>
  );
}
