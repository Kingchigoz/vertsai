import "server-only";
import { readImportSession } from "@/lib/firestore/import-sessions";
import { decodeInspectionRequest, projectImportSessionInspection, type InspectionView } from "@/lib/trading/import/session-inspection-contract";
import type { ImportSessionResult } from "@/lib/trading/import/session-contract";
export async function getImportSessionInspectionForUser(uid: string, input: unknown): Promise<ImportSessionResult<InspectionView>> {
  const request = decodeInspectionRequest(input); if (!request.ok) return request;
  try {
    const loaded = await readImportSession(uid, { accountId: request.value.accountId, sessionId: request.value.sessionId });
    if (!loaded.ok) return loaded;
    if (loaded.value.session.state !== "reviewing" && loaded.value.session.state !== "preview-ready") return { ok: false, code: "session-state-conflict" };
    if (!loaded.value.source || !loaded.value.draft) return { ok: false, code: "session-record-invalid" };
    return projectImportSessionInspection({ session: loaded.value.session, source: loaded.value.source, draft: loaded.value.draft }, request.value.columnPageIndex);
  } catch { return { ok: false, code: "session-storage-unavailable" }; }
}
