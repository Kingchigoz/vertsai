import type { CapitalKind, TradingAccount } from "./accounts.ts";
import { parseUserDecimal } from "./decimal.ts";
import { parseAmountToMinor } from "./money.ts";
import { isTradingDay } from "./trading-day.ts";

/**
 * Finance: the business side of one trading account.
 *
 * ─── One ledger ────────────────────────────────────────────────────────────────────
 *
 * Every economic event (a fee paid, a payout received, a refund) is exactly one
 * FinanceEntry. Transactions, Payouts, Withdrawals, Evaluations and Overview are views of
 * that one list, which is what makes it impossible for the same dollar to be counted on two
 * screens. Two further records carry meaning without carrying money:
 *
 *   Evaluation         lifecycle of a challenge (start, status, result). Its fee is a
 *                      ledger entry that names the evaluation; the evaluation itself
 *                      stores no amount.
 *   PayoutAllocation   how one received payout was split. It references the payout by
 *                      id and is never a money movement, so it is never summed into a
 *                      total.
 *
 * ─── One account ───────────────────────────────────────────────────────────────────
 *
 * Every record lives beneath the account it belongs to and is denominated in that
 * account's currency. Nothing in this module can combine two accounts; the single
 * deliberate exception (a funded account's break-even including its linked source
 * evaluation's acquisition cost) lives in finance-metrics.ts and is labelled there.
 *
 * Pure: no Firestore, Next or React import.
 */

/* ───────────────────────────────────────────────────────────── categories ───── */

export const COST_CATEGORIES = [
  "evaluation",
  "reset",
  "activation",
  "platform_data",
  "software_tools",
  "other_cost",
] as const;

export const INCOME_CATEGORIES = ["payout", "refund", "other_income"] as const;

/**
 * The trader's own capital moving into or out of their own personal brokerage account.
 *
 *   deposit      personal capital put in. Not a cost and not income: funding, nothing more.
 *   withdrawal   money taken out. Not income — it may be principal as much as profit — and
 *                the money a personal account allocates.
 *
 * Neither is in Money In, Money Out, net or ROI, and neither is trading P&L. Each is
 * recorded once; a personal account's cash flow is measured from them in finance-metrics.
 */
export const TRANSFER_CATEGORIES = ["deposit", "withdrawal"] as const;

export const FINANCE_CATEGORIES = [...COST_CATEGORIES, ...INCOME_CATEGORIES, ...TRANSFER_CATEGORIES] as const;
export type FinanceCategory = (typeof FINANCE_CATEGORIES)[number];
export type CostCategory = (typeof COST_CATEGORIES)[number];
export type FinanceDirection = "out" | "in" | "transfer";

export const FINANCE_CATEGORY_LABELS: Record<FinanceCategory, string> = {
  evaluation: "Evaluation",
  reset: "Reset",
  activation: "Activation",
  platform_data: "Platform / Data",
  software_tools: "Software / Tools",
  other_cost: "Other",
  payout: "Payout",
  refund: "Refund",
  other_income: "Other income",
  deposit: "Deposit",
  withdrawal: "Withdrawal",
};

/**
 * What it costs to get and keep a prop account: the fee, a reset, an activation.
 * The only costs a funded account's break-even may take from its source evaluation.
 */
export const ACQUISITION_CATEGORIES = ["evaluation", "reset", "activation"] as const satisfies readonly CostCategory[];

export function isFinanceCategory(value: unknown): value is FinanceCategory {
  return typeof value === "string" && (FINANCE_CATEGORIES as readonly string[]).includes(value);
}

export function directionOf(category: FinanceCategory): FinanceDirection {
  if ((INCOME_CATEGORIES as readonly string[]).includes(category)) return "in";
  if ((TRANSFER_CATEGORIES as readonly string[]).includes(category)) return "transfer";
  return "out";
}

export function isAcquisitionCategory(category: FinanceCategory): boolean {
  return (ACQUISITION_CATEGORIES as readonly string[]).includes(category);
}

/**
 * Which categories an account may record, by what its money is.
 *
 * Payouts are funded-only: an evaluation pays nothing out. Deposits and withdrawals are
 * personal-only: the trader's own capital going into and out of their own account, never a
 * firm's money under another name.
 * An evaluation fee is recorded only through an Evaluation, never as a free-standing
 * transaction, so there is exactly one way for that money to enter the ledger.
 */
const ALLOWED: Record<CapitalKind, readonly FinanceCategory[]> = {
  evaluation: ["evaluation", "reset", "activation", "platform_data", "software_tools", "other_cost", "refund", "other_income"],
  funded: ["reset", "activation", "platform_data", "software_tools", "other_cost", "payout", "refund", "other_income"],
  cash: ["deposit", "withdrawal", "platform_data", "software_tools", "other_cost", "refund", "other_income"],
};

export function categoriesFor(capitalKind: CapitalKind): readonly FinanceCategory[] {
  return ALLOWED[capitalKind];
}

/**
 * Categories a trader picks in the "Add transaction" form. Everything the account may record
 * except an evaluation fee, which only ever enters the ledger with its Evaluation.
 */
export function transactionCategoriesFor(capitalKind: CapitalKind): FinanceCategory[] {
  return ALLOWED[capitalKind].filter((category) => category !== "evaluation");
}

export function acceptsPayouts(account: Pick<TradingAccount, "capitalKind">): boolean {
  return account.capitalKind === "funded";
}

export function acceptsEvaluations(account: Pick<TradingAccount, "capitalKind">): boolean {
  return account.capitalKind === "evaluation";
}

export function acceptsWithdrawals(account: Pick<TradingAccount, "capitalKind">): boolean {
  return account.capitalKind === "cash";
}

/* ──────────────────────────────────────────────────────────────── records ───── */

export const PAYOUT_STATUSES = ["pending", "received", "rejected"] as const;
export type PayoutStatus = (typeof PAYOUT_STATUSES)[number];

export const PAYOUT_STATUS_LABELS: Record<PayoutStatus, string> = {
  pending: "Pending",
  received: "Received",
  rejected: "Rejected",
};

/**
 * Where a withdrawal is: asked for and on its way, arrived in the trader's hands, or
 * called off. Only a completed withdrawal is counted as withdrawn, and only it is allocated.
 */
export const WITHDRAWAL_STATUSES = ["pending", "completed", "cancelled"] as const;
export type WithdrawalStatus = (typeof WITHDRAWAL_STATUSES)[number];

export const WITHDRAWAL_STATUS_LABELS: Record<WithdrawalStatus, string> = {
  pending: "Pending",
  completed: "Completed",
  cancelled: "Cancelled",
};

/** A withdrawal's own facts. The entry's amountMinor is the amount withdrawn. */
export interface WithdrawalDetails {
  status: WithdrawalStatus;
}

/**
 * A payout's own facts.
 *
 * The entry's amountMinor is the trader's share: the money that actually reaches them.
 * Gross and split are what the firm reported, kept so the share can be checked, and are
 * optional because not every firm states them.
 */
export interface PayoutDetails {
  grossMinor: number | null;
  /** Trader's share of the split in basis points: 8000 is 80%. */
  splitBps: number | null;
  status: PayoutStatus;
}

export interface FinanceEntry {
  id: string;
  category: FinanceCategory;
  direction: FinanceDirection;
  /** Civil date, YYYY-MM-DD, in the account's timezone. */
  occurredOn: string;
  /** Always positive. The direction carries the sign. */
  amountMinor: number;
  currency: string;
  description: string;
  notes: string;
  /** The evaluation this cost belongs to, for evaluation, reset and activation entries. */
  evaluationId: string | null;
  payout: PayoutDetails | null;
  withdrawal: WithdrawalDetails | null;
  revision: number;
  createdAt: string;
  updatedAt: string;
}

export const EVALUATION_STATUSES = ["active", "passed", "failed"] as const;
export type EvaluationStatus = (typeof EVALUATION_STATUSES)[number];

/**
 * active   still being traded.
 * passed   the firm's target was met and the evaluation was completed.
 * failed   ended without passing: a rule breached, time expired, or abandoned.
 *
 * Why it ended is the free-text `result`, because firms name their rules differently.
 */
export const EVALUATION_STATUS_LABELS: Record<EvaluationStatus, string> = {
  active: "Active",
  passed: "Passed",
  failed: "Failed",
};

export interface Evaluation {
  id: string;
  startedOn: string;
  endedOn: string | null;
  status: EvaluationStatus;
  result: string;
  notes: string;
  /** The ledger entry holding this evaluation's fee. Null only for a free evaluation. */
  feeEntryId: string | null;
  revision: number;
  createdAt: string;
  updatedAt: string;
}

export function isPayoutStatus(value: unknown): value is PayoutStatus {
  return typeof value === "string" && (PAYOUT_STATUSES as readonly string[]).includes(value);
}

export function isEvaluationStatus(value: unknown): value is EvaluationStatus {
  return typeof value === "string" && (EVALUATION_STATUSES as readonly string[]).includes(value);
}

/** A received payout is the only kind of payout that is income. */
export function isReceivedPayout(entry: FinanceEntry): boolean {
  return entry.category === "payout" && entry.payout?.status === "received";
}

export function isWithdrawalStatus(value: unknown): value is WithdrawalStatus {
  return typeof value === "string" && (WITHDRAWAL_STATUSES as readonly string[]).includes(value);
}

export function isCompletedWithdrawal(entry: FinanceEntry): boolean {
  return entry.category === "withdrawal" && entry.withdrawal?.status === "completed";
}

/**
 * The money an allocation can split: a received payout on a funded account, or a
 * completed withdrawal on a personal account. One allocation per such entry; nothing else.
 */
export function isAllocatableSource(entry: FinanceEntry): boolean {
  return isReceivedPayout(entry) || isCompletedWithdrawal(entry);
}

/** The kind of money a source entry is, for the words around it. */
export function sourceNoun(entry: Pick<FinanceEntry, "category">): "payout" | "withdrawal" {
  return entry.category === "withdrawal" ? "withdrawal" : "payout";
}

/* ───────────────────────────────────────────────────────────── validation ───── */

export const MAX_DESCRIPTION = 120;
export const MAX_NOTES = 500;
export const MAX_RESULT = 80;

/** Request ids are generated by the form so a double submit writes nothing twice. */
const REQUEST_ID = /^[A-Za-z0-9_-]{8,64}$/u;

export function isRequestId(value: unknown): value is string {
  return typeof value === "string" && REQUEST_ID.test(value);
}

/** A stored or requested document id. Checked before it is used in a path. */
export function isRecordId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,80}$/u.test(value);
}

export function isFinanceDate(value: unknown): value is string {
  if (!isTradingDay(value)) return false;
  const year = Number(value.slice(0, 4));
  return year >= 2000 && year <= 2100;
}

export type FieldErrors<K extends string> = Partial<Record<K, string>>;

export interface EntryInput {
  category: string;
  occurredOn: string;
  amount: string;
  description: string;
  notes: string;
  evaluationId?: string;
  /* Payout only. */
  gross?: string;
  split?: string;
  /* Payout or withdrawal. */
  status?: string;
}

export interface EntryDraft {
  category: FinanceCategory;
  direction: FinanceDirection;
  occurredOn: string;
  amountMinor: number;
  description: string;
  notes: string;
  evaluationId: string | null;
  payout: PayoutDetails | null;
  withdrawal: WithdrawalDetails | null;
}

type EntryField = "category" | "occurredOn" | "amount" | "description" | "notes" | "gross" | "split" | "status" | "evaluationId";

function money(text: string, currency: string): number | null {
  try {
    return parseAmountToMinor(text, currency);
  } catch {
    return null;
  }
}

/** "80" or "80.5" percent into basis points. Two decimal places at most; 0 < split ≤ 100. */
export function parseSplitBps(text: string): number | null {
  const value = parseUserDecimal(text);
  if (!value || value.scale > 2 || value.units <= 0n) return null;
  const bps = Number(value.units * 10n ** BigInt(2 - value.scale));
  return bps > 0 && bps <= 10_000 ? bps : null;
}

/** The share a split implies, half-even to the minor unit. Exact integer arithmetic. */
export function shareFromSplit(grossMinor: number, splitBps: number): number {
  const product = BigInt(grossMinor) * BigInt(splitBps);
  const quotient = product / 10_000n;
  const remainder = product % 10_000n;
  if (remainder * 2n > 10_000n || (remainder * 2n === 10_000n && quotient % 2n === 1n)) {
    return Number(quotient + 1n);
  }
  return Number(quotient);
}

/**
 * Validates untrusted form input for a ledger entry on this account.
 *
 * Category eligibility is decided from the account, not the request, so a hand-crafted
 * POST cannot put a payout on an evaluation. Amounts are parsed against the account's own
 * currency and refused, not rounded, when they carry more decimals than it has.
 */
export function validateEntryInput(
  input: EntryInput,
  account: Pick<TradingAccount, "capitalKind" | "currency">,
): { ok: true; draft: EntryDraft } | { ok: false; errors: FieldErrors<EntryField> } {
  const errors: FieldErrors<EntryField> = {};

  const category = isFinanceCategory(input.category) ? input.category : null;
  if (!category || !categoriesFor(account.capitalKind).includes(category)) {
    errors.category = "Choose a category this account can record.";
  }

  const occurredOn = input.occurredOn?.trim() ?? "";
  if (!isFinanceDate(occurredOn)) errors.occurredOn = "Choose a valid date.";

  const amountMinor = input.amount?.trim() ? money(input.amount, account.currency) : null;

  const description = (input.description ?? "").trim();
  if (description.length > MAX_DESCRIPTION) errors.description = `Keep it under ${MAX_DESCRIPTION} characters.`;
  const notes = (input.notes ?? "").trim();
  if (notes.length > MAX_NOTES) errors.notes = `Keep notes under ${MAX_NOTES} characters.`;

  const evaluationId = input.evaluationId?.trim() || null;
  if (evaluationId !== null && !isRecordId(evaluationId)) errors.evaluationId = "Choose a valid evaluation.";
  if (evaluationId !== null && category && !isAcquisitionCategory(category)) {
    errors.evaluationId = "Only evaluation, reset and activation costs belong to an evaluation.";
  }

  let payout: PayoutDetails | null = null;
  let finalAmount = amountMinor;

  if (category === "payout") {
    const status = isPayoutStatus(input.status) ? input.status : null;
    if (!status) errors.status = "Choose a status.";

    const grossText = input.gross?.trim() ?? "";
    const grossMinor = grossText ? money(grossText, account.currency) : null;
    if (grossText && (grossMinor === null || grossMinor <= 0)) {
      errors.gross = "Enter the gross payout, using this currency's decimals.";
    }

    const splitText = input.split?.trim() ?? "";
    const splitBps = splitText ? parseSplitBps(splitText) : null;
    if (splitText && splitBps === null) errors.split = "Enter a split between 0.01 and 100.";
    if (splitBps !== null && grossMinor === null && !errors.gross) {
      errors.gross = "A split needs the gross payout it applies to.";
    }

    // The share can be left blank when gross and split state it; it is then computed exactly.
    if (!input.amount?.trim() && grossMinor !== null && grossMinor > 0 && splitBps !== null) {
      finalAmount = shareFromSplit(grossMinor, splitBps);
    }

    if (finalAmount !== null && grossMinor !== null && finalAmount > grossMinor) {
      errors.amount = "Your share cannot be more than the gross payout.";
    }

    if (status) payout = { grossMinor: grossMinor && grossMinor > 0 ? grossMinor : null, splitBps, status };
  }

  let withdrawal: WithdrawalDetails | null = null;
  if (category === "withdrawal") {
    if (isWithdrawalStatus(input.status)) withdrawal = { status: input.status };
    else errors.status = "Choose a status.";
  }

  if (!errors.amount) {
    if (finalAmount === null) {
      errors.amount = input.amount?.trim()
        ? "Enter an amount like 97.50, using this currency's decimals."
        : "Enter an amount.";
    } else if (finalAmount <= 0) {
      errors.amount = "Enter an amount above zero.";
    }
  }

  if (Object.keys(errors).length > 0 || !category || finalAmount === null) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    draft: {
      category,
      direction: directionOf(category),
      occurredOn,
      amountMinor: finalAmount,
      description: description || FINANCE_CATEGORY_LABELS[category],
      notes,
      evaluationId,
      payout,
      withdrawal,
    },
  };
}

export interface EvaluationInput {
  startedOn: string;
  endedOn: string;
  status: string;
  result: string;
  notes: string;
  fee: string;
}

export interface EvaluationDraft {
  startedOn: string;
  endedOn: string | null;
  status: EvaluationStatus;
  result: string;
  notes: string;
  /** Zero is an honest free evaluation and writes no ledger entry. */
  feeMinor: number;
}

type EvaluationField = keyof EvaluationInput;

export function validateEvaluationInput(
  input: EvaluationInput,
  account: Pick<TradingAccount, "capitalKind" | "currency">,
): { ok: true; draft: EvaluationDraft } | { ok: false; errors: FieldErrors<EvaluationField> } {
  const errors: FieldErrors<EvaluationField> = {};
  if (!acceptsEvaluations(account)) {
    errors.status = "Evaluations are recorded on evaluation accounts.";
  }

  const startedOn = input.startedOn?.trim() ?? "";
  if (!isFinanceDate(startedOn)) errors.startedOn = "Choose the start date.";

  const status = isEvaluationStatus(input.status) ? input.status : null;
  if (!status) errors.status = "Choose a status.";

  const endedText = input.endedOn?.trim() ?? "";
  let endedOn: string | null = null;
  if (endedText) {
    if (!isFinanceDate(endedText)) errors.endedOn = "Choose a valid end date.";
    else if (isFinanceDate(startedOn) && endedText < startedOn) errors.endedOn = "It cannot end before it started.";
    else endedOn = endedText;
  }
  if (status === "active" && endedOn) errors.endedOn = "An active evaluation has not ended yet.";

  const fee = input.fee?.trim() ?? "";
  const feeMinor = fee ? money(fee, account.currency) : null;
  if (feeMinor === null || feeMinor < 0) {
    errors.fee = fee ? "Enter the fee, using this currency's decimals." : "Enter the fee you paid, or 0 if it was free.";
  }

  const result = (input.result ?? "").trim();
  if (result.length > MAX_RESULT) errors.result = `Keep the result under ${MAX_RESULT} characters.`;
  const notes = (input.notes ?? "").trim();
  if (notes.length > MAX_NOTES) errors.notes = `Keep notes under ${MAX_NOTES} characters.`;

  if (Object.keys(errors).length > 0 || !status || feeMinor === null) return { ok: false, errors };

  return { ok: true, draft: { startedOn, endedOn, status, result, notes, feeMinor } };
}

/**
 * Which edits a payout may take while an allocation stands on it.
 *
 * The allocation was reconciled against a specific received amount. Changing that amount,
 * or moving the payout out of Received, would leave a breakdown that no longer adds up,
 * so it is refused and the trader is told to remove the allocation first. Date,
 * description and notes do not touch the money and stay editable.
 */
export function allocatedPayoutEditRefusal(existing: FinanceEntry, draft: EntryDraft): string | null {
  if (existing.category === "withdrawal") {
    if (draft.category !== "withdrawal") return "An allocated withdrawal stays a withdrawal. Delete the allocation first.";
    if (draft.amountMinor !== existing.amountMinor) return "This withdrawal is allocated. Delete its allocation before changing the amount.";
    if (draft.withdrawal?.status !== "completed") return "This withdrawal is allocated. Delete its allocation before changing its status.";
    return null;
  }
  if (draft.category !== "payout") return "An allocated payout stays a payout. Delete the allocation first.";
  if (draft.amountMinor !== existing.amountMinor) {
    return "This payout is allocated. Delete its allocation before changing the amount.";
  }
  if (draft.payout?.status !== "received") {
    return "This payout is allocated. Delete its allocation before changing its status.";
  }
  if (draft.payout.grossMinor !== existing.payout?.grossMinor || draft.payout.splitBps !== existing.payout?.splitBps) {
    return "This payout is allocated. Delete its allocation before changing the gross or split.";
  }
  return null;
}
