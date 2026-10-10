import "server-only";
import { getAccount, MalformedAccountError } from "./accounts";
import { getAdminDb } from "@/lib/firestore/admin";
import { digest } from "@/lib/trading/import/event-identity";
import { genericWorkflowContextDigest, genericConfirmationDigest } from "@/lib/trading/import/generic-provenance";
import { decodeImportWorkflowContext, importAccountContextDigest } from "@/lib/trading/import/workflow-contract";
import { decodePreviewRecoveryRequest, projectPreviewRecovery, type ImportSessionPreviewRecoveryView } from "@/lib/trading/import/session-preview-recovery-contract";
import type { ImportSessionPreviewResult } from "@/lib/trading/import/session-preview-contract";
import { uidCheck, refs, owned, load, children, storedPreview, previewView, previewFail, previewSafe, previewTake, fail } from "./import-session-internals";
export async function readImportSessionPreviewRecovery(uid: string, input: unknown): Promise<ImportSessionPreviewResult<ImportSessionPreviewRecoveryView>> {
  return previewSafe(async () => {
    uidCheck(uid); const request = previewTake(decodePreviewRecoveryRequest(input)); const ref = refs(uid).sessions.doc(request.sessionId);
    return getAdminDb().runTransaction(async tx => {
      let current: Awaited<ReturnType<typeof getAccount>> = null, malformedAccount = false;
      try { current = await getAccount(uid, request.accountId, tx); } catch (error) { if (!(error instanceof MalformedAccountError)) throw error; malformedAccount = true; }
      if (!current && !malformedAccount) fail("account-not-found"); const session = await owned(tx, ref, uid, request.accountId);
      if (!session) fail("session-not-found"); if (session.mode !== "generic" || session.state !== "preview-ready") fail("session-state-conflict");
      const loaded = await load(tx, ref, session), docs = await children(tx, ref), stored = storedPreview(docs.preview.docs, session);
      if (!loaded.source || !loaded.draft || !session.source || !loaded.draft.draft.workflowContext) fail("session-record-invalid");
      const context = decodeImportWorkflowContext(loaded.draft.draft.workflowContext); if (!context.ok) fail("session-record-invalid");
      const receipt = stored.record.receipt;
      if (stored.record.sourceSnapshotDigest !== digest(["vertsai.import.source-snapshot", 1, { manifest: session.source, shards: docs.source.docs.map(doc => doc.data()) }]) || stored.record.draftSnapshotDigest !== digest(["vertsai.import.draft-snapshot", 1, docs.state.docs[0]!.data()]) || receipt.artifactDigest !== session.source.artifactDigest || receipt.retainedDigest !== session.source.retainedDigest || receipt.structuralSchemaFingerprint !== session.source.fingerprint.structural || receipt.draftRevision !== session.draftRevision || receipt.draftRevision !== loaded.draft.draftRevision || genericWorkflowContextDigest(context.value) !== receipt.workflowContextDigest || genericConfirmationDigest(loaded.draft.confirmations) !== receipt.confirmationDigest) previewFail("preview-record-invalid");
      const accountDigest = current ? importAccountContextDigest({ version: 1, accountId: current.id, status: current.status, currency: current.currency, markets: current.markets, category: current.category, capitalKind: current.capitalKind, timezone: current.timezone, dayBoundaryMinutes: current.dayBoundaryMinutes }) : null;
      const displayCurrency = receipt.evaluatorVersion === 2 ? receipt.financialSummary.currency : current && accountDigest?.ok && accountDigest.value === receipt.accountContextDigest ? current.currency : null;
      return previewTake(projectPreviewRecovery(previewView(stored.record), context.value, stored.pages, displayCurrency));
    });
  });
}
