"use client";

import { startTransition, useActionState, useMemo, useState } from "react";

import { saveEntryAction } from "@/app/app/finance/actions";
import { INITIAL_ACTION_STATE } from "@/app/app/finance/finance-action-state";
import { cn } from "@/lib/cn";
import {
  FINANCE_CATEGORY_LABELS,
  PAYOUT_STATUSES,
  PAYOUT_STATUS_LABELS,
  WITHDRAWAL_STATUSES,
  WITHDRAWAL_STATUS_LABELS,
  isAcquisitionCategory,
  parseSplitBps,
  shareFromSplit,
  type FinanceCategory,
  type FinanceEntry,
} from "@/lib/trading/finance";
import { currencyExponent, minorToString, parseAmountToMinor } from "@/lib/trading/money";

import { Control, FormField, FormMessage, PRIMARY_BUTTON, SECONDARY_BUTTON, Select, TextArea, newRequestId, useCloseOnSuccess } from "./FinanceDialog";
import { money } from "./format";

/*
 * A personal account's categories, grouped so that putting your own money in can never look
 * like spending it: a deposit sits with withdrawals under "Your capital", apart from expenses.
 * Each category says in one line what it is for.
 */
const PERSONAL_HINTS: Partial<Record<FinanceCategory, string>> = {
  deposit: "Your own money moved into this account. Not an expense.",
  withdrawal: "Money moved out of this account to you.",
  platform_data: "Money spent on trading: a platform or market data.",
  software_tools: "Money spent on trading: software or a tool.",
  other_cost: "Money spent on trading that fits no other category.",
  refund: "Money back from an earlier cost.",
  other_income: "A credit that fits none of the above.",
};

export interface EntryFormAccount {
  id: string;
  currency: string;
  propFirm: string | null;
  name: string;
}

/** Submits without React's post-action form reset, so a refused save keeps what was typed. */
export function useFormSubmit(formAction: (form: FormData) => void) {
  return (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    startTransition(() => formAction(data));
  };
}

/**
 * Adds or edits one ledger entry. A payout is the same form with its own facts: gross,
 * split, the share that reaches the trader, and whether it has actually arrived.
 */
/* "What is it?": the record's kind first, then only that kind's own fields (approved redesign, King 2026-10-14). */
type Kind = "cost" | "payout" | "refund" | "other_income" | "deposit" | "withdrawal" | "expense" | "credit";
const KIND_LABEL: Record<Kind, string> = { cost: "Cost", payout: "Payout", refund: "Refund", other_income: "Other income", deposit: "Deposit", withdrawal: "Withdrawal", expense: "Expense", credit: "Credit" };
const MONTHS_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

function kindOf(category: FinanceCategory, personal: boolean): Kind {
  if (personal) {
    if (category === "deposit" || category === "withdrawal") return category;
    return category === "refund" || category === "other_income" ? "credit" : "expense";
  }
  if (category === "payout" || category === "refund" || category === "other_income") return category;
  return "cost";
}

function Chips({ label, options, value, onChange }: { label: string; options: [string, string][]; value: string; onChange: (v: string) => void }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-1.5">
      {options.map(([id, text]) => (
        <button
          key={id}
          type="button"
          role="radio"
          aria-checked={value === id}
          onClick={() => onChange(id)}
          className={cn("h-9 rounded-full border px-3.5 text-[0.8125rem] font-medium transition-colors duration-150", value === id ? "bg-text text-bg border-transparent" : "border-line text-muted hover:text-text hover:border-line-strong")}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

export function EntryForm({
  account,
  categories,
  evaluations,
  entry,
  initialCategory,
  today,
  onCancel,
  onDone,
}: {
  account: EntryFormAccount;
  categories: readonly FinanceCategory[];
  evaluations: readonly { id: string; label: string }[];
  entry?: FinanceEntry;
  initialCategory?: FinanceCategory;
  today: string;
  onCancel: () => void;
  onDone: (message: string | null) => void;
}) {
  const [state, formAction, pending] = useActionState(saveEntryAction, INITIAL_ACTION_STATE);
  const [category, setCategory] = useState<FinanceCategory>(entry?.category ?? initialCategory ?? categories[0]);
  const [requestId] = useState(newRequestId);
  const [gross, setGross] = useState(entry?.payout?.grossMinor ? minorToString(entry.payout.grossMinor, account.currency) : "");
  const [split, setSplit] = useState(entry?.payout?.splitBps ? String(entry.payout.splitBps / 100) : "");
  const [share, setShare] = useState(entry ? minorToString(entry.amountMinor, account.currency) : "");
  const [date, setDate] = useState(entry?.occurredOn ?? today);
  const [payoutStatus, setPayoutStatus] = useState<string>(entry?.payout?.status ?? "received");
  const [withdrawalStatus, setWithdrawalStatus] = useState<string>(entry?.withdrawal?.status ?? "completed");
  useCloseOnSuccess(state, onDone);
  const submit = useFormSubmit(formAction);
  const errors = state.errors;
  const payout = category === "payout";
  const withdrawal = category === "withdrawal";
  const deposit = category === "deposit";
  const personal = categories.includes("deposit");
  const decimals = currencyExponent(account.currency);

  /* The kinds this account can record, in the order the design names them, and each kind's own categories. */
  const kindOrder: Kind[] = personal ? ["deposit", "withdrawal", "expense", "credit"] : ["cost", "payout", "refund", "other_income"];
  const kinds = kindOrder.filter((k) => categories.some((c) => kindOf(c, personal) === k));
  const kind = kindOf(category, personal);
  const subCategories = categories.filter((c) => kindOf(c, personal) === kind);
  const chooseKind = (next: Kind) => {
    if (next === kind) return;
    const first = categories.find((c) => kindOf(c, personal) === next);
    if (first) setCategory(first);
  };

  const implied = useMemo(() => {
    const bps = parseSplitBps(split);
    let grossMinor: number | null = null;
    try {
      grossMinor = parseAmountToMinor(gross, account.currency);
    } catch {
      grossMinor = null;
    }
    return grossMinor && grossMinor > 0 && bps ? shareFromSplit(grossMinor, bps) : null;
  }, [gross, split, account.currency]);

  /* How it will count, said before saving. */
  const amountMinor = (() => {
    try {
      const value = share ? parseAmountToMinor(share, account.currency) : implied;
      return value && value > 0 ? value : null;
    } catch {
      return null;
    }
  })();
  const month = /^\d{4}-\d{2}/.test(date) ? MONTHS_LONG[Number(date.slice(5, 7)) - 1] : null;
  const shown = amountMinor !== null ? money(amountMinor, account.currency) : null;
  const counts = !shown || !month
    ? null
    : payout
      ? payoutStatus === "received"
        ? `Counts as +${shown} received in ${month}, and can be allocated.`
        : payoutStatus === "pending"
          ? "Pending: shown, not counted until it is received."
          : "Rejected: shown, never counted."
      : withdrawal
        ? withdrawalStatus === "completed"
          ? `Moves ${shown} out of the account in ${month}, and can be allocated. Not a cost, not trading P&L.`
          : withdrawalStatus === "pending"
            ? "Pending: shown, not counted until it is completed."
            : "Cancelled: shown, never counted."
        : deposit
          ? `Moves ${shown} into the account in ${month}. Not a cost, not trading P&L.`
          : kind === "cost" || kind === "expense"
            ? `Counts as \u2212${shown} spent in ${month}.`
            : `Counts as +${shown} in ${month}.`;

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-5 px-5 py-5 sm:px-6">
      <input type="hidden" name="accountId" value={account.id} />
      <input type="hidden" name="category" value={category} />
      {entry ? (
        <>
          <input type="hidden" name="entryId" value={entry.id} />
          <input type="hidden" name="revision" value={entry.revision} />
        </>
      ) : (
        <input type="hidden" name="requestId" value={requestId} />
      )}

      {kinds.length > 1 ? (
        <div>
          <p className="text-muted text-[0.8125rem]">What is it?</p>
          <div className="mt-1.5">
            <Chips label="What is it?" options={kinds.map((k) => [k, KIND_LABEL[k]])} value={kind} onChange={(k) => chooseKind(k as Kind)} />
          </div>
          {errors.category ? <p className="text-error mt-1 text-[0.8125rem]">{errors.category}</p> : null}
        </div>
      ) : null}
      {subCategories.length > 1 ? (
        <div>
          <p className="text-muted text-[0.8125rem]">{kind === "credit" ? "Kind of credit" : "Category"}</p>
          <div className="mt-1.5">
            <Chips label="Category" options={subCategories.map((c) => [c, FINANCE_CATEGORY_LABELS[c]])} value={category} onChange={(c) => setCategory(c as FinanceCategory)} />
          </div>
          {personal && PERSONAL_HINTS[category] ? <p className="text-faint mt-1 text-[0.75rem]">{PERSONAL_HINTS[category]}</p> : null}
        </div>
      ) : null}

      {payout ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField id="entry-gross" label={`Gross payout (${account.currency})`} hint="What the firm paid out, before the split" error={errors.gross}>
            <Control name="gross" inputMode="decimal" autoComplete="off" value={gross} onChange={(e) => setGross(e.target.value)} placeholder={decimals ? "0.00" : "0"} />
          </FormField>
          <FormField id="entry-split" label="Your split (%)" hint="Optional, e.g. 80" error={errors.split}>
            <Control name="split" inputMode="decimal" autoComplete="off" value={split} onChange={(e) => setSplit(e.target.value)} placeholder="e.g. 80" />
          </FormField>
          <FormField
            id="entry-amount"
            label="Your share"
            hint={implied !== null && !share ? `Will be saved as ${money(implied, account.currency)} from the split` : "The money that reaches you"}
            error={errors.amount}
          >
            <Control name="amount" inputMode="decimal" autoComplete="off" value={share} onChange={(e) => setShare(e.target.value)} placeholder={implied !== null ? minorToString(implied, account.currency) : ""} />
          </FormField>
          <FormField id="entry-date" label="Payout date" error={errors.occurredOn}>
            <Control type="date" name="occurredOn" value={date} onChange={(e) => setDate(e.target.value)} max="2100-12-31" required />
          </FormField>
          <div className="sm:col-span-2">
            <p className="text-muted text-[0.8125rem]">Status</p>
            <input type="hidden" name="status" value={payoutStatus} />
            <div className="mt-1.5">
              <Chips label="Status" options={PAYOUT_STATUSES.map((s) => [s, PAYOUT_STATUS_LABELS[s]])} value={payoutStatus} onChange={setPayoutStatus} />
            </div>
            <p className={errors.status ? "text-error mt-1 text-[0.8125rem]" : "text-faint mt-1 text-[0.75rem]"}>{errors.status ?? "Only received payouts count and can be allocated."}</p>
          </div>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField id="entry-amount" label={`Amount (${account.currency})`} error={errors.amount}>
            <Control name="amount" inputMode="decimal" autoComplete="off" value={share} onChange={(e) => setShare(e.target.value)} placeholder={decimals ? "0.00" : "0"} />
          </FormField>
          <FormField id="entry-date" label={withdrawal ? "Withdrawal date" : deposit ? "Deposit date" : "Date"} error={errors.occurredOn}>
            <Control type="date" name="occurredOn" value={date} onChange={(e) => setDate(e.target.value)} max="2100-12-31" required />
          </FormField>
          {withdrawal ? (
            <div className="sm:col-span-2">
              <p className="text-muted text-[0.8125rem]">Status</p>
              <input type="hidden" name="status" value={withdrawalStatus} />
              <div className="mt-1.5">
                <Chips label="Status" options={WITHDRAWAL_STATUSES.map((s) => [s, WITHDRAWAL_STATUS_LABELS[s]])} value={withdrawalStatus} onChange={setWithdrawalStatus} />
              </div>
              <p className={errors.status ? "text-error mt-1 text-[0.8125rem]" : "text-faint mt-1 text-[0.75rem]"}>{errors.status ?? "Only completed withdrawals count and can be allocated."}</p>
            </div>
          ) : null}
          {evaluations.length > 0 && isAcquisitionCategory(category) ? (
            <FormField id="entry-evaluation" label="Attempt" hint="Optional: the attempt this cost belongs to" error={errors.evaluationId} className="sm:col-span-2">
              <Select name="evaluationId" defaultValue={entry?.evaluationId ?? ""}>
                <option value="">Not linked</option>
                {evaluations.map((evaluation) => (
                  <option key={evaluation.id} value={evaluation.id}>{evaluation.label}</option>
                ))}
              </Select>
            </FormField>
          ) : null}
        </div>
      )}

      <FormField id="entry-description" label={withdrawal ? "To" : deposit ? "From" : "Description"} hint={withdrawal ? "Optional, e.g. My bank account" : deposit ? "Optional, e.g. My bank account" : "Optional. Defaults to the category"} error={errors.description}>
        {/* A description that is only the category's default is left blank, so a changed category re-defaults it rather than keeping the old name. */}
        <Control name="description" maxLength={120} autoComplete="off" defaultValue={entry && entry.description !== FINANCE_CATEGORY_LABELS[entry.category] ? entry.description : ""} />
      </FormField>
      <FormField id="entry-notes" label="Notes" hint="Optional" error={errors.notes}>
        <TextArea name="notes" maxLength={500} rows={2} defaultValue={entry?.notes ?? ""} />
      </FormField>

      <FormMessage state={state} />

      {counts ? <p className="text-muted border-line border-t pt-4 text-[0.8125rem]" aria-live="polite">{counts}</p> : null}
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <button type="button" onClick={onCancel} className={SECONDARY_BUTTON}>Cancel</button>
        <button type="submit" disabled={pending} className={cn(PRIMARY_BUTTON)}>
          {pending ? "Saving" : entry ? "Save changes" : payout ? "Save payout" : withdrawal ? "Save withdrawal" : deposit ? "Save deposit" : "Save record"}
        </button>
      </div>
    </form>
  );
}
