import { redirect } from "next/navigation";

import { CoachWorkspace } from "@/components/app/coach/CoachWorkspace";
import { WorkspaceBackdrop } from "@/components/app/WorkspaceMountain";
import { workspaceTheme } from "@/components/app/workspace-theme";
import { AppPage } from "@/components/layout/AppPage";
import { getSessionUser } from "@/lib/auth/session";
import { coachById, firstIncompleteStage, profileComplete } from "@/lib/coach";
import { getCoachProfile } from "@/lib/firestore/coach";

export const metadata = { title: "Vertsai Coach" };

/**
 * Vertsai Coach: the workspace, and nothing else.
 *
 * The stored profile decides, every time: a trader who has confirmed their brief sees their
 * workspace; anyone else is sent to where their setup stands (the choice, a stage, or the
 * brief waiting to be confirmed). That decision is made here, on the server, from Firestore.
 *
 * It sits in a route group so its loading boundary covers this page alone. The setup, brief
 * and choose screens beside it each load behind their own skeleton, and none of them is ever
 * shown this one on the way in.
 */
export default async function CoachWorkspacePage() {
  const user = await getSessionUser();
  if (!user) redirect("/login?next=%2Fapp%2Fai-coach");

  const profile = await getCoachProfile(user.uid);
  if (!profileComplete(profile)) {
    if (!profile.coachId) redirect("/app/ai-coach/choose");
    const next = firstIncompleteStage(profile);
    redirect(next ? `/app/ai-coach/setup?stage=${next}` : "/app/ai-coach/brief");
  }

  /* The workspace stands with the rest of Vertsai under the shared mountain. */
  return (
    <WorkspaceBackdrop theme={await workspaceTheme(user.uid)}>
      <AppPage>
        <CoachWorkspace coach={coachById(profile.coachId)!} profile={profile} />
      </AppPage>
    </WorkspaceBackdrop>
  );
}
