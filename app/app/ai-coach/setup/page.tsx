import { redirect } from "next/navigation";

import { CoachSetup } from "@/components/app/coach/CoachSetup";
import { getSessionUser } from "@/lib/auth/session";
import { profileAnswered, reachableStage, readStage } from "@/lib/coach";
import { getCoachProfile } from "@/lib/firestore/coach";

export const metadata = { title: "Set up your coach · Vertsai Coach" };

/**
 * One stage of coach setup, named in the address so Back, reload and a shared link all land
 * on the same question.
 *
 * The stage asked for is honoured only as far as the trader has reached: a link to Rhythm
 * before You is answered opens You. Without a coach there is nothing to set up yet, so it
 * goes back to choosing one.
 */
export default async function CoachSetupPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await getSessionUser();
  if (!user) redirect("/login?next=%2Fapp%2Fai-coach");

  const [query, profile] = await Promise.all([searchParams, getCoachProfile(user.uid)]);
  if (!profile.coachId) redirect("/app/ai-coach/choose");

  const requested = readStage(query.stage);
  const stage = reachableStage(profile, requested);
  if (stage !== requested) redirect(`/app/ai-coach/setup?stage=${stage}`);

  return (
    <CoachSetup
      key={stage}
      stage={stage}
      coachId={profile.coachId}
      profile={profile}
      defaultName={user.name?.trim().split(/\s+/u)[0] ?? ""}
      /* Once every stage is answered, any stage opened is an edit of the brief, and returns to it. */
      editing={profileAnswered(profile)}
    />
  );
}
