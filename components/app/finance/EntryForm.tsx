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
const PERSONAL_GROUPS: { label: string; categories: readonly FinanceCategory[] }[] = [
  { label: "Your capital", categories: ["deposit", "withdrawal"] },
  { label: "Expenses", categories: ["platform_data", "software_tools", "other_cost"] },
  { label: "Credits", categories: ["refund", "other_income"] },
];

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
  useCloseOnSuccess(state, onDone);
  const submit = useFormSubmit(formAction);
  const errors = state.errors;
  const payout = category === "payout";
  const withdrawal = category === "withdrawal";
  const deposit = category === "deposit";
  const personal = categories.includes("deposit");
  /* Opened from Withdrawals: the category is already decided, so it is not offered as a choice. */
  const onlyWithdrawal = withdrawal && categories.length === 1;
  const decimals = currencyExponent(account.currency);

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

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4 px-5 py-5 sm:px-6">
      <input type="hidden" name="accountId" value={account.id} />
      {entry ? (
        <>
          <input type="hidden" name="entryId" value={entry.id} />
          <input type="hidden" name="revision" value={entry.revision} />
        </>
      ) : (
        <input type="hidden" name="requestId" value={requestId} />
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        {onlyWithdrawal ? (
          <>
            <input type="hidden" name="category" value={category} />
            <FormField id="entry-amount" label={`Amount (${account.currency})`} error={errors.amount}>
              <Control name="amount" inputMode="decimal" autoComplete="off" value={share} onChange={(e) => setShare(e.target.value)} placeholder={decimals ? "0.00" : "0"} />
            </FormField>
          </>
        ) : (
          <FormField id="entry-category" label="Category" hint={personal ? PERSONAL_HINTS[category] : undefined} error={errors.category}>
            <Select name="category" value={category} onChange={(event) => setCategory(event.target.value as FinanceCategory)}>
              {personal
                ? PERSONAL_GROUPS.map((group) => (
                    <optgroup key={group.label} label={group.label}>
                      {group.categories.filter((value) => categories.includes(value)).map((value) => (
                        <option key={value} value={value}>{FINANCE_CATEGORY_LABELS[value]}</option>
                      ))}
                    </optgroup>
                  ))
                : categories.map((value) => (
                    <option key={value} value={value}>{FINANCE_CATEGORY_LABELS[value]}</option>
                  ))}
            </Select>
          </FormField>
        )}
        <FormField id="entry-date" label={payout ? "Payout date" : withdrawal ? "Withdrawal date" : deposit ? "Deposit date" : "Date"} error={errors.occurredOn}>
          <Control type="date" name="occurredOn" defaultValue={entry?.occurredOn ?? today} max="2100-12-31" required />
        </FormField>
      </div>

      {payout ? (
        <div className="bg-surface-raised/60 border-line grid gap-4 rounded-xl border p-4 sm:grid-cols-2">
          <p className="text-muted text-[0.8125rem] sm:col-span-2">
            {account.propFirm ? `${account.propFirm}, ${account.name}` : account.name}. Amounts in {account.currency}.
          </p>
          <FormField id="entry-gross" label="Gross payout" hint="What the firm paid out, before the split" error={errors.gross}>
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
          <FormField id="entry-status" label="Status" hint="Only received payouts count and can be allocated" error={errors.status}>
            <Select name="status" defaultValue={entry?.payout?.status ?? "received"}>
              {PAYOUT_STATUSES.map((status) => (
                <option key={status} value={status}>{PAYOUT_STATUS_LABELS[status]}</option>
              ))}
            </Select>
          </FormField>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {onlyWithdrawal ? null : (
            <FormField id="entry-amount" label={`Amount (${account.currency})`} error={errors.amount}>
              <Control name="amount" inputMode="decimal" autoComplete="off" value={share} onChange={(e) => setShare(e.target.value)} placeholder={decimals ? "0.00" : "0"} />
            </FormField>
          )}
          {withdrawal ? (
            <FormField id="entry-status" label="Status" hint="Only completed withdrawals count and can be allocated" error={errors.status}>
              <Select name="status" defaultValue={entry?.withdrawal?.status ?? "completed"}>
                {WITHDRAWAL_STATUSES.map((status) => (
                  <option key={status} value={status}>{WITHDRAWAL_STATUS_LABELS[status]}</option>
                ))}
              </Select>
            </FormField>
          ) : null}
          {evaluations.length > 0 && isAcquisitionCategory(category) ? (
            <FormField id="entry-evaluation" label="Evaluation" hint="Optional" error={errors.evaluationId}>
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

      <FormField id="entry-description" label="Description" hint={onlyWithdrawal ? "Optional, e.g. To my bank account" : "Optional. Defaults to the category"} error={errors.description}>
        {/* A description that is only the category's default is left blank, so a changed category re-defaults it rather than keeping the old name. */}
        <Control name="description" maxLength={120} autoComplete="off" defaultValue={entry && entry.description !== FINANCE_CATEGORY_LABELS[entry.category] ? entry.description : ""} />
      </FormField>
      <FormField id="entry-notes" label="Notes" hint="Optional" error={errors.notes}>
        <TextArea name="notes" maxLength={500} rows={2} defaultValue={entry?.notes ?? ""} />
      </FormField>

      <FormMessage state={state} />

      <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
        <button type="button" onClick={onCancel} className={SECONDARY_BUTTON}>Cancel</button>
        <button type="submit" disabled={pending} className={cn(PRIMARY_BUTTON)}>
          {pending ? "Saving…" : entry ? "Save changes" : payout ? "Save payout" : withdrawal ? "Save withdrawal" : deposit ? "Save deposit" : "Save transaction"}
        </button>
      </div>
    </form>
  );
}
