import "server-only";
import { financialV2WritesEnabled } from "@/lib/server/import-financial-policy";
import { isFinancialTradeInput } from "@/lib/trading/trades";
import { readFinancialGroupForItem,commitFinancialGroupItem,financialGroupRef } from "./import-financial-groups";
import { isFinancialGroupRecord } from "@/lib/trading/financial-knowledge";
import { randomUUID } from "node:crypto";
import { getAdminDb } from "@/lib/firestore/admin";
import { createTrade, decodeTradeForImportIndex, type ImportWriteHooks } from "@/lib/firestore/trades";
import { digest } from "@/lib/trading/import/event-identity";
import { IMPORT_BUDGET, financialSignature, ImportSafetyError, recordOutcome, shardImportPlan, validateWork, type ImportItemRecord, type ImportJob, type ImportPlanShard, type ImportWorkItem } from "@/lib/trading/import/jobs";
import { accountRef, addClaims, assertPath, coverageRef, readClaimDocuments, readCoverage, resolveClaimOwner, writeClaims } from "./execution-claims";

import {assertImportLease,withImportLease,type HeldImportLease} from "./import-worker-control";
import {prepareQueuePublication,currentWorkerAccount} from "./import-worker-queue";
import {WorkerControlRefusal,nextWorkerCounter} from "@/lib/trading/import/worker-contract";

const jobRef = (uid: string, id: string) => getAdminDb().collection("users").doc(uid).collection("imports").doc(id);
const itemRef = (uid: string, id: string, index: number) => jobRef(uid, id).collection("items").doc(String(index).padStart(6, "0"));
const planRef = (uid: string, id: string, index: number) => jobRef(uid, id).collection("plan").doc(String(index).padStart(4, "0"));
export function jobIdentity(accountId: string, work: readonly ImportWorkItem[]): string {
  // Filename, parser version and HTTP request identity do not create a new job.
  return `job-${digest([accountId, work])}`;
}
export async function getImportJob(uid: string, accountId: string, id: string): Promise<ImportJob | null> {
  assertPath(uid); assertPath(accountId); assertPath(id);
  if (!(await accountRef(uid, accountId).get()).exists) throw new ImportSafetyError("account-unavailable", "The destination account is unavailable.");
  const job = (await jobRef(uid, id).get()).data() as ImportJob | undefined;
  return job?.accountId === accountId ? job : null;
}

export interface ResumableImportJob {
  id: string;
  accountId: string;
  state: "preparing" | "ready" | "applying" | "retryable-failure";
  expected: number;
  processed: number;
  committed: number;
  duplicates: number;
  startedAt: string;
}

const RESUMABLE_STATES: readonly ResumableImportJob["state"][] = [
  "preparing",
  "ready",
  "applying",
  "retryable-failure",
];
const RESUMABLE_JOBS_PER_ACCOUNT = 20;

/** Owner-scoped discovery is what makes a lost HTTP response recoverable after reload. */
export async function listResumableImportJobs(uid: string, accountIds: readonly string[]): Promise<ResumableImportJob[]> {
  assertPath(uid);
  const owned = new Set(accountIds);
  for (const accountId of owned) assertPath(accountId);
  if (owned.size === 0) return [];
  const imports = getAdminDb().collection("users").doc(uid).collection("imports");
  /* Filter by an owned Account in Firestore, before the limit. Excluded or inactive
   * Accounts therefore consume no result slots and cannot hide a resumable job. Each
   * Account query and the merged UI result have explicit bounds. */
  const snapshots = await Promise.all([...owned].map((accountId) => imports
    .where("accountId", "==", accountId)
    .where("state", "in", RESUMABLE_STATES)
    .orderBy("startedAt", "desc")
    .limit(RESUMABLE_JOBS_PER_ACCOUNT)
    .get()));
  return snapshots.flatMap((snapshot) => snapshot.docs.flatMap((doc) => {
    const job = doc.data() as ImportJob;
    if (
      job.version !== 1 ||
      !RESUMABLE_STATES.includes(job.state as ResumableImportJob["state"]) ||
      !owned.has(job.accountId)
    ) return [];
    return [{ id: doc.id, accountId: job.accountId, state: job.state as ResumableImportJob["state"], expected: job.expected, processed: job.processed, committed: job.committed, duplicates: job.duplicates, startedAt: job.startedAt }];
  })).sort((a, b) => b.startedAt.localeCompare(a.startedAt));
}
export async function prepareImportJob(uid: string, accountId: string, work: readonly ImportWorkItem[], metadata: Record<string, unknown>): Promise<string> {
  assertPath(uid); assertPath(accountId); validateWork(work, accountId);
  const id = jobIdentity(accountId, work), planDigest = digest(work), now = new Date().toISOString();
  const shards = shardImportPlan(work);
  await getAdminDb().runTransaction(async (tx) => {
    const context=await currentWorkerAccount(tx,uid,accountId);
    const existing = await tx.get(jobRef(uid, id));
    if (existing.exists) {
      const held = existing.data() as ImportJob;
      if (held.planDigest !== planDigest || held.accountId !== accountId || held.expected !== work.length || held.planShards !== shards.length) throw new ImportSafetyError("invalid-job", "The stored import plan does not match this request.");
      const {readHandoffJobPlan}=await import("./import-job-handoff");await readHandoffJobPlan(tx,uid,accountId,id);
      const queue=await prepareQueuePublication(tx,uid,accountId,id,held,context,"legacy-approved",now);if(queue.create)tx.create(queue.ref,queue.queue);
      return;
    }
    const job: ImportJob = { version: 1, accountId, planDigest, planShards: shards.length, expected: work.length, prepared: 0, processed: 0, committed: 0, duplicates: 0, state: "preparing", attempts: 0, failureCode: null, startedAt: now, updatedAt: now, completedAt: null };
    const queue=await prepareQueuePublication(tx,uid,accountId,id,job,context,"legacy-approved",now);
    // The complete normalized plan and job appear atomically. A lost response cannot
    // strand work that exists only in request memory.
    tx.create(jobRef(uid, id), { ...metadata, ...job });
    shards.forEach((shard, index) => tx.create(planRef(uid, id, index), shard));
    if(queue.create)tx.create(queue.ref,queue.queue);
  });
  await withImportLease(uid,accountId,id,l=>prepareManifestPass(uid, accountId, id, work,l));
  return id;
}

async function prepareManifestPass(uid: string, accountId: string, id: string, work: readonly ImportWorkItem[],lease:HeldImportLease): Promise<ImportJob> {
  if(work.some(item=>isFinancialTradeInput(item.input))&&!financialV2WritesEnabled())throw new WorkerControlRefusal("financial-writes-disabled");
  const progress = (await jobRef(uid, id).get()).data() as ImportJob;
  if (progress.accountId !== accountId || progress.planDigest !== digest(work) || progress.expected !== work.length) throw new ImportSafetyError("invalid-job", "The durable import plan is inconsistent.");
  if (progress.state !== "preparing") return progress;
  const start = Date.now();
  for (let index = progress.prepared; index < Math.min(work.length, progress.prepared + IMPORT_BUDGET.itemsPerPass); index++) {
    if (Date.now() - start >= IMPORT_BUDGET.passMilliseconds) break;
    await getAdminDb().runTransaction(async (tx) => {
      const job = (await tx.get(jobRef(uid, id))).data() as ImportJob;
      const ref = itemRef(uid, id, index), held = await tx.get(ref);
      const itemDigest = digest(work[index]);
      await assertImportLease(tx,lease);
      if (held.exists) {
        if (held.data()?.digest !== itemDigest) throw new ImportSafetyError("invalid-job", "The stored import item does not match this request.");
        return;
      }
      if (job.state !== "preparing") throw new ImportSafetyError("invalid-job", "The import manifest is incomplete.");
      tx.create(ref, { digest: itemDigest, work: work[index]!, state: "pending", resolvedTradeId: null } satisfies ImportItemRecord);
      const prepared = job.prepared + 1;
      tx.update(jobRef(uid, id), { prepared, state: prepared === job.expected ? "ready" : "preparing", updatedAt: new Date().toISOString() });
    });
  }
  return (await jobRef(uid, id).get()).data() as ImportJob;
}

async function readDurablePlan(uid: string, accountId: string, id: string, job: ImportJob): Promise<ImportWorkItem[]> {
  if (!Number.isSafeInteger(job.planShards) || job.planShards < 1 || job.planShards > 16) throw new ImportSafetyError("invalid-job", "The durable import plan is unavailable.");
  const snapshots = await Promise.all(Array.from({ length: job.planShards }, (_, index) => planRef(uid, id, index).get()));
  const work: ImportWorkItem[] = [];
  snapshots.forEach((snapshot, index) => {
    const shard = snapshot.data() as ImportPlanShard | undefined;
    if (!snapshot.exists || shard?.version !== 1 || shard.start !== work.length || !Array.isArray(shard.items)) throw new ImportSafetyError("invalid-job", `Import plan shard ${index} is unavailable.`);
    work.push(...shard.items);
  });
  validateWork(work, accountId);
  if (work.length !== job.expected || digest(work) !== job.planDigest) throw new ImportSafetyError("invalid-job", "The durable import plan does not match its job.");
  return work;
}
async function applyImportItemLeased(uid: string, accountId: string, id: string, index: number,lease:HeldImportLease,verifiedPlan?:readonly ImportWorkItem[]): Promise<void> {
  assertPath(uid); assertPath(accountId); assertPath(id);
  if (!Number.isSafeInteger(index) || index < 0) throw new ImportSafetyError("invalid-job", "Invalid import item.");
  const held = (await itemRef(uid, id, index).get()).data() as ImportItemRecord | undefined;
  if (!held || held.work.input.accountId !== accountId) throw new ImportSafetyError("invalid-job", "The import item is unavailable.");
  const work = held.work;
  const root=await getImportJob(uid,accountId,id);if(!root)throw new ImportSafetyError("invalid-job","The durable plan is missing.");
  const plan=verifiedPlan??await readDurablePlan(uid,accountId,id,root);
  validateWork(plan,accountId);const planDigest=digest(plan);
  if(planDigest!==root.planDigest||digest(plan[index])!==held.digest)throw new ImportSafetyError("invalid-plan","Item does not match its complete immutable plan.");
  const groupId=isFinancialTradeInput(work.input)?work.input.financial.groupRef:null;
  const descriptor=groupId?plan.find(item=>item.financialGroup?.groupId===groupId)?.financialGroup:undefined;
  if(isFinancialTradeInput(work.input)&&!financialV2WritesEnabled())throw new WorkerControlRefusal("financial-writes-disabled");
  const token = randomUUID();
  const hooks: ImportWriteHooks = {
    mutationToken: token,
    ...(descriptor?{financialGroup:descriptor}:{}),
    async prepare(tx, existing) {
      const job = (await tx.get(jobRef(uid, id))).data() as ImportJob;
      const item = (await tx.get(itemRef(uid, id, index))).data() as ImportItemRecord;
      await assertImportLease(tx,lease);
      if(isFinancialTradeInput(work.input)&&!financialV2WritesEnabled())throw new WorkerControlRefusal("financial-writes-disabled");
      if (job.accountId !== accountId || job.planDigest!==planDigest || item.digest !== digest(work)) throw new ImportSafetyError("invalid-job", "The import item changed.");
      if (item.state !== "pending") return { skip: true, commit() {} };
      if (index !== job.processed) throw new ImportSafetyError("invalid-job-state", "Import items must be applied in manifest order.");
      if (!["ready", "applying", "retryable-failure"].includes(job.state) || job.prepared !== job.expected) throw new ImportSafetyError("invalid-job-state", "This import cannot currently be applied.");
      const coverage = await readCoverage(tx, uid, accountId);
      const documents = await readClaimDocuments(tx, uid, accountId, coverage, work.identities);
      const owner = resolveClaimOwner(documents, work.identities, work.tradeId);
      let resolved = existing;
      if (owner && owner !== work.tradeId) {
        const doc = await tx.get(getAdminDb().collection("users").doc(uid).collection("trades").doc(owner));
        if (!doc.exists) throw new ImportSafetyError("invalid-index", "An execution claim has no matching trade.");
        resolved = await decodeTradeForImportIndex(doc.id,doc.data()??{},{uid,transaction:tx});
      }
      if (resolved) {
        if (resolved.accountId !== accountId || financialSignature(resolved) !== financialSignature(work.input) || digest(resolved.executions.map((e) => e.fingerprint)) !== digest(work.input.executions.map((e) => e.fingerprint))) throw new ImportSafetyError("financial-conflict", "Existing executions carry different financial or allocation evidence. They were not overwritten or duplicated.");
      } else if (owner) throw new ImportSafetyError("invalid-index", "An execution claim has no matching trade.");
      let groupState:Awaited<ReturnType<typeof readFinancialGroupForItem>>|undefined;
      if(descriptor){
        if(resolved){const raw=(await tx.get(financialGroupRef(uid,descriptor.groupId))).data();if(!isFinancialGroupRecord(raw)||raw.state!=="complete"||raw.descriptor.descriptorDigest!==descriptor.descriptorDigest||!raw.committedMemberIds.includes(resolved.id))throw new ImportSafetyError("financial-conflict","Existing group is incomplete, invalidated or carries different evidence.");}
        else groupState=await readFinancialGroupForItem(tx,uid,descriptor,work.tradeId,id,planDigest,new Date().toISOString());
      }
      const outcome = resolved ? "duplicate" : "committed";
      const resolvedId = resolved?.id ?? work.tradeId;
      addClaims(documents, work.identities, resolvedId);
      const next = recordOutcome(job, outcome, new Date().toISOString());
      return { skip: Boolean(resolved), ...(groupState?{deltas:groupState.deltas}:{}), commit() {
        if(groupState)commitFinancialGroupItem(tx,groupState);
        writeClaims(tx, uid, accountId, coverage, documents);
        tx.set(coverageRef(uid, accountId), { ...coverage, token: resolved ? coverage.token : token });
        tx.update(itemRef(uid, id, index), { state: outcome, resolvedTradeId: resolvedId });
        tx.update(jobRef(uid, id), { ...next, tradesCreated: next.committed });
      } };
    },
  };
  await createTrade(uid, { ...work.input, importId: id }, undefined, work.tradeId, hooks);
}
async function runImportJobLeased(uid: string, accountId: string, id: string,lease:HeldImportLease): Promise<ImportJob> {
  const job = await getImportJob(uid, accountId, id);
  if (!job) throw new ImportSafetyError("invalid-job", "The import job is unavailable.");
  if (job.state === "completed") return job;
  if (job.state === "preparing") return job;
  const work=await readDurablePlan(uid,accountId,id,job);
  if(work.some(item=>isFinancialTradeInput(item.input))&&!financialV2WritesEnabled())throw new WorkerControlRefusal("financial-writes-disabled");
  if (job.state === "failed" || job.prepared !== job.expected) throw new ImportSafetyError("invalid-job-state", "The import needs its complete approved manifest before retrying.");
  await getAdminDb().runTransaction(async (tx) => {
    const current = (await tx.get(jobRef(uid, id))).data() as ImportJob;
    await assertImportLease(tx,lease);
    if (current.state !== "completed" && current.state !== "failed") tx.update(jobRef(uid, id), { attempts: nextWorkerCounter(current.attempts), state: "applying", failureCode: null });
  });
  try {
    const start = Date.now();
    // Items are applied in manifest order, so processed is a durable resume cursor.
    for (let index = job.processed; index < Math.min(job.expected, job.processed + IMPORT_BUDGET.itemsPerPass); index++) {
      if (Date.now() - start >= IMPORT_BUDGET.passMilliseconds) break;
      await applyImportItemLeased(uid, accountId, id, index,lease,work);
    }
  } catch (error) {
    if(error instanceof WorkerControlRefusal)throw error;
    const code = error instanceof ImportSafetyError ? error.code : "storage-unavailable";
    await getAdminDb().runTransaction(async (tx) => {
      const current = (await tx.get(jobRef(uid, id))).data() as ImportJob;
      await assertImportLease(tx,lease);
      if (current.state !== "completed" && current.state !== "failed") tx.update(jobRef(uid, id), { state: error instanceof ImportSafetyError && code !== "identity-coverage-required" ? "failed" : "retryable-failure", failureCode: code, updatedAt: new Date().toISOString() });
    });
    throw error;
  }
  return (await getImportJob(uid, accountId, id))!;
}

/** Resume strictly from the immutable persisted plan. No upload, parser or adapter is
 * involved, so retries cannot accidentally create a different logical import. */
async function resumeImportJobLeased(uid: string, accountId: string, id: string,lease:HeldImportLease): Promise<ImportJob> {
  let job = await getImportJob(uid, accountId, id);
  if (!job) throw new ImportSafetyError("invalid-job", "The import job is unavailable.");
  if (job.state === "completed") return job;
  if (job.state === "failed") throw new ImportSafetyError("invalid-job-state", "This import stopped on a safety conflict and cannot be resumed unchanged.");
  const work = await readDurablePlan(uid, accountId, id, job);
  if (job.state === "preparing") job = await prepareManifestPass(uid, accountId, id, work,lease);
  return job.state === "preparing" ? job : runImportJobLeased(uid, accountId, id,lease);
}

/** Public entry points acquire once; nested stages reuse the same fenced lease. */
export async function applyImportItem(uid:string,accountId:string,id:string,index:number):Promise<void>{await withImportLease(uid,accountId,id,l=>applyImportItemLeased(uid,accountId,id,index,l));}
export async function runImportJob(uid:string,accountId:string,id:string):Promise<ImportJob>{
 const job=await getImportJob(uid,accountId,id);if(!job)throw new ImportSafetyError("invalid-job","The import job is unavailable.");if(job.state==="completed"||job.state==="preparing")return job;
 return withImportLease(uid,accountId,id,l=>runImportJobLeased(uid,accountId,id,l)) as Promise<ImportJob>;
}
export async function resumeImportJob(uid:string,accountId:string,id:string):Promise<ImportJob>{return withImportLease(uid,accountId,id,l=>resumeImportJobLeased(uid,accountId,id,l)) as Promise<ImportJob>;}
/** Worker-only bounded pass; acquisition already validated the complete immutable plan. */
export async function resumeImportJobWithLease(lease:HeldImportLease):Promise<ImportJob>{return resumeImportJobLeased(lease.uid,lease.accountId,lease.jobId,lease);}
