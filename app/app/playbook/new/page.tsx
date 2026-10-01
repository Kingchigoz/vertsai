import { redirect } from "next/navigation";

import { AppPage } from "@/components/layout/AppPage";
import { SetupForm } from "@/components/app/SetupForm";
import {
  abandonExampleAction,
  createSetupAction,
  finalizeExampleAction,
  reserveExampleAction,
} from "@/app/app/playbook/actions";
import { getSessionUser } from "@/lib/auth/session";
import { listSetups } from "@/lib/firestore/setups";
import { detailsOf } from "@/lib/trading/playbook";
import { WorkspaceBackdrop } from "@/components/app/WorkspaceMountain";
import { workspaceTheme } from "@/components/app/workspace-theme";

export const metadata = { title: "Add setup" };

/**
 * Writing a setup down for the first time.
 *
 * Nothing is required beyond a name, a market and a direction. The trader's own setup
 * types and styles are offered back to them, read from their own setups only, so a type
 * is chosen rather than retyped with a different spelling.
 */
export default async function NewSetupPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login?next=%2Fapp%2Fplaybook%2Fnew");

  const setups = await listSetups(user.uid).catch(() => []);

  const theme = await workspaceTheme(user.uid);

  return (
    <WorkspaceBackdrop theme={theme}>
      <AppPage className="pb-10">
        <SetupForm
          mode="create"
          action={createSetupAction}
          knownStyles={setups.map((setup) => detailsOf(setup).tradingStyle ?? "")}
          cancelHref="/app/playbook"
          chartActions={{
            reserve: reserveExampleAction,
            finalize: finalizeExampleAction,
            abandon: abandonExampleAction,
          }}
        />
      </AppPage>
    </WorkspaceBackdrop>
  );
}
