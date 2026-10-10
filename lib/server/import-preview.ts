import "server-only";
import { buildImportSessionPreview, readImportSessionPreview, readImportSessionPreviewPage, returnImportSessionToReview } from "@/lib/firestore/import-sessions";
import type { ImportSessionPreviewResult, ImportSessionPreviewView, ImportSessionPreviewPage } from "@/lib/trading/import/session-preview-contract";
import type { ImportSessionView } from "@/lib/trading/import/session-contract";
export async function buildImportSessionPreviewForUser(uid: string,input: unknown): Promise<ImportSessionPreviewResult<ImportSessionPreviewView>> { return buildImportSessionPreview(uid,input); }
export async function readImportSessionPreviewForUser(uid: string,input: unknown): Promise<ImportSessionPreviewResult<ImportSessionPreviewView>> { return readImportSessionPreview(uid,input); }
export async function readImportSessionPreviewPageForUser(uid: string,input: unknown): Promise<ImportSessionPreviewResult<ImportSessionPreviewPage>> { return readImportSessionPreviewPage(uid,input); }
export async function returnImportSessionToReviewForUser(uid: string,input: unknown): Promise<ImportSessionPreviewResult<ImportSessionView>> {
  const result = await returnImportSessionToReview(uid,input); if (!result.ok) return result;
  const session = result.value;
  return { ok: true, value: { version: 1, sessionId: session.sessionId, accountId: session.accountId, state: "reviewing", mode: "generic", createdAt: session.createdAt, updatedAt: session.updatedAt, draftRevision: session.draftRevision, reservationExpiresAt: null, filename: session.source?.filename ?? null, originalBytes: session.source?.originalBytes ?? null, rowCount: session.source ? session.source.metrics.records-1 : null, columnCount: session.source?.schema.columns.length ?? null, artifactDigest: session.source?.artifactDigest ?? null, structuralSchemaFingerprint: session.source?.fingerprint.structural ?? null } };
}
