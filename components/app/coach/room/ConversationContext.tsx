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
}: {
  coach: Coach;
  conversation: Pick<Conversation, "id" | "facts" | "factsAt">;
  commitments: readonly Commitment[];
}) {
  return (
    <div className="grid gap-8">
      <section aria-label={`What ${coach.displayName} is looking at`}>
        {conversation.facts ? (
          <FactSheetView sheet={conversation.facts} at={conversation.factsAt} />
        ) : (
          <p className="text-muted text-small">Vertsai hasn&apos;t attached any records to this conversation.</p>
        )}
      </section>
      <section aria-label={`Agreed with ${coach.displayName}`} className="border-line border-t pt-6">
        <h3 className="text-small font-semibold">
          Agreed with {coach.displayName}
        </h3>
        <div className="mt-3">
          <Commitments commitments={commitments} coachName={coach.displayName} conversationId={conversation.id} compact />
        </div>
      </section>
      <p className="text-faint border-line border-t pt-6 text-[0.75rem] leading-relaxed">
        {coach.displayName} coaches from your brief, these facts and what you say here.{" "}
        <CoachBriefLink className="text-muted hover:text-text underline underline-offset-4">See your brief</CoachBriefLink>
      </p>
    </div>
  );
}
