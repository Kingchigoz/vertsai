import { CoachWorkspaceSkeleton } from "@/components/app/coach/CoachWorkspace";
import { WorkspaceLoadingBackdrop } from "@/components/app/WorkspaceLoadingBackdrop";
import { AppPage } from "@/components/layout/AppPage";

/**
 * The Coach workspace, while it loads: always the workspace's own shape, under the shared
 * mountain, because this address is only ever the workspace.
 *
 * It reads nothing but the theme cookie (through WorkspaceLoadingBackdrop) and makes no
 * guess about the trader: a trader still setting up is redirected by the page once it has
 * read their stored profile, and the screen they land on loads behind its own skeleton.
 */
export default function CoachWorkspaceLoading() {
  return (
    <WorkspaceLoadingBackdrop>
      <AppPage>
        <CoachWorkspaceSkeleton />
      </AppPage>
    </WorkspaceLoadingBackdrop>
  );
}
