import type { Coach } from "@/lib/coach";
import type { Commitment, Conversation } from "@/lib/coach-room";

import { CoachBriefLink } from "../CoachBriefEntry";
import { Commitments } from "./Commitments";
import { FactSheetView } from "./FactSheetView";

/**
 * Beside a conversation: what the coach is looking at (Vertsai's facts, as given to them
 * when it started) and what the trader has agreed to work on, with the way to agree
 * something new while it's fresh.
 */
export function ConversationContext({
  coach,
  conversation,
  commitments,
  docked = false,
}: {
  coach: Coach;
  conversation: Pick<Conversation, "id" | "facts" | "factsAt"> & Partial<Pick<Conversation, "accountScope">>;
  commitments: readonly Commitment[];
  /**
   * Standing beside the thread, the full height of the window: the facts scroll, and what the
   * trader has agreed stays docked at the foot, level with the composer, so the way to keep a
   * commitment is in view at the moment the coach asks for one, however long the ledger runs.
   * Folded above the thread it is simply one column.
   */
  docked?: boolean;
}) {
  const facts = (
    <section aria-label={`What ${coach.displayName} is looking at`}>
      {conversation.facts ? (
        <FactSheetView sheet={conversation.facts} at={conversation.factsAt} />
      ) : (
        <p className="text-muted text-small">Vertsai hasn&apos;t attached any records to this conversation.</p>
      )}
    </section>
  );
  const agreed = (
    <section aria-label={`Agreed with ${coach.displayName}`}>
      <h2 className="text-small font-semibold">Agreed with {coach.displayName}</h2>
      <div className="mt-2.5">
        <Commitments commitments={commitments} coachName={coach.displayName} conversationId={conversation.id} compact />
      </div>
    </section>
  );
  const sources = (
    <p className="text-faint text-[0.75rem] leading-relaxed">
      {/* Says every source the coach has: your trading history when you ask about it, and Vertsai Finance when relevant, in any conversation that knows its accounts (lib/firestore/coach-memory, coach-finance). */}
      {coach.displayName} coaches from your brief, these facts{conversation.accountScope ? ", your trading history when you ask, your Finance when it's relevant" : ""} and what you say here.{" "}
      <CoachBriefLink className="text-muted hover:text-text underline underline-offset-4">See your brief</CoachBriefLink>
    </p>
  );

  if (docked) {
    return (
      /*
       * Docked only where the window is tall enough for the facts to keep a fair share beside it;
       * on a short window the whole panel is one scrolling column again.
       */
      <div className="flex h-full flex-col overflow-y-auto overscroll-contain [scrollbar-width:thin] [@media(min-height:44rem)]:overflow-hidden">
        <div className="pt-8 pr-6 pb-8 [@media(min-height:44rem)]:min-h-0 [@media(min-height:44rem)]:flex-1 [@media(min-height:44rem)]:overflow-y-auto [@media(min-height:44rem)]:overscroll-contain [@media(min-height:44rem)]:[mask-image:linear-gradient(to_bottom,black_calc(100%-2rem),transparent)] [@media(min-height:44rem)]:[scrollbar-gutter:stable] [@media(min-height:44rem)]:[scrollbar-width:thin]">
          {facts}
          <div className="mt-8">{sources}</div>
        </div>
        {/* Its foot sits on the composer's: the two places the trader answers the coach, side by side. */}
        <div className="shrink-0 pr-6 pb-11">
          <div className="border-line border-t pt-5">{agreed}</div>
        </div>
      </div>
    );
  }

  return (
    <div className="grid gap-8">
      {facts}
      <div className="border-line border-t pt-6">{agreed}</div>
      <div className="border-line border-t pt-6">{sources}</div>
    </div>
  );
}
