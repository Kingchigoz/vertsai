"use server";

import { revalidatePath } from "next/cache";

import { getSessionUser } from "@/lib/auth/session";
import { paidAccessRefusal } from "@/lib/billing/access";
import { markPresence } from "@/lib/presence-server";
import { getAccount } from "@/lib/firestore/accounts";
import {
  FinanceRefusal,
  createEntry,
  createEvaluation,
  deleteAllocation,
  deleteEntry,
  deleteEvaluation,
  saveAllocation,
  saveAllocationPlan,
  updateEntry,
  updateEvaluation,
} from "@/lib/firestore/finance";
import {
  MAX_NOTES,
  isRecordId,
  isRequestId,
  validateEntryInput,
  validateEvaluationInput,
} from "@/lib/trading/finance";
import { validateAllocation, validatePlan, type LineInput } from "@/lib/trading/payout-allocation";

import type { FinanceActionState } from "./finance-action-state";

/*
 * Finance's server actions.
 *
 * Every one of them takes the owner from the verified session and the account from the
 * form, and then reads that account beneath the owner's own uid, so an account id that is
 * not theirs finds nothing. Input is validated here, and the repository re-checks
 * everything that depends on stored state inside its transaction.
 */

const field = (form: FormData, name: string) => {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
};

const refused = (message: string): FinanceActionState => ({ ok: false, message, errors: {} });
const done = (message: string | null = null): FinanceActionState => ({ ok: true, message, errors: {}, at: Date.now() });

type Owned =
  | { ok: false; error: FinanceActionState }
  | { ok: true; uid: string; account: NonNullable<Awaited<ReturnType<typeof getAccount>>> };

async function owned(form: FormData): Promise<Owned> {
  const user = await getSessionUser();
  if (!user) return { ok: false, error: refused("Your session has ended. Sign in again.") };
  const accountId = field(form, "accountId");
  if (!isRecordId(accountId)) return { ok: false, error: refused("Choose an account.") };
  const account = await getAccount(user.uid, accountId);
  if (!account) return { ok: false, error: refused("That account no longer exists.") };
  return { ok: true, uid: user.uid, account };
}

function revision(form: FormData): number | null {
  const value = Number(field(form, "revision"));
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

async function guard(run: () => Promise<FinanceActionState>): Promise<FinanceActionState> {
  try {
    const result = await run();
    if (result.ok) revalidatePath("/app/finance", "layout");
    return result;
  } catch (error) {
    if (error instanceof FinanceRefusal) return refused(error.message);
    console.error(`[finance] action failed: ${error instanceof Error ? error.name : "unknown"}`);
    return refused("That could not be saved. Nothing was changed. Try again.");
  }
}

/* ─────────────────────────────────────────────────────────────── entries ───── */

export async function saveEntryAction(_: FinanceActionState, form: FormData): Promise<FinanceActionState> {
  const scope = await owned(form);
  if (!scope.ok) return scope.error;
  const refusal = await paidAccessRefusal(scope.uid);
  if (refusal) return refused(refusal);
  const result = validateEntryInput(
    {
      category: field(form, "category"),
      occurredOn: field(form, "occurredOn"),
      amount: field(form, "amount"),
      description: field(form, "description"),
      notes: field(form, "notes"),
      evaluationId: field(form, "evaluationId"),
      gross: field(form, "gross"),
      split: field(form, "split"),
      status: field(form, "status"),
    },
    scope.account,
  );
  if (!result.ok) return { ok: false, message: "Check the highlighted fields.", errors: result.errors };

  return guard(async () => {
    const entryId = field(form, "entryId");
    if (entryId) {
      const expected = revision(form);
      if (!isRecordId(entryId) || expected === null) return refused("Reload and try again.");
      await updateEntry(scope.uid, scope.account.id, entryId, expected, result.draft);
      return done("Saved.");
    }
    const requestId = field(form, "requestId");
    if (!isRequestId(requestId)) return refused("Reload and try again.");
    await createEntry(scope.uid, scope.account.id, requestId, result.draft);
    /* Finance is under way, and this account's records have changed (lib/presence). */
    await markPresence(scope.uid, { finance: true, financeWrite: true });
    if (result.draft.category === "payout" && result.draft.payout?.status === "received") return done("Payout saved. It is ready to allocate.");
    if (result.draft.category === "withdrawal" && result.draft.withdrawal?.status === "completed") return done("Withdrawal saved. It is ready to allocate.");
    return done("Saved.");
  });
}

export async function deleteEntryAction(_: FinanceActionState, form: FormData): Promise<FinanceActionState> {
  const scope = await owned(form);
  if (!scope.ok) return scope.error;
  const entryId = field(form, "entryId");
  const expected = revision(form);
  if (!isRecordId(entryId) || expected === null) return refused("Reload and try again.");
  return guard(async () => {
    const outcome = await deleteEntry(scope.uid, scope.account.id, entryId, expected);
    /* That may have been the last record anywhere: not known until a page reads again. */
    await markPresence(scope.uid, { finance: null, financeWrite: true });
    return done(outcome.removedAllocation ? "Deleted, with its allocation." : "Deleted.");
  });
}

/* ──────────────────────────────────────────────────────────── evaluations ───── */

export async function saveEvaluationAction(_: FinanceActionState, form: FormData): Promise<FinanceActionState> {
  const scope = await owned(form);
  if (!scope.ok) return scope.error;
  const refusal = await paidAccessRefusal(scope.uid);
  if (refusal) return refused(refusal);
  const result = validateEvaluationInput(
    {
      startedOn: field(form, "startedOn"),
      endedOn: field(form, "endedOn"),
      status: field(form, "status"),
      result: field(form, "result"),
      notes: field(form, "notes"),
      fee: field(form, "fee"),
    },
    scope.account,
  );
  if (!result.ok) return { ok: false, message: "Check the highlighted fields.", errors: result.errors };

  return guard(async () => {
    const evaluationId = field(form, "evaluationId");
    if (evaluationId) {
      const expected = revision(form);
      if (!isRecordId(evaluationId) || expected === null) return refused("Reload and try again.");
      await updateEvaluation(scope.uid, scope.account.id, evaluationId, expected, result.draft);
      return done("Evaluation saved.");
    }
    const requestId = field(form, "requestId");
    if (!isRequestId(requestId)) return refused("Reload and try again.");
    await createEvaluation(scope.uid, scope.account.id, requestId, result.draft);
    await markPresence(scope.uid, { finance: true, financeWrite: true });
    return done("Evaluation saved.");
  });
}

export async function deleteEvaluationAction(_: FinanceActionState, form: FormData): Promise<FinanceActionState> {
  const scope = await owned(form);
  if (!scope.ok) return scope.error;
  const evaluationId = field(form, "evaluationId");
  const expected = revision(form);
  if (!isRecordId(evaluationId) || expected === null) return refused("Reload and try again.");
  return guard(async () => {
    await deleteEvaluation(scope.uid, scope.account.id, evaluationId, expected);
    await markPresence(scope.uid, { finance: null, financeWrite: true });
    return done("Evaluation deleted.");
  });
}

/* ───────────────────────────────────────────────────────────── allocation ───── */

function readLines(form: FormData, mode: "percent" | "amount"): LineInput[] {
  const keys = form.getAll("lineKey").map(String);
  const labels = form.getAll("lineLabel").map(String);
  const values = form.getAll("lineValue").map(String);
  return keys.map((key, i) => ({
    key,
    label: labels[i] ?? "",
    [mode === "percent" ? "percent" : "amount"]: values[i] ?? "",
  }));
}

export async function saveAllocationAction(_: FinanceActionState, form: FormData): Promise<FinanceActionState> {
  const scope = await owned(form);
  if (!scope.ok) return scope.error;
  const refusal = await paidAccessRefusal(scope.uid);
  if (refusal) return refused(refusal);
  const payoutId = field(form, "payoutId");
  /* What is being allocated, in the account's own words: a personal account allocates withdrawals. */
  const noun = scope.account.capitalKind === "cash" ? "withdrawal" : "payout";
  if (!isRecordId(payoutId)) return refused(`Choose a ${noun}.`);
  const mode = field(form, "mode") === "amount" ? "amount" : "percent";
  const payoutMinor = Number(field(form, "payoutMinor"));
  const notes = field(form, "notes").trim();
  if (notes.length > MAX_NOTES) return { ok: false, message: `Keep notes under ${MAX_NOTES} characters.`, errors: { notes: "Too long." } };

  const result = validateAllocation({ payoutMinor, currency: scope.account.currency, mode, lines: readLines(form, mode) });
  if (!result.ok) {
    return {
      ok: false,
      message: result.message ?? "Check the highlighted categories.",
      errors: Object.fromEntries(Object.entries(result.lineErrors).map(([i, m]) => [`line-${i}`, m])),
    };
  }
  const expectedText = field(form, "revision");
  const expected = expectedText ? revision(form) : null;
  if (expectedText && expected === null) return refused("Reload and try again.");

  return guard(async () => {
    await saveAllocation(scope.uid, scope.account.id, payoutId, expected, { mode, lines: result.lines, notes });
    return done(expected === null ? (noun === "withdrawal" ? "Withdrawal allocated." : "Payout allocated.") : "Allocation updated.");
  });
}

export async function deleteAllocationAction(_: FinanceActionState, form: FormData): Promise<FinanceActionState> {
  const scope = await owned(form);
  if (!scope.ok) return scope.error;
  const payoutId = field(form, "payoutId");
  const expected = revision(form);
  if (!isRecordId(payoutId) || expected === null) return refused("Reload and try again.");
  const noun = scope.account.capitalKind === "cash" ? "withdrawal" : "payout";
  return guard(async () => {
    await deleteAllocation(scope.uid, scope.account.id, payoutId, expected);
    return done(`Allocation deleted. The ${noun} is unallocated again.`);
  });
}

export async function savePlanAction(_: FinanceActionState, form: FormData): Promise<FinanceActionState> {
  const scope = await owned(form);
  if (!scope.ok) return scope.error;
  const refusal = await paidAccessRefusal(scope.uid);
  if (refusal) return refused(refusal);
  const result = validatePlan(readLines(form, "percent"));
  if (!result.ok) {
    return {
      ok: false,
      message: result.message ?? "Check the highlighted categories.",
      errors: Object.fromEntries(Object.entries(result.lineErrors).map(([i, m]) => [`line-${i}`, m])),
    };
  }
  const expectedText = field(form, "revision");
  const expected = expectedText ? revision(form) : null;
  return guard(async () => {
    await saveAllocationPlan(scope.uid, scope.account.id, expected, result.lines);
    return done("Default plan saved.");
  });
}
