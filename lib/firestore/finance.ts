import "server-only";

import { getAdminDb } from "@/lib/firestore/admin";
import { getAccount } from "@/lib/firestore/accounts";
import type { TradingAccount } from "@/lib/trading/accounts";
import {
  allocatedPayoutEditRefusal,
  categoriesFor,
  directionOf,
  isAllocatableSource,
  isEvaluationStatus,
  isFinanceCategory,
  isFinanceDate,
  isPayoutStatus,
  isWithdrawalStatus,
  sourceNoun,
  type EntryDraft,
  type Evaluation,
  type EvaluationDraft,
  type FinanceEntry,
  type PayoutDetails,
  type WithdrawalDetails,
} from "@/lib/trading/finance";
import {
  allocationReconciles,
  type AllocationLine,
  type AllocationMode,
  type AllocationPlan,
  type PayoutAllocation,
  type PlanLine,
} from "@/lib/trading/payout-allocation";

/**
 * Finance storage, beneath the account it belongs to.
 *
 *   users/{uid}/accounts/{accountId}/financeEntries/{entryId}     the ledger
 *   users/{uid}/accounts/{accountId}/financeEvaluations/{id}      evaluation lifecycle
 *   users/{uid}/accounts/{accountId}/payoutAllocations/{payoutId} one per payout
 *   users/{uid}/accounts/{accountId}/financeSettings/allocationPlan
 *
 * Living under the account buys three things for free: every read is scoped to one
 * account by its path, no query needs a composite index, and deleteAccount already
 * refuses an account that owns a subcollection, so Finance history cannot be orphaned.
 *
 * Every write that touches more than one document, or that depends on what another
 * document says, runs in a transaction that re-reads the account and the records it
 * relies on. A form's own revision number is checked against the stored one, so a stale
 * screen is refused rather than allowed to overwrite a newer save.
 */

export class FinanceRefusal extends Error {}
export class MalformedFinanceRecord extends Error {}

function accountDoc(uid: string, accountId: string) {
  return getAdminDb().collection("users").doc(uid).collection("accounts").doc(accountId);
}
const entries = (uid: string, accountId: string) => accountDoc(uid, accountId).collection("financeEntries");
const evaluations = (uid: string, accountId: string) => accountDoc(uid, accountId).collection("financeEvaluations");
const allocations = (uid: string, accountId: string) => accountDoc(uid, accountId).collection("payoutAllocations");
const planDoc = (uid: string, accountId: string) =>
  accountDoc(uid, accountId).collection("financeSettings").doc("allocationPlan");

/* ─────────────────────────────────────────────────────────────── reading ───── */

const text = (value: unknown, max: number) => (typeof value === "string" ? value.slice(0, max) : "");
const safeInt = (value: unknown) => typeof value === "number" && Number.isSafeInteger(value);
const stamp = (value: unknown) => (typeof value === "string" ? value : "");

function readPayout(raw: unknown): PayoutDetails {
  if (typeof raw !== "object" || raw === null) throw new MalformedFinanceRecord("payout details missing");
  const data = raw as Record<string, unknown>;
  if (!isPayoutStatus(data.status)) throw new MalformedFinanceRecord("payout status invalid");
  const gross = data.grossMinor ?? null;
  const split = data.splitBps ?? null;
  if (gross !== null && (!safeInt(gross) || (gross as number) <= 0)) throw new MalformedFinanceRecord("payout gross invalid");
  if (split !== null && (!safeInt(split) || (split as number) <= 0 || (split as number) > 10_000)) {
    throw new MalformedFinanceRecord("payout split invalid");
  }
  return { grossMinor: gross as number | null, splitBps: split as number | null, status: data.status };
}

function readWithdrawal(raw: unknown): WithdrawalDetails {
  if (typeof raw !== "object" || raw === null) throw new MalformedFinanceRecord("withdrawal details missing");
  const data = raw as Record<string, unknown>;
  if (!isWithdrawalStatus(data.status)) throw new MalformedFinanceRecord("withdrawal status invalid");
  return { status: data.status };
}

export function toEntry(id: string, data: FirebaseFirestore.DocumentData): FinanceEntry {
  if (!isFinanceCategory(data.category)) throw new MalformedFinanceRecord("category invalid");
  if (data.direction !== directionOf(data.category)) throw new MalformedFinanceRecord("direction disagrees with category");
  if (!isFinanceDate(data.occurredOn)) throw new MalformedFinanceRecord("date invalid");
  if (!safeInt(data.amountMinor) || data.amountMinor <= 0) throw new MalformedFinanceRecord("amount invalid");
  if (typeof data.currency !== "string" || !/^[A-Z]{3}$/u.test(data.currency)) throw new MalformedFinanceRecord("currency invalid");
  const payout = data.category === "payout" ? readPayout(data.payout) : null;
  const withdrawal = data.category === "withdrawal" ? readWithdrawal(data.withdrawal) : null;
  return {
    id,
    category: data.category,
    direction: data.direction,
    occurredOn: data.occurredOn,
    amountMinor: data.amountMinor,
    currency: data.currency,
    description: text(data.description, 200),
    notes: text(data.notes, 1000),
    evaluationId: typeof data.evaluationId === "string" ? data.evaluationId : null,
    payout,
    withdrawal,
    revision: safeInt(data.revision) ? data.revision : 0,
    createdAt: stamp(data.createdAt),
    updatedAt: stamp(data.updatedAt),
  };
}

function toEvaluation(id: string, data: FirebaseFirestore.DocumentData): Evaluation {
  if (!isFinanceDate(data.startedOn)) throw new MalformedFinanceRecord("evaluation start invalid");
  if (!isEvaluationStatus(data.status)) throw new MalformedFinanceRecord("evaluation status invalid");
  return {
    id,
    startedOn: data.startedOn,
    endedOn: isFinanceDate(data.endedOn) ? data.endedOn : null,
    status: data.status,
    result: text(data.result, 200),
    notes: text(data.notes, 1000),
    feeEntryId: typeof data.feeEntryId === "string" ? data.feeEntryId : null,
    revision: safeInt(data.revision) ? data.revision : 0,
    createdAt: stamp(data.createdAt),
    updatedAt: stamp(data.updatedAt),
  };
}

function readLines(raw: unknown): AllocationLine[] {
  if (!Array.isArray(raw)) throw new MalformedFinanceRecord("allocation lines missing");
  return raw.map((line) => {
    if (typeof line !== "object" || line === null) throw new MalformedFinanceRecord("allocation line invalid");
    const data = line as Record<string, unknown>;
    if (typeof data.key !== "string" || typeof data.label !== "string") throw new MalformedFinanceRecord("allocation line invalid");
    if (!safeInt(data.bps) || !safeInt(data.amountMinor)) throw new MalformedFinanceRecord("allocation line invalid");
    return { key: data.key, label: data.label.slice(0, 60), custom: data.custom === true, bps: data.bps as number, amountMinor: data.amountMinor as number };
  });
}

function toAllocation(id: string, data: FirebaseFirestore.DocumentData): PayoutAllocation {
  if (!safeInt(data.payoutAmountMinor) || typeof data.currency !== "string") throw new MalformedFinanceRecord("allocation invalid");
  return {
    payoutId: id,
    currency: data.currency,
    payoutAmountMinor: data.payoutAmountMinor,
    mode: data.mode === "amount" ? "amount" : "percent",
    lines: readLines(data.lines),
    notes: text(data.notes, 1000),
    allocatedAt: stamp(data.allocatedAt),
    updatedAt: stamp(data.updatedAt),
    revision: safeInt(data.revision) ? data.revision : 0,
  };
}

function toPlan(data: FirebaseFirestore.DocumentData): AllocationPlan {
  const lines: PlanLine[] = readLines(
    Array.isArray(data.lines) ? data.lines.map((l: Record<string, unknown>) => ({ ...l, amountMinor: 0 })) : data.lines,
  ).map((line) => ({ key: line.key, label: line.label, custom: line.custom, bps: line.bps }));
  if (lines.reduce((sum, l) => sum + l.bps, 0) !== 10_000) throw new MalformedFinanceRecord("plan does not total 100%");
  return { lines, updatedAt: stamp(data.updatedAt), revision: safeInt(data.revision) ? data.revision : 0 };
}

function collect<T>(docs: FirebaseFirestore.QueryDocumentSnapshot[], read: (id: string, data: FirebaseFirestore.DocumentData) => T, label: string) {
  const records: T[] = [];
  let malformed = 0;
  for (const doc of docs) {
    try {
      records.push(read(doc.id, doc.data()));
    } catch (error) {
      if (!(error instanceof MalformedFinanceRecord)) throw error;
      // Document id only — never contents, never the uid.
      console.error(`[finance] malformed ${label} ${doc.id}: ${error.message}`);
      malformed += 1;
    }
  }
  return { records, malformed };
}

/**
 * Whether the trader has any Finance record on any of these accounts — the difference
 * between a trader who has not started using Finance and one looking at an empty account.
 * Count aggregations only, stopping at the first account that has something.
 */
export async function hasFinanceRecords(uid: string, accountIds: readonly string[]): Promise<boolean> {
  for (const accountId of accountIds) {
    const [ledger, challenges] = await Promise.all([entries(uid, accountId).count().get(), evaluations(uid, accountId).count().get()]);
    if (ledger.data().count + challenges.data().count > 0) return true;
  }
  return false;
}

export interface AccountFinance {
  entries: FinanceEntry[];
  evaluations: Evaluation[];
  allocations: PayoutAllocation[];
  plan: AllocationPlan | null;
  /**
   * Records that could not be read. They are excluded from every figure and the page
   * says so, rather than one bad document taking Finance down or silently vanishing.
   */
  malformedCount: number;
}

export async function readAccountFinance(uid: string, accountId: string): Promise<AccountFinance> {
  const [entrySnap, evaluationSnap, allocationSnap, planSnap] = await Promise.all([
    entries(uid, accountId).get(),
    evaluations(uid, accountId).get(),
    allocations(uid, accountId).get(),
    planDoc(uid, accountId).get(),
  ]);
  const e = collect(entrySnap.docs, toEntry, "entry");
  const v = collect(evaluationSnap.docs, toEvaluation, "evaluation");
  const a = collect(allocationSnap.docs, toAllocation, "allocation");
  let plan: AllocationPlan | null = null;
  let planMalformed = 0;
  if (planSnap.exists) {
    try {
      plan = toPlan(planSnap.data() ?? {});
    } catch (error) {
      if (!(error instanceof MalformedFinanceRecord)) throw error;
      console.error(`[finance] malformed allocation plan: ${error.message}`);
      planMalformed = 1;
    }
  }
  const newest = (x: FinanceEntry, y: FinanceEntry) => y.occurredOn.localeCompare(x.occurredOn) || y.createdAt.localeCompare(x.createdAt);
  return {
    entries: e.records.sort(newest),
    evaluations: v.records.sort((x, y) => y.startedOn.localeCompare(x.startedOn) || y.createdAt.localeCompare(x.createdAt)),
    allocations: a.records,
    plan,
    malformedCount: e.malformed + v.malformed + a.malformed + planMalformed,
  };
}

/**
 * The one cross-account read in Finance, for Break-even only.
 *
 * Called with a source account that finance-metrics' checkBreakEvenSource has already
 * validated against the trader's own accounts. Nothing else in Finance may import this;
 * a test holds that line.
 */
export async function readLinkedSourceEntries(uid: string, source: TradingAccount): Promise<FinanceEntry[]> {
  const snap = await entries(uid, source.id).get();
  return collect(snap.docs, toEntry, "entry").records;
}

/* ─────────────────────────────────────────────────────────────── writing ───── */

type Tx = FirebaseFirestore.Transaction;

async function requireAccount(uid: string, accountId: string, tx: Tx): Promise<TradingAccount> {
  const account = await getAccount(uid, accountId, tx);
  if (!account) throw new FinanceRefusal("That account no longer exists.");
  return account;
}

function requireRevision(stored: number, expected: number) {
  if (stored !== expected) {
    throw new FinanceRefusal("This was changed somewhere else since you opened it. Reload and try again.");
  }
}

function entryData(draft: EntryDraft, account: TradingAccount) {
  return {
    category: draft.category,
    direction: draft.direction,
    occurredOn: draft.occurredOn,
    amountMinor: draft.amountMinor,
    currency: account.currency,
    description: draft.description,
    notes: draft.notes,
    evaluationId: draft.evaluationId,
    payout: draft.payout,
    withdrawal: draft.withdrawal,
  };
}

function checkEligible(account: TradingAccount, draft: EntryDraft) {
  if (!categoriesFor(account.capitalKind).includes(draft.category)) {
    throw new FinanceRefusal("This account cannot record that kind of transaction.");
  }
  if (draft.category === "evaluation") {
    throw new FinanceRefusal("Evaluation fees are recorded with the evaluation itself.");
  }
}

async function checkEvaluationLink(uid: string, accountId: string, draft: EntryDraft, tx: Tx) {
  if (!draft.evaluationId) return;
  const evaluation = await tx.get(evaluations(uid, accountId).doc(draft.evaluationId));
  if (!evaluation.exists) throw new FinanceRefusal("That evaluation no longer exists.");
}

export type WriteOutcome = { id: string; duplicate: boolean };

/**
 * Creates one ledger entry, exactly once.
 *
 * The id is the form's own request id, and the write is a create: a double click, a
 * retried request or a back-button resubmit finds the entry already there and writes
 * nothing, so a payout can never be recorded twice by accident.
 */
export async function createEntry(uid: string, accountId: string, requestId: string, draft: EntryDraft): Promise<WriteOutcome> {
  return getAdminDb().runTransaction(async (tx) => {
    const ref = entries(uid, accountId).doc(requestId);
    const account = await requireAccount(uid, accountId, tx);
    const existing = await tx.get(ref);
    if (existing.exists) return { id: requestId, duplicate: true };
    checkEligible(account, draft);
    await checkEvaluationLink(uid, accountId, draft, tx);
    const now = new Date().toISOString();
    tx.create(ref, { ...entryData(draft, account), revision: 1, createdAt: now, updatedAt: now });
    return { id: requestId, duplicate: false };
  });
}

export async function updateEntry(uid: string, accountId: string, entryId: string, expectedRevision: number, draft: EntryDraft): Promise<void> {
  await getAdminDb().runTransaction(async (tx) => {
    const ref = entries(uid, accountId).doc(entryId);
    const account = await requireAccount(uid, accountId, tx);
    const snap = await tx.get(ref);
    if (!snap.exists) throw new FinanceRefusal("That transaction no longer exists.");
    const existing = toEntry(snap.id, snap.data() ?? {});
    requireRevision(existing.revision, expectedRevision);
    if (existing.category === "evaluation") throw new FinanceRefusal("Edit an evaluation fee from Evaluations.");
    if (existing.currency !== account.currency) throw new FinanceRefusal("This transaction is in a different currency from its account.");
    checkEligible(account, draft);
    await checkEvaluationLink(uid, accountId, draft, tx);
    if (existing.category === "payout" || existing.category === "withdrawal") {
      const allocation = await tx.get(allocations(uid, accountId).doc(entryId));
      if (allocation.exists) {
        const refusal = allocatedPayoutEditRefusal(existing, draft);
        if (refusal) throw new FinanceRefusal(refusal);
      }
    }
    tx.update(ref, { ...entryData(draft, account), revision: existing.revision + 1, updatedAt: new Date().toISOString() });
  });
}

/**
 * Deletes one ledger entry.
 *
 * A payout or withdrawal takes its allocation with it in the same transaction: an
 * allocation of money that no longer exists would be a breakdown of nothing. The trader is told this
 * before confirming. An evaluation fee is deleted only with its evaluation.
 */
export async function deleteEntry(uid: string, accountId: string, entryId: string, expectedRevision: number): Promise<{ removedAllocation: boolean }> {
  return getAdminDb().runTransaction(async (tx) => {
    const ref = entries(uid, accountId).doc(entryId);
    const snap = await tx.get(ref);
    if (!snap.exists) return { removedAllocation: false };
    const existing = toEntry(snap.id, snap.data() ?? {});
    requireRevision(existing.revision, expectedRevision);
    if (existing.category === "evaluation") throw new FinanceRefusal("Delete an evaluation fee by deleting its evaluation.");
    let removedAllocation = false;
    if (existing.category === "payout" || existing.category === "withdrawal") {
      const allocationRef = allocations(uid, accountId).doc(entryId);
      const allocation = await tx.get(allocationRef);
      if (allocation.exists) {
        tx.delete(allocationRef);
        removedAllocation = true;
      }
    }
    tx.delete(ref);
    return { removedAllocation };
  });
}

/* ────────────────────────────────────────────────────────────── evaluations ───── */

function feeData(draft: EvaluationDraft, account: TradingAccount, evaluationId: string) {
  return {
    category: "evaluation",
    direction: "out",
    occurredOn: draft.startedOn,
    amountMinor: draft.feeMinor,
    currency: account.currency,
    description: "Evaluation fee",
    notes: "",
    evaluationId,
    payout: null,
    withdrawal: null,
  };
}

function evaluationData(draft: EvaluationDraft, feeEntryId: string | null) {
  return {
    startedOn: draft.startedOn,
    endedOn: draft.endedOn,
    status: draft.status,
    result: draft.result,
    notes: draft.notes,
    feeEntryId,
  };
}

/**
 * An evaluation and its fee, written together.
 *
 * The fee is a ledger entry whose id is derived from the evaluation's, so the pair is
 * created once or not at all, and the fee is the only record of that money anywhere.
 */
export async function createEvaluation(uid: string, accountId: string, requestId: string, draft: EvaluationDraft): Promise<WriteOutcome> {
  return getAdminDb().runTransaction(async (tx) => {
    const ref = evaluations(uid, accountId).doc(requestId);
    const feeRef = entries(uid, accountId).doc(`${requestId}-fee`);
    const account = await requireAccount(uid, accountId, tx);
    const existing = await tx.get(ref);
    if (existing.exists) return { id: requestId, duplicate: true };
    if (account.capitalKind !== "evaluation") throw new FinanceRefusal("Evaluations are recorded on evaluation accounts.");
    const now = new Date().toISOString();
    const withFee = draft.feeMinor > 0;
    tx.create(ref, { ...evaluationData(draft, withFee ? feeRef.id : null), revision: 1, createdAt: now, updatedAt: now });
    if (withFee) tx.create(feeRef, { ...feeData(draft, account, requestId), revision: 1, createdAt: now, updatedAt: now });
    return { id: requestId, duplicate: false };
  });
}

export async function updateEvaluation(uid: string, accountId: string, evaluationId: string, expectedRevision: number, draft: EvaluationDraft): Promise<void> {
  await getAdminDb().runTransaction(async (tx) => {
    const ref = evaluations(uid, accountId).doc(evaluationId);
    const account = await requireAccount(uid, accountId, tx);
    const snap = await tx.get(ref);
    if (!snap.exists) throw new FinanceRefusal("That evaluation no longer exists.");
    const existing = toEvaluation(snap.id, snap.data() ?? {});
    requireRevision(existing.revision, expectedRevision);
    const feeRef = entries(uid, accountId).doc(existing.feeEntryId ?? `${evaluationId}-fee`);
    const feeSnap = await tx.get(feeRef);
    const now = new Date().toISOString();

    let feeEntryId: string | null = null;
    if (draft.feeMinor > 0) {
      feeEntryId = feeRef.id;
      if (feeSnap.exists) {
        const fee = toEntry(feeSnap.id, feeSnap.data() ?? {});
        if (fee.currency !== account.currency) throw new FinanceRefusal("This evaluation's fee is in a different currency from its account.");
        tx.update(feeRef, { amountMinor: draft.feeMinor, occurredOn: draft.startedOn, revision: fee.revision + 1, updatedAt: now });
      } else {
        tx.create(feeRef, { ...feeData(draft, account, evaluationId), revision: 1, createdAt: now, updatedAt: now });
      }
    } else if (feeSnap.exists) {
      tx.delete(feeRef);
    }
    tx.update(ref, { ...evaluationData(draft, feeEntryId), revision: existing.revision + 1, updatedAt: now });
  });
}

/**
 * Deletes an evaluation and its fee together.
 *
 * Resets and activations that name this evaluation are separate payments, so they are
 * not swept away with it: the delete is refused until they are removed or re-linked,
 * and the trader is told how many there are.
 */
export async function deleteEvaluation(uid: string, accountId: string, evaluationId: string, expectedRevision: number): Promise<void> {
  await getAdminDb().runTransaction(async (tx) => {
    const ref = evaluations(uid, accountId).doc(evaluationId);
    const snap = await tx.get(ref);
    if (!snap.exists) return;
    const existing = toEvaluation(snap.id, snap.data() ?? {});
    requireRevision(existing.revision, expectedRevision);
    const linked = await tx.get(entries(uid, accountId).where("evaluationId", "==", evaluationId));
    const others = linked.docs.filter((doc) => doc.id !== existing.feeEntryId);
    if (others.length > 0) {
      throw new FinanceRefusal(
        `${others.length} other ${others.length === 1 ? "charge is" : "charges are"} linked to this evaluation. Remove or re-link ${others.length === 1 ? "it" : "them"} first.`,
      );
    }
    for (const doc of linked.docs) tx.delete(doc.ref);
    tx.delete(ref);
  });
}

/* ───────────────────────────────────────────────────────────── allocation ───── */

/**
 * Saves the allocation of one received payout.
 *
 * `expectedRevision` null means "allocate for the first time" and is refused if the payout
 * already has one, which is what stops two tabs allocating the same payout twice. A number
 * means "edit that allocation" and must match the stored revision. The payout is re-read
 * here and the lines re-checked against its amount now, not the amount the form was
 * opened with.
 */
export async function saveAllocation(
  uid: string,
  accountId: string,
  payoutId: string,
  expectedRevision: number | null,
  allocation: { mode: AllocationMode; lines: AllocationLine[]; notes: string },
): Promise<void> {
  await getAdminDb().runTransaction(async (tx) => {
    const account = await requireAccount(uid, accountId, tx);
    const payoutSnap = await tx.get(entries(uid, accountId).doc(payoutId));
    const ref = allocations(uid, accountId).doc(payoutId);
    const existing = await tx.get(ref);
    if (!payoutSnap.exists) throw new FinanceRefusal("That money is no longer recorded.");
    const payout = toEntry(payoutSnap.id, payoutSnap.data() ?? {});
    const noun = sourceNoun(payout);
    if (!isAllocatableSource(payout)) {
      throw new FinanceRefusal("Only a received payout or a completed withdrawal can be allocated.");
    }
    if (payout.currency !== account.currency) throw new FinanceRefusal(`This ${noun} is in a different currency from its account.`);
    if (!allocationReconciles(allocation.lines, payout.amountMinor)) {
      throw new FinanceRefusal(`The allocation no longer adds up to this ${noun}. Reload and try again.`);
    }
    const now = new Date().toISOString();
    const data = {
      currency: payout.currency,
      payoutAmountMinor: payout.amountMinor,
      mode: allocation.mode,
      lines: allocation.lines,
      notes: allocation.notes,
      updatedAt: now,
    };
    if (expectedRevision === null) {
      if (existing.exists) throw new FinanceRefusal(`This ${noun} is already allocated. Open it from Allocation history to edit it.`);
      tx.create(ref, { ...data, allocatedAt: now, revision: 1 });
    } else {
      if (!existing.exists) throw new FinanceRefusal(`That allocation was deleted. Allocate the ${noun} again.`);
      const stored = toAllocation(existing.id, existing.data() ?? {});
      requireRevision(stored.revision, expectedRevision);
      tx.update(ref, { ...data, revision: stored.revision + 1 });
    }
  });
}

/** Removes the allocation only. The payout is not read for writing and is never touched. */
export async function deleteAllocation(uid: string, accountId: string, payoutId: string, expectedRevision: number): Promise<void> {
  await getAdminDb().runTransaction(async (tx) => {
    const ref = allocations(uid, accountId).doc(payoutId);
    const existing = await tx.get(ref);
    if (!existing.exists) return;
    const stored = toAllocation(existing.id, existing.data() ?? {});
    requireRevision(stored.revision, expectedRevision);
    tx.delete(ref);
  });
}

export async function saveAllocationPlan(uid: string, accountId: string, expectedRevision: number | null, lines: PlanLine[]): Promise<void> {
  await getAdminDb().runTransaction(async (tx) => {
    await requireAccount(uid, accountId, tx);
    const ref = planDoc(uid, accountId);
    const existing = await tx.get(ref);
    const now = new Date().toISOString();
    if (existing.exists) {
      const revision = safeInt(existing.data()?.revision) ? (existing.data()!.revision as number) : 0;
      if (expectedRevision !== null) requireRevision(revision, expectedRevision);
      else throw new FinanceRefusal("A plan was saved somewhere else. Reload and try again.");
      tx.update(ref, { lines, updatedAt: now, revision: revision + 1 });
    } else {
      tx.create(ref, { lines, updatedAt: now, revision: 1 });
    }
  });
}
