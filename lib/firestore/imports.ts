import {WorkerControlRefusal} from "@/lib/trading/import/worker-contract";
import "server-only";
import { getAdminDb } from "@/lib/firestore/admin";
import { jobIdentity, prepareImportJob, resumeImportJob, runImportJob } from "./import-jobs";
import { readClaimDocuments, readCoverage, resolveClaimOwner } from "./execution-claims";
import { IMPORT_BUDGET, ImportSafetyError, ImportJobFailure, type ImportWorkItem } from "@/lib/trading/import/jobs";
import type { SourceEventIdentity } from "@/lib/trading/import/event-identity";

export interface ImportRecord {
  resources?: { bytes: number; records: number; cells: number; maxColumns: number; maxCellChars: number; scannedChars: number };
  id: string; accountId: string; provider: string; parserVersion: number; timezone: string;
  file: { name: string; bytes: number; sha256: string };
  startedAt: string; completedAt: string | null;
  rows: number; fills: number; tradesProposed: number; tradesCreated: number;
  alreadyImported: number; overlapping: number; excluded: number; refused: number;
  warnings: { line: number; code: string; message: string }[];
  rowErrors: { line: number; field: string; message: string; raw: Record<string, string> }[];
}
/** Indexed work proportional to the incoming positions, never the account's history. */
export async function knownFingerprints(uid: string, accountId: string, candidates: readonly { tradeId: string; sourceIdentities: SourceEventIdentity[] }[]): Promise<Map<string, string>> {
  if (candidates.length > IMPORT_BUDGET.items) throw new ImportSafetyError("resource-limit", "The file exceeds this processing stage's position budget.");
  const known = new Map<string, string>();
  for (const candidate of candidates) {
    const owner = await getAdminDb().runTransaction(async (tx) => {
      const coverage = await readCoverage(tx, uid, accountId);
      const documents = await readClaimDocuments(tx, uid, accountId, coverage, candidate.sourceIdentities);
      return resolveClaimOwner(documents, candidate.sourceIdentities, candidate.tradeId);
    });
    if (owner) known.set(`trade:${candidate.tradeId}`, owner);
  }
  return known;
}
export interface CommitPlan {
  trades: ImportWorkItem[];
  record: Omit<ImportRecord, "id" | "completedAt" | "tradesCreated">;
}
export interface CommitOutcome { importId: string; created: string[]; alreadyPresent: string[] }
async function completedOutcome(uid: string, importId: string): Promise<CommitOutcome> {
  const items = await getAdminDb().collection("users").doc(uid).collection("imports").doc(importId).collection("items").limit(IMPORT_BUDGET.items).get();
  return {
    importId,
    created: items.docs.filter((d) => d.data().state === "committed").map((d) => d.data().resolvedTradeId as string),
    alreadyPresent: items.docs.filter((d) => d.data().state === "duplicate").map((d) => d.data().resolvedTradeId as string),
  };
}
export async function commitImport(uid: string, plan: CommitPlan): Promise<CommitOutcome> {
  // Diagnostics are bounded and stripped of raw trading rows before persistence.
  const { rowErrors: _rows, warnings, ...metadata } = plan.record;
  void _rows;
  const importId = jobIdentity(plan.record.accountId, plan.trades);
  let job;
  try {
    await prepareImportJob(uid, plan.record.accountId, plan.trades, { ...metadata, warnings: warnings.slice(0, 100).map(({ line, code }) => ({ line, code })) });
    job = await runImportJob(uid, plan.record.accountId, importId);
  } catch (error) {
    if(error instanceof WorkerControlRefusal)throw new ImportJobFailure(importId,error.code,error.code==="worker-busy"?"Another worker is processing this account. Refresh durable progress and wait before continuing; the CSV is not needed again.":"Processing is blocked by job controls or account settings. Read durable progress before retrying; the CSV is not needed again.");
    throw new ImportJobFailure(importId, error instanceof ImportSafetyError ? error.code : "storage-unavailable", error instanceof ImportSafetyError ? error.message : "Import processing was interrupted. Retry this file to resume its durable job.");
  }
  if (job.state !== "completed" || job.processed !== job.expected) throw new ImportJobFailure(importId, "incomplete-job", `Import progress: ${job.processed} of ${job.expected} items processed; ${job.committed} trades committed. Automatic processing is queued when the worker is available. Resume this durable job to continue once; the CSV is not needed again.`);
  return completedOutcome(uid, importId);
}

export async function resumeImport(uid: string, accountId: string, importId: string): Promise<CommitOutcome> {
  let job;
  try {
    job = await resumeImportJob(uid, accountId, importId);
  } catch (error) {
    if(error instanceof WorkerControlRefusal)throw new ImportJobFailure(importId,error.code,error.code==="worker-busy"?"Another worker is processing this account. Refresh durable progress and wait before continuing; the CSV is not needed again.":"Processing is blocked by job controls or account settings. Read durable progress before retrying; the CSV is not needed again.");
    throw new ImportJobFailure(importId, error instanceof ImportSafetyError ? error.code : "storage-unavailable", error instanceof ImportSafetyError ? error.message : "Import processing was interrupted. Resume the durable job to try again.");
  }
  if (job.state !== "completed" || job.processed !== job.expected) throw new ImportJobFailure(importId, "incomplete-job", `Import progress: ${job.processed} of ${job.expected} items processed; ${job.committed} trades committed. Resume again to continue the same durable job.`);
  return completedOutcome(uid, importId);
}
