import { redirect } from "next/navigation";

import { CoachChoiceScreen } from "@/components/app/coach/CoachChoiceScreen";
import { getSessionUser } from "@/lib/auth/session";
import { profileAnswered, readCoachId } from "@/lib/coach";
import { getCoachProfile } from "@/lib/firestore/coach";

export const metadata = { title: "Choose your coach · Vertsai Coach" };

/**
 * Choosing a coach: the first screen of setup.
 *
 * ─── Why it has its own address ───────────────────────────────────────────────────
 *
 * It used to share /app/ai-coach with the workspace, and a loading boundary cannot know
 * which of two screens it stands in for. Guessing from a hint meant a trader who had long
 * since set up their coach could see this choice flash on the way back to their workspace.
 * Now each screen has its own route and its own skeleton, and nothing has to guess.
 *
 * Only for a trader still setting up. Once every answer is in, there is a brief to return
 * to, and changing coach from it is a separate screen (/app/ai-coach/coach) that never says
 * "Welcome".
 */
export default async function ChooseCoachPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await getSessionUser();
  if (!user) redirect("/login?next=%2Fapp%2Fai-coach");

  const [query, profile] = await Promise.all([searchParams, getCoachProfile(user.uid)]);
  if (profileAnswered(profile)) redirect(profile.completedAt ? "/app/ai-coach" : "/app/ai-coach/brief");

  /* The stored coach first; an incoming link only before anything is stored. */
  const chosen = profile.coachId ?? readCoachId(query.coach);
  return <CoachChoiceScreen mode={profile.coachId ? "resume" : "start"} chosen={chosen} />;
}
