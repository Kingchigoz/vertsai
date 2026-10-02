import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, ArrowRight } from "lucide-react";

import { CoachBriefSheet } from "@/components/app/coach/CoachBriefSheet";
import { CoachPortrait } from "@/components/app/coach/CoachPortrait";
import { getSessionUser } from "@/lib/auth/session";
import { cn } from "@/lib/cn";
import { coachById, firstIncompleteStage } from "@/lib/coach";
import { getCoachProfile } from "@/lib/firestore/coach";

import { confirmBriefAction } from "../actions";

export const metadata = { title: "Your coaching brief · Vertsai Coach" };

const ACCENT_TEXT = "text-accent in-[[data-environment=depth][data-theme=light]]:text-accent-deep";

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
  const coach = coachById(profile.coachId);
  if (!coach) redirect("/app/ai-coach/choose");
  const next = firstIncompleteStage(profile);
  if (next) redirect(`/app/ai-coach/setup?stage=${next}`);

  const confirmed = profile.completedAt !== null;
  const name = profile.preferredName ?? "";

  return (
    <div className="mx-auto w-full max-w-[75rem] pt-6 lg:pt-10">
      {confirmed ? (
        <Link
          href="/app/ai-coach"
          className="text-muted hover:text-text focus-visible:ring-accent/60 -ml-2 inline-flex h-10 items-center gap-2 rounded-full px-2 text-small transition-colors focus-visible:ring-2 focus-visible:outline-none"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          Vertsai Coach
        </Link>
      ) : null}

      <div className="mt-4 grid gap-10 lg:mt-8 lg:grid-cols-[minmax(0,1fr)_19rem] lg:items-start xl:grid-cols-[minmax(0,1fr)_21rem] xl:gap-16">
        <div className="min-w-0">
          <h1 className="text-[clamp(2rem,3vw+0.6rem,3.25rem)] leading-[1.05] font-semibold tracking-[-0.035em]">
            {confirmed ? (
              "Your coaching brief"
            ) : (
              <>
                <span className={ACCENT_TEXT}>{coach.displayName}</span> is ready.
              </>
            )}
          </h1>
          <p className="text-muted mt-3 max-w-[34rem] text-body">
            {confirmed
              ? `What you've told ${coach.displayName}. Change any part of it whenever you like.`
              : "Here is your coaching brief. Read it through, and change anything that isn't quite right."}
          </p>

          <article
            aria-label="Your coaching brief"
            className="border-line-strong bg-surface mt-8 max-w-[44rem] rounded-3xl border p-6 shadow-[0_28px_70px_-40px_rgba(7,29,39,0.28)] sm:p-9"
          >
            <CoachBriefSheet profile={profile} mode="final" />
          </article>
        </div>

        {/* ── the coach's signature, and the way in ────────────────────────────── */}
        <aside className="lg:sticky lg:top-10 lg:pt-24">
          <div className="flex items-center gap-4 lg:block">
            <CoachPortrait coach={coach} size={88} />
            <div className="lg:mt-5">
              <p className="font-hand text-text text-[1.875rem] leading-[1.15]">{coach.lines.signOff(name)}</p>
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

          <p className="text-muted mt-8 text-small leading-relaxed">
            Coaching sessions open as Vertsai Coach comes online. {coach.displayName} will work from your trades,
            Playbook and Development, and you can change this brief anytime.
          </p>

          {confirmed ? (
            <Link
              href="/app/ai-coach"
              className="border-line-strong hover:bg-surface-raised focus-visible:ring-accent/60 mt-6 inline-flex h-12 items-center justify-center gap-2 rounded-full border px-6 text-body font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none"
            >
              Back to Vertsai Coach
            </Link>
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
