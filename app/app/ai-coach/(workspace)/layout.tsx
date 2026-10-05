import { redirect } from "next/navigation";

import { CoachChoiceScreen } from "@/components/app/coach/CoachChoiceScreen";
import { CoachRoom } from "@/components/app/coach/room/CoachRoom";
import { WorkspaceBackdrop } from "@/components/app/WorkspaceMountain";
import { workspaceTheme } from "@/components/app/workspace-theme";
import { AppPage } from "@/components/layout/AppPage";
import { getRequestSessionUser } from "@/lib/auth/session";
import { coachById, profileComplete } from "@/lib/coach";
import { getRequestCoachProfile } from "@/lib/firestore/coach";

/**
 * Vertsai Coach's front door: the coaching room for a trader who has set up their coach,
 * and the choice of coach, right here, for anyone who has not.
 *
 * ─── Why the choice is drawn here and not redirected to ───────────────────────────
 *
 * The room's loading skeletons (loading.tsx beside the pages inside) sit inside this layout,
 * never around it, so this decision is made before any skeleton exists. Redirecting from
 * here would still not be clean: the router commits to /app/ai-coach before following a
 * redirect, so a trader new to Coach would see an empty frame on the way to /choose. Drawing
 * the choice in place removes the hop entirely, and because this layout is part of the
 * route's prefetch, the choice arrives with the click.
 *
 * A trader who has chosen a coach but not finished setting up sees the same choice with that
 * coach selected; continuing takes them to wherever their setup stands, as /choose does.
 *
 * ─── The room ──────────────────────────────────────────────────────────────────────
 *
 * Once set up, this layout is the room itself: the rail with the coach and the history
 * (CoachRoom), which stays in place while the trader moves between the opening and their
 * conversations. The history streams in behind its own placeholder, so it never holds up
 * the page beside it.
 *
 * The stored profile alone decides, read once per request (the pages reuse this read).
 */
export default async function CoachFrontDoor({ children }: { children: React.ReactNode }) {
  const user = await getRequestSessionUser();
  if (!user) redirect("/login?next=%2Fapp%2Fai-coach");

  const profile = await getRequestCoachProfile(user.uid);
  if (!profileComplete(profile)) {
    return <CoachChoiceScreen mode={profile.coachId ? "resume" : "start"} chosen={profile.coachId} />;
  }

  return (
    <WorkspaceBackdrop theme={await workspaceTheme(user.uid)}>
      <AppPage>
        <CoachRoom uid={user.uid} coach={coachById(profile.coachId)!}>
          {children}
        </CoachRoom>
      </AppPage>
    </WorkspaceBackdrop>
  );
}
