import { greeting, type ConversationSummary } from "@/lib/coach-room";
import type { Coach, CoachProfile } from "@/lib/coach";
import type { Commitment } from "@/lib/coach-room";
import type { RoomStarters } from "@/lib/firestore/coach-context";

import { CoachBriefLink } from "../CoachBriefEntry";
import { CoachPortrait } from "../CoachPortrait";
import { Commitments } from "./Commitments";
import { OpeningStart } from "./OpeningStart";
import { ConversationsButton } from "./RoomMobileBar";
import { Starters } from "./Starters";

/**
 * The room with nothing open: the coach, ready.
 *
 * They greet the trader by name (a line written in advance), Vertsai says in one sentence
 * where their trading stands, and then there are two ways in: say anything, or start from
 * something real. Below that, what the trader has agreed to work on.
 */
export function CoachOpening({
  coach,
  profile,
  starters,
  conversations,
  commitments,
  modelReady,
}: {
  coach: Coach;
  profile: CoachProfile;
  starters: RoomStarters;
  conversations: readonly ConversationSummary[];
  commitments: readonly Commitment[];
  modelReady: boolean;
}) {
  const name = profile.preferredName ?? "there";
  return (
    <div className="mx-auto w-full max-w-[46rem] pt-6 pb-16 lg:pt-14">
      <MobileRoomHeader coach={coach} />

      <header className="mt-8 lg:mt-0">
        <CoachPortrait coach={coach} size={72} className="coach-presence" />
        <h1 className="mt-6 text-[clamp(1.75rem,2.2vw+0.9rem,2.5rem)] leading-[1.1] font-semibold tracking-[-0.03em] text-balance">
          {greeting(coach.id, name, conversations.length > 0)}
        </h1>
        <p className="text-muted mt-3 max-w-[38rem] text-body leading-relaxed text-pretty">
          {starters.lastLine ?? "There are no trades in Vertsai yet, so we can start with your plan, your goals or anything on your mind."}
        </p>
      </header>

      <OpeningStart coachName={coach.displayName} portrait={<CoachPortrait coach={coach} size={36} />} modelReady={modelReady}>
        <Starters starters={starters} focus={profile.focus} coachName={coach.displayName} />

        <section aria-labelledby="coach-commitments" className="mt-12">
          <h2 id="coach-commitments" className="text-body font-semibold">
            What you&apos;ve agreed with {coach.displayName}
          </h2>
          <div className="mt-3">
            <Commitments commitments={commitments} coachName={coach.displayName} />
          </div>
        </section>
      </OpeningStart>
    </div>
  );
}

/** A phone has no rail: the coach's name, the history and the brief live in this row instead. */
function MobileRoomHeader({ coach }: { coach: Coach }) {
  return (
    <div className="flex items-center justify-between gap-3 lg:hidden">
      <p className="label text-faint">Vertsai Coach</p>
      <div className="-mr-2 flex items-center gap-1">
        <CoachBriefLink className={MOBILE_CONTROL}>Brief</CoachBriefLink>
        <ConversationsButton coachName={coach.displayName} className={MOBILE_CONTROL} />
      </div>
    </div>
  );
}

export const MOBILE_CONTROL =
  "text-muted hover:text-text hover:bg-surface-raised focus-visible:ring-accent/60 inline-flex h-10 items-center gap-1.5 rounded-full px-3 text-small transition-colors focus-visible:ring-2 focus-visible:outline-none";

/** The opening while it loads: the same column, with the coach and the trader's lines still to arrive. */
export function CoachOpeningSkeleton() {
  const bar = "bg-surface-raised rounded-md motion-safe:animate-pulse";
  return (
    <div data-route-loading="Vertsai Coach" role="status" aria-live="polite" className="mx-auto w-full max-w-[46rem] pt-6 pb-16 lg:pt-14">
      <span className="sr-only">Loading…</span>
      <div aria-hidden="true">
        <div className="flex h-10 items-center lg:hidden">
          <p className="label text-faint">Vertsai Coach</p>
        </div>
        <div className="mt-8 lg:mt-0">
          <span className="ring-line-strong bg-surface-raised block size-[72px] rounded-full ring-1 motion-safe:animate-pulse" />
          <span className={`${bar} mt-7 block h-8 w-[min(22rem,80%)]`} />
          <span className={`${bar} mt-5 block h-3.5 w-[min(32rem,95%)]`} />
          <span className={`${bar} mt-2.5 block h-3.5 w-[min(14rem,50%)]`} />
        </div>
        <div className="border-line-strong bg-surface mt-8 h-14 rounded-[1.375rem] border" />
        <div className="mt-[4.25rem]">
          <span className={`${bar} block h-3.5 w-28`} />
          <div className="divide-line border-line mt-3 divide-y border-y">
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className="grid grid-cols-[2.5rem_minmax(0,1fr)] items-center gap-x-4 py-3.5">
                <span className="border-line bg-surface size-10 rounded-xl border" />
                <span className="grid gap-2">
                  <span className={`${bar} block h-3.5 w-40`} />
                  <span className={`${bar} block h-3 w-[min(20rem,70%)]`} />
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
