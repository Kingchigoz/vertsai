import { notFound, redirect } from "next/navigation";

import { AppPage } from "@/components/layout/AppPage";
import { SetupForm } from "@/components/app/SetupForm";
import { SetupExamples } from "@/components/app/SetupExamples";
import { ExampleTrades } from "@/components/app/PlaybookParts";
import {
  abandonExampleAction,
  deleteExampleAction,
  finalizeExampleAction,
  reserveExampleAction,
  signExampleAction,
  updateExampleAction,
  updateSetupAction,
} from "@/app/app/playbook/actions";
import { getSessionUser } from "@/lib/auth/session";
import { MalformedSetupError, getSetup, listSetups } from "@/lib/firestore/setups";
import { listSetupExamples, signSetupExamplePreviews } from "@/lib/firestore/setup-examples";
import { firstTradeScreenshots, readSetupPerformance } from "@/lib/firestore/playbook-performance";
import { detailsOf } from "@/lib/trading/playbook";
import { WorkspaceBackdrop } from "@/components/app/WorkspaceMountain";
import { workspaceTheme } from "@/components/app/workspace-theme";

export const metadata = { title: "Edit setup" };

/**
 * Editing a setup: the same form as creation, so there is one definition of what a setup
 * may be.
 *
 * The identity does not move. This is the same setup with a higher revision whatever
 * changes, and the revision this form was built from goes with it, so a form older than
 * the setup is refused rather than allowed to overwrite it.
 *
 * Charts upload straight to the setup here, through the same gallery the setup has
 * always used, because the setup already exists.
 */
export default async function EditSetupPage({ params }: { params: Promise<{ setupId: string }> }) {
  const { setupId } = await params;

  const user = await getSessionUser();
  if (!user) redirect(`/login?next=%2Fapp%2Fplaybook%2F${setupId}%2Fedit`);

  let setup;
  try {
    setup = await getSetup(user.uid, setupId);
  } catch (error) {
    if (!(error instanceof MalformedSetupError)) throw error;
    setup = null;
  }
  if (!setup) notFound();

  const [setups, examples, performance] = await Promise.all([
    listSetups(user.uid).catch(() => []),
    listSetupExamples(user.uid, setup.id),
    readSetupPerformance(user.uid, setup.id),
  ]);
  const previews = await signSetupExamplePreviews(examples);

  const recent = performance.status === "read" ? performance.trades.slice(0, 3) : performance.status === "too-many" ? performance.recent.slice(0, 3) : [];
  const thumbnails = await firstTradeScreenshots(user.uid, recent);
  const total = performance.status === "read" ? performance.stats.trades : undefined;

  const theme = await workspaceTheme(user.uid);

  return (
    <WorkspaceBackdrop theme={theme}>
      <AppPage className="pb-10">
        <SetupForm
          mode="edit"
          action={updateSetupAction.bind(null, setup.id)}
          setup={setup}
          knownStyles={setups.map((s) => detailsOf(s).tradingStyle ?? "")}
          cancelHref={`/app/playbook/${setup.id}`}
          exampleTrades={<ExampleTrades trades={recent} thumbnails={thumbnails} total={total} />}
          chartSlot={
            <SetupExamples
              setupId={setup.id}
              examples={examples.map((example) => ({
                id: example.id,
                width: example.width,
                height: example.height,
                byteSize: example.byteSize,
                originalFilename: example.originalFilename,
                classification: example.classification,
                caption: example.caption,
                previewUrl: previews.get(example.id) ?? null,
              }))}
              actions={{
                reserve: reserveExampleAction,
                finalize: finalizeExampleAction,
                abandon: abandonExampleAction,
                update: updateExampleAction,
                remove: deleteExampleAction,
                signOriginal: signExampleAction,
              }}
            />
          }
        />
      </AppPage>
    </WorkspaceBackdrop>
  );
}
