import { redirect } from "next/navigation";

import { CoachOpening } from "@/components/app/coach/room/CoachOpening";
import { getRequestSessionUser } from "@/lib/auth/session";
import { coachById, profileComplete } from "@/lib/coach";
import { coachModelConfigured } from "@/lib/coach-provider";
import { getRequestCoachProfile } from "@/lib/firestore/coach";
import { roomStarters } from "@/lib/firestore/coach-context";
import { listActiveCommitments } from "@/lib/firestore/coach-conversations";
import { getRequestConversations } from "@/lib/firestore/request-reads";

export const metadata = { title: "Vertsai Coach" };

/**
 * Vertsai Coach, with nothing open: the coach greets the trader and offers the ways in.
 *
 * Who reaches it is decided by the layout beside this page, from the stored profile, before
 * any skeleton is drawn; this page reuses that read. Everything it shows is read from the
 * trader's records and computed here: no language model is asked anything to draw it.
 */
export default async function CoachOpeningPage() {
  const user = await getRequestSessionUser();
  if (!user) redirect("/login?next=%2Fapp%2Fai-coach");

  const profile = await getRequestCoachProfile(user.uid);
  if (!profileComplete(profile)) redirect("/app/ai-coach/choose");

  const [starters, conversations, commitments] = await Promise.all([
    roomStarters(user.uid),
    getRequestConversations(user.uid),
    listActiveCommitments(user.uid),
  ]);

  return (
    <CoachOpening
      coach={coachById(profile.coachId)!}
      profile={profile}
      starters={starters}
      conversations={conversations}
      commitments={commitments}
      modelReady={coachModelConfigured()}
    />
  );
}
