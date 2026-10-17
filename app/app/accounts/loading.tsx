import { cookies } from "next/headers";

import { AccountsEntryLoading } from "@/components/app/AccountsEntryLoading";
import { AccountsWorkspaceSkeleton } from "@/components/app/AccountsWorkspace";
import { AccountsLoading } from "@/components/app/AppRouteLoading";
import { WorkspaceLoadingBackdrop } from "@/components/app/WorkspaceLoadingBackdrop";
import { AppPage } from "@/components/layout/AppPage";
import { SESSION_COOKIE } from "@/lib/auth/constants";
import { PRESENCE_COOKIE } from "@/lib/presence";
import { presenceTagFromSessionCookie } from "@/lib/presence-identity";
import { loadingTheme } from "@/components/app/workspace-theme";

/*
 * Accounts' loading boundary: the frame for the screen that is actually coming.
 *
 * On the Accounts list, a trader with no account gets the first-run (no mountain), one with
 * accounts gets the workspace's own header and placeholders under the mountain, and when
 * that is not known, nothing at all (AccountsEntryLoading decides, from the signed-in
 * trader's own presentation hint). An account and its edit form load behind this boundary
 * too, and keep the skeleton and mountain they have always had.
 *
 * It reads cookies; only when no theme cookie is set does loadingTheme also ask the session
 * and stored preference, so the skeleton matches the page (MOBILE-GLITCH-001). The session
 * cookie's trader is tagged without verification only to ignore another trader's hint
 * (lib/presence-identity); it grants nothing.
 */
export default async function Loading() {
  const store = await cookies();
  return (
    <AccountsEntryLoading
      theme={await loadingTheme()}
      presence={store.get(PRESENCE_COOKIE)?.value ?? null}
      sessionTag={presenceTagFromSessionCookie(store.get(SESSION_COOKIE)?.value)}
      workspace={
        <WorkspaceLoadingBackdrop>
          <AppPage>
            <AccountsWorkspaceSkeleton />
          </AppPage>
        </WorkspaceLoadingBackdrop>
      }
      other={
        <WorkspaceLoadingBackdrop>
          <AccountsLoading />
        </WorkspaceLoadingBackdrop>
      }
    />
  );
}
