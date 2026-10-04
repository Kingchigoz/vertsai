import { redirect } from "next/navigation";

import { CoachChoiceScreen } from "@/components/app/coach/CoachChoiceScreen";
import { getSessionUser } from "@/lib/auth/session";
import { profileAnswered } from "@/lib/coach";
import { getCoachProfile } from "@/lib/firestore/coach";

import { briefDestination } from "../brief/brief-destination";

export const metadata = { title: "Change your coach · Vertsai Coach" };

/**
 * Changing coach, from the brief. Only the coach changes: every other answer stays, and
 * saving returns to the brief. A trader who has not answered everything yet is still
 * choosing for the first time, so they go to that screen instead.
 */
export default async function ChangeCoachPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login?next=%2Fapp%2Fai-coach");

  const profile = await getCoachProfile(user.uid);
  if (!profileAnswered(profile)) redirect("/app/ai-coach/choose");
  /* Keep things as they are returns to the brief, which shows what this profile shows (brief-destination). */
  const keepsTo = briefDestination(profile);
  return <CoachChoiceScreen mode="change" chosen={profile.coachId} briefPresentation={"presentation" in keepsTo ? keepsTo.presentation : null} />;
}
