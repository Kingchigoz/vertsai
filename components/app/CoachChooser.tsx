"use client";

import { useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { ArrowRight, UsersRound } from "lucide-react";

import { cn } from "@/lib/cn";
import { COACHES, type CoachId } from "@/lib/coach";
import type { Theme } from "@/lib/theme";
import coachFemaleDark from "@/public/brand/coach-female.png";
import coachFemaleLight from "@/public/brand/coach-female-light.png";
import coachMaleDark from "@/public/brand/coach-male.png";
import coachMaleLight from "@/public/brand/coach-male-light.png";

const COACH_ART = {
  male: {
    dark: { imported: coachMaleDark, direct: "/brand/coach-male.png" },
    light: { imported: coachMaleLight, direct: "/brand/coach-male-light.png" },
  },
  female: {
    dark: { imported: coachFemaleDark, direct: "/brand/coach-female.png" },
    light: { imported: coachFemaleLight, direct: "/brand/coach-female-light.png" },
  },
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
 * ─── What Continue does, and what it does not ─────────────────────────────────────
 *
 * It carries the choice in the address. That is a real behaviour rather than a placeholder —
 * the selection survives a reload and can be sent to someone — and it is the exact seam a
 * stored preference will replace: the page already reads an incoming coach, so when there is
 * somewhere to keep it, only the destination of this one call changes. Nothing is persisted
 * here, because there is nothing yet to persist into.
 */
export function CoachChooser({
  initial,
  theme,
}: {
  initial: CoachId | null;
  /* Which of the two card renders to fetch — see the note on Coach.artLight. */
  theme: Theme;
}) {
  const router = useRouter();
  const [chosen, setChosen] = useState<CoachId | null>(initial);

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
    <div className="flex min-h-0 flex-col xl:h-full">
      <fieldset className="min-h-0 border-0 p-0 xl:flex-1">
        <legend className="sr-only">Choose your coach</legend>

        <div className="flex flex-col items-center justify-center gap-6 sm:flex-row sm:items-stretch xl:h-full xl:min-h-0 xl:items-center">
          {COACHES.map((coach) => {
            const selected = chosen === coach.id;
            const artwork = COACH_ART[coach.id][theme];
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
                  {coach.name}. {coach.tagline}
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>

      <p className="border-line-strong bg-surface text-muted mx-auto mt-6 flex w-full max-w-[42rem] shrink-0 items-center justify-center gap-3 rounded-xl border px-5 py-3.5 text-small">
        <UsersRound className="text-muted size-[18px] shrink-0" strokeWidth={1.75} aria-hidden="true" />
        You can change your coach anytime in settings.
      </p>

      <div className="mt-5 flex shrink-0 justify-center pb-1">
        <button
          type="button"
          disabled={chosen === null}
          onClick={() => chosen && router.push(`/app/ai-coach?coach=${chosen}`)}
          className={cn(
            "inline-flex h-14 w-full max-w-[21rem] items-center justify-center gap-2.5 rounded-xl text-[1.0625rem] font-semibold transition-opacity duration-150",
            chosen === null
              ? "bg-surface-raised text-faint cursor-not-allowed"
              : "bg-accent text-on-accent hover:opacity-90",
          )}
        >
          Continue
          <ArrowRight className="size-5" strokeWidth={2.5} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
