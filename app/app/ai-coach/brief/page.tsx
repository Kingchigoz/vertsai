import { redirect } from "next/navigation";
import { ArrowRight } from "lucide-react";

import {
  ACCENT_TEXT,
  BRIEF_ASIDE,
  BRIEF_CARD,
  BRIEF_GRID,
  BRIEF_HEADING,
  BRIEF_PAGE,
  BriefBackLink,
  BriefNote,
  BriefReturnLink,
  CONFIRMED_BRIEF_HEADING,
  ConfirmedBriefIntro,
  SIGNATURE_ROW,
  SIGNATURE_TEXT,
  SIGN_OFF,
  SetupBriefHeading,
  SetupBriefIntro,
} from "@/components/app/coach/CoachBriefChrome";
import { BriefEntrySettled } from "@/components/app/coach/CoachBriefEntry";
import { CoachBriefSheet } from "@/components/app/coach/CoachBriefSheet";
import { CoachPortrait } from "@/components/app/coach/CoachPortrait";
import { getSessionUser } from "@/lib/auth/session";
import { cn } from "@/lib/cn";
import { coachById } from "@/lib/coach";
import { getCoachProfile } from "@/lib/firestore/coach";

import { confirmBriefAction } from "../actions";
import { briefDestination } from "./brief-destination";

export const metadata = { title: "Your coaching brief · Vertsai Coach" };

/**
 * The coaching brief.
 *
 * The first time, this is the end of setup: everything the trader said, as a few sentences
 * their coach signs, with one way in. Afterwards it is where the brief lives, and where any
 * part of it is changed. Either way it only ever shows the trader's own answers. It says
 * plainly that coaching sessions are still to come, because they are.
 */
export default async function CoachBriefPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login?next=%2Fapp%2Fai-coach");

  const profile = await getCoachProfile(user.uid);
  /* The stored profile alone decides; nothing the browser sends takes part (brief-destination). */
  const destination = briefDestination(profile);
  if ("redirect" in destination) redirect(destination.redirect);
  const coach = coachById(profile.coachId)!;

  const confirmed = destination.presentation === "completed";
  const name = profile.preferredName ?? "";

  return (
    <div className={BRIEF_PAGE}>
      <BriefEntrySettled />
      {confirmed ? <BriefBackLink /> : null}

      <div className={BRIEF_GRID}>
        <div className="min-w-0">
          <h1 className={BRIEF_HEADING}>
            {confirmed ? CONFIRMED_BRIEF_HEADING : <SetupBriefHeading coach={coach.displayName} />}
          </h1>
          {confirmed ? <ConfirmedBriefIntro coach={coach.displayName} /> : <SetupBriefIntro />}

          <article aria-label="Your coaching brief" className={BRIEF_CARD}>
            <CoachBriefSheet profile={profile} mode="final" />
          </article>
        </div>

        {/* ── the coach's signature, and the way in ────────────────────────────── */}
        <aside className={BRIEF_ASIDE}>
          <div className={SIGNATURE_ROW}>
            <CoachPortrait coach={coach} size={88} />
            <div className={SIGNATURE_TEXT}>
              <p className={SIGN_OFF}>{coach.lines.signOff(name)}</p>
              <svg viewBox="0 0 120 18" className={cn("mt-1.5 h-4 w-[7rem]", ACCENT_TEXT)} aria-hidden="true" fill="none">
                <path
                  d="M2 11C26 4 74 2 114 5"
                  stroke="currentColor"
                  strokeWidth="3.5"
                  strokeLinecap="round"
                  pathLength={1}
                  strokeDasharray="1"
                  className="motion-safe:animate-trace"
                />
                <path
                  d="M16 16C38 11 76 10 104 12"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  opacity="0.75"
                  pathLength={1}
                  strokeDasharray="1"
                  className="motion-safe:animate-trace [animation-delay:200ms]"
                />
              </svg>
              <p className="text-faint mt-1 text-small">{coach.displayName}, your Vertsai Coach</p>
            </div>
          </div>

          <BriefNote coach={coach.displayName} />

          {confirmed ? (
            <BriefReturnLink />
          ) : (
            <form
              action={confirmBriefAction}
              className="bg-bg/95 border-line sticky bottom-0 z-10 -mx-5 mt-6 border-t px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-sm sm:static sm:mx-0 sm:border-0 sm:bg-transparent sm:p-0 sm:backdrop-blur-none"
            >
              <button
                type="submit"
                className="from-accent to-accent-deep text-on-accent hover:from-accent-light hover:to-accent ease-out-soft inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-linear-to-r px-7 text-body font-semibold transition-colors active:translate-y-px sm:w-auto lg:w-full"
              >
                Enter Vertsai Coach
                <ArrowRight className="size-[18px]" strokeWidth={2.25} aria-hidden="true" />
              </button>
            </form>
          )}
        </aside>
      </div>
    </div>
  );
}
