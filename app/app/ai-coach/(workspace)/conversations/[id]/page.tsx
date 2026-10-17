import { notFound, redirect } from "next/navigation";

import { CoachPortrait } from "@/components/app/coach/CoachPortrait";
import { ConversationContext } from "@/components/app/coach/room/ConversationContext";
import { CONVERSATION_COLUMNS } from "@/components/app/coach/room/ConversationSkeleton";
import { ConversationView } from "@/components/app/coach/room/ConversationView";
import { getRequestSessionUser } from "@/lib/auth/session";
import { coachTrialRepliesLeft } from "@/lib/billing/access";
import { coachById, profileComplete } from "@/lib/coach";
import { coachModelConfigured } from "@/lib/coach-provider";
import { composerPrompt } from "@/lib/coach-room";
import { getRequestCoachProfile } from "@/lib/firestore/coach";
import { getConversation, listActiveCommitments } from "@/lib/firestore/coach-conversations";

export const metadata = { title: "Conversation · Vertsai Coach" };

/**
 * One conversation with the coach: the thread, and beside it what the coach is looking at.
 *
 * Opening it is two reads (the conversation, which holds its messages and its fact sheet,
 * and the trader's active commitments) and never a call to the language model: what the
 * coach said was stored when they said it.
 */
export default async function ConversationPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await getRequestSessionUser();
  if (!user) redirect("/login?next=%2Fapp%2Fai-coach");

  const profile = await getRequestCoachProfile(user.uid);
  if (!profileComplete(profile)) redirect("/app/ai-coach/choose");

  const { id } = await params;
  /* COACH-CAP-001: null (no counter) unless this is a capped trial; billing off reads nothing. */
  const [conversation, commitments, trialRepliesLeft] = await Promise.all([getConversation(user.uid, id), listActiveCommitments(user.uid), coachTrialRepliesLeft(user.uid)]);
  if (!conversation) notFound();

  /* The coach this conversation was had with, even if the trader has changed coach since. */
  const coach = coachById(conversation.coachId)!;
  /* Folded above the thread below 1400px; beside it, the same context with its commitments docked. */
  const context = <ConversationContext coach={coach} conversation={conversation} commitments={commitments} />;

  /*
   * The context stands beside the thread only where both have room (from 1400px, after the
   * product's own sidebar and the room's rail); narrower, it folds above the thread.
   */
  return (
    /* Marks the room with this conversation's coach: the rail shows them, not the trader's current coach (CoachRoom). */
    <div data-conversation-coach={conversation.coachId} className={CONVERSATION_COLUMNS}>
      <ConversationView
        key={conversation.id}
        id={conversation.id}
        kind={conversation.subject.kind}
        title={conversation.title}
        createdAt={conversation.createdAt}
        initialMessages={conversation.messages}
        initialRetryOf={conversation.replyAttempt?.forMessageId === conversation.messages.at(-1)?.id ? conversation.replyAttempt!.id : null}
        coachName={coach.displayName}
        portrait={<CoachPortrait coach={coach} size={36} />}
        modelReady={coachModelConfigured()}
        pinned={conversation.pinnedAt !== null}
        trialRepliesLeft={trialRepliesLeft}
        context={context}
        composerPlaceholder={composerPrompt(coach.id, conversation.subject)}
      />
      <aside aria-label="Context" className="sticky top-0 hidden h-dvh min-[1400px]:block">
        <ConversationContext coach={coach} conversation={conversation} commitments={commitments} docked />
      </aside>
    </div>
  );
}
