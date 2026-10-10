import type {Trade} from "../trades.ts";
import { digest } from "./event-identity.ts";
import type { SourceEventIdentity } from "./event-identity.ts";
import { type ImportTradeInput } from "../trades.ts";
import {financialPlanIssue} from "./financial-plan.ts";
import type {FinancialGroupDescriptor} from "../financial-knowledge.ts";

/** Conservative Phase 1 circuit breakers, to be calibrated before launch. */
export const IMPORT_BUDGET = { items: 2_000, itemsPerPass: 50, passMilliseconds: 15_000, claimsPerItem: 100, membersPerClaim: 100, itemBytes: 200_000, manifestBytes: 4_000_000, planShardBytes: 700_000, claimBytes: 1_000_000, previewBytes: 2_000_000, backfillPage: 1 } as const;
export type JobState = "preparing" | "ready" | "applying" | "retryable-failure" | "failed" | "completed";
export interface ImportJob {
  version: 1; accountId: string; planDigest: string; planShards: number; expected: number;
  prepared: number; processed: number; committed: number; duplicates: number;
  state: JobState; attempts: number; failureCode: string | null;
  startedAt: string; updatedAt: string; completedAt: string | null;
}
export interface ImportWorkItem {
  tradeId: string; input: ImportTradeInput; identities: SourceEventIdentity[]; financialGroup?:FinancialGroupDescriptor;
}
export interface ImportItemRecord {
  digest: string; work: ImportWorkItem; state: "pending" | "committed" | "duplicate";
  resolvedTradeId: string | null;
}
export interface ImportPlanShard {
  version: 1;
  start: number;
  items: ImportWorkItem[];
}
export class ImportSafetyError extends Error {
  readonly code: string;
  constructor(code: string, message: string) { super(message); this.code = code; }
}
export class ImportJobFailure extends ImportSafetyError {
  readonly jobId: string;
  constructor(jobId: string, code: string, message: string) { super(code, message); this.jobId = jobId; }
}
export function financialSignature(input: ImportTradeInput | Trade): string {
  if("financial" in input && input.financial !== undefined)return digest(["vertsai.import.financial-signature",2,input.financial.signature,input.executions,input.instrument,input.market,input.symbol.toUpperCase(),input.pnlMethod??"weighted-average",input.financial.groupSignature]);
  return digest({ fees: input.executions.map((e) => e.feeMinor), reported: input.reportedNetPnlMinor ?? null, other: input.otherFeesMinor ?? 0 });
}
export function validateWork(items: readonly ImportWorkItem[], accountId: string): void {
  const financialIssue=financialPlanIssue(items,accountId);if(financialIssue)throw new ImportSafetyError(financialIssue,"Complete financial plan closure is invalid or exceeds its limits.");
  if (!items.length || items.length > IMPORT_BUDGET.items) throw new ImportSafetyError("resource-limit", "The import exceeds this processing stage's safety budget.");
  if (new Set(items.map((i) => i.tradeId)).size !== items.length) throw new ImportSafetyError("identity-collision", "Two proposed trades have the same identity. Resolve the source ordering before importing.");
  let bytes = 0;
  for (const item of items) {
    if (item.input.accountId !== accountId || !/^import-[a-f0-9]{40}$/.test(item.tradeId)) throw new ImportSafetyError("invalid-plan", "Invalid import destination or identity.");
    const itemBytes = new TextEncoder().encode(JSON.stringify(item)).length;
    bytes += itemBytes;
    if (!item.identities.length || item.identities.length > IMPORT_BUDGET.claimsPerItem || itemBytes > IMPORT_BUDGET.itemBytes || bytes > IMPORT_BUDGET.manifestBytes) throw new ImportSafetyError("resource-limit", "The normalized work exceeds this processing stage's safety budget.");
    for (const id of item.identities) {
      if (id.version !== 1 || ![id.family, id.event, id.stream].every((s) => /^[a-f0-9]{64}$/.test(s)) || !Number.isSafeInteger(id.occurrence) || id.occurrence < 0 || !Number.isSafeInteger(id.multiplicity) || id.multiplicity <= id.occurrence || id.multiplicity > IMPORT_BUDGET.membersPerClaim || !id.allocationIds?.includes(item.tradeId) || id.allocationIds.length > 2) throw new ImportSafetyError("invalid-plan", "Invalid source identity evidence.");
    }
  }
}

/** The complete approved plan is atomically stored before processing begins. Shards keep
 * every Firestore document comfortably below its hard document-size boundary. */
export function shardImportPlan(items: readonly ImportWorkItem[]): ImportPlanShard[] {
  const shards: ImportPlanShard[] = [];
  let start = 0;
  let held: ImportWorkItem[] = [];
  const bytes = (values: readonly ImportWorkItem[], at: number) => new TextEncoder().encode(JSON.stringify({ version: 1, start: at, items: values })).length;
  for (const item of items) {
    const candidate = [...held, item];
    if (held.length > 0 && bytes(candidate, start) > IMPORT_BUDGET.planShardBytes) {
      shards.push({ version: 1, start, items: held });
      start += held.length;
      held = [item];
    } else held = candidate;
    if (bytes(held, start) > IMPORT_BUDGET.planShardBytes) throw new ImportSafetyError("resource-limit", "An import plan item exceeds the durable plan budget.");
  }
  if (held.length > 0) shards.push({ version: 1, start, items: held });
  return shards;
}
export function recordOutcome(job: ImportJob, outcome: "committed" | "duplicate", now: string): ImportJob {
  if (job.state === "completed" || job.state === "failed" || job.processed >= job.expected) throw new ImportSafetyError("invalid-job-state", "Import progress is inconsistent.");
  const next = { ...job, processed: job.processed + 1, committed: job.committed + Number(outcome === "committed"), duplicates: job.duplicates + Number(outcome === "duplicate"), updatedAt: now, failureCode: null };
  if (next.processed !== next.committed + next.duplicates) throw new ImportSafetyError("invalid-job-state", "Import progress is inconsistent.");
  next.state = next.processed === next.expected ? "completed" : "applying";
  next.completedAt = next.state === "completed" ? now : null;
  return next;
}
