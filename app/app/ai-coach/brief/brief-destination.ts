import { coachById, firstIncompleteStage, type CoachProfile } from "../../../../lib/coach.ts";

/**
 * What the brief's address shows, decided from the stored profile alone — the brief page's own
 * decision, read on the server for every request.
 *
 * - No coach chosen: back to choosing one.
 * - A stage unanswered: that stage of setup.
 * - Every stage answered, not yet confirmed: the brief as the end of setup ("Theo is ready.").
 * - Confirmed: the brief as it lives afterwards ("Your coaching brief", with the way back).
 *
 * Nothing from the browser takes part: the loading screen's mark (components/app/coach/
 * brief-entry) only ever chooses how the wait is drawn.
 */
export type BriefDestination = { redirect: string } | { presentation: "setup" | "completed" };

export function briefDestination(profile: CoachProfile): BriefDestination {
  if (!coachById(profile.coachId)) return { redirect: "/app/ai-coach/choose" };
  const next = firstIncompleteStage(profile);
  if (next) return { redirect: `/app/ai-coach/setup?stage=${next}` };
  return { presentation: profile.completedAt !== null ? "completed" : "setup" };
}
