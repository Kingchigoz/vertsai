import { redirect } from "next/navigation";

import { CoachWorkspace } from "@/components/app/coach/CoachWorkspace";
import { WorkspaceBackdrop } from "@/components/app/WorkspaceMountain";
import { workspaceTheme } from "@/components/app/workspace-theme";
import { AppPage } from "@/components/layout/AppPage";
import { getRequestSessionUser } from "@/lib/auth/session";
import { coachById, profileComplete } from "@/lib/coach";
import { getRequestCoachProfile } from "@/lib/firestore/coach";

export const metadata = { title: "Vertsai Coach" };

/**
 * Vertsai Coach: the workspace, and nothing else.
 *
 * Who reaches it is decided by the layout beside this page, from the stored profile, before
 * the workspace skeleton is drawn; this page reuses that same read to draw the workspace.
 *
 * It sits in a route group so its loading boundary covers this page alone. The setup, brief
 * and choose screens beside it each load behind their own skeleton, and none of them is ever
 * shown this one on the way in.
 */
export default async function CoachWorkspacePage() {
  const user = await getRequestSessionUser();
  if (!user) redirect("/login?next=%2Fapp%2Fai-coach");

  /* Read once per request: the layout has already read it, and sent anyone not set up away. */
  const profile = await getRequestCoachProfile(user.uid);
  if (!profileComplete(profile)) redirect("/app/ai-coach/choose");

  /* The workspace stands with the rest of Vertsai under the shared mountain. */
  return (
    <WorkspaceBackdrop theme={await workspaceTheme(user.uid)}>
      <AppPage>
        <CoachWorkspace coach={coachById(profile.coachId)!} profile={profile} />
      </AppPage>
    </WorkspaceBackdrop>
  );
}
