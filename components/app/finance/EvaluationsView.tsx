"use client";

import { useActionState, useState } from "react";
import { Plus } from "lucide-react";

import { deleteEvaluationAction, saveEvaluationAction } from "@/app/app/finance/actions";
import { INITIAL_ACTION_STATE } from "@/app/app/finance/finance-action-state";
import { cn } from "@/lib/cn";
import { EVALUATION_STATUSES, EVALUATION_STATUS_LABELS, type Evaluation } from "@/lib/trading/finance";
import { formatFinanceDate } from "@/lib/trading/finance-period";
import { minorToString } from "@/lib/trading/money";

import { useFormSubmit, type EntryFormAccount } from "./EntryForm";
import { ConfirmDialog, Control, FinanceDialog, FormField, FormMessage, PRIMARY_BUTTON, SECONDARY_BUTTON, Select, TextArea, newRequestId, useCloseOnSuccess } from "./FinanceDialog";
import { glass } from "@/components/app/trades/glass";

import { useAddExit, useNotice } from "./TransactionsView";
import { money } from "./format";

export interface EvaluationRow {
  evaluation: Evaluation;
  feeMinor: number;
  /** Fee plus every reset and activation linked to it. */
  totalCostMinor: number;
  linkedCount: number;
  /** Days with at least one trade inside the evaluation's dates. Null when it cannot be known. */
  daysTraded: number | null;
}


export function EvaluationsView({
  account,
  rows,
  summary,
  became,
  today,
  initialAdd,
  initialEdit = null,
}: {
  account: EntryFormAccount;
  rows: readonly EvaluationRow[];
  /** The period's figures, from evaluationSummary. */
  summary: { attempts: number; passed: number; failed: number; passRate: number | null; costMinor: number };
  /** The funded account this evaluation became, if any. */
  became: string | null;
  today: string;
  initialAdd: boolean;
  /** An attempt opened from elsewhere (Overview, Transactions), by id. */
  initialEdit?: string | null;
}) {
  const [adding, setAdding] = useState(initialAdd);
  const [editing, setEditing] = useState<EvaluationRow | null>(() => rows.find((r) => r.evaluation.id === initialEdit) ?? null);
  const [deleting, setDeleting] = useState<EvaluationRow | null>(null);
  const [notice, showNotice] = useNotice();
  const exit = useAddExit();
  const closeAdd = () => {
    setAdding(false);
    exit.cancel();
  };
  const currency = account.currency;
  const ordered = [...rows].sort((a, b) => a.evaluation.startedOn.localeCompare(b.evaluation.startedOn) || a.evaluation.createdAt.localeCompare(b.evaluation.createdAt));
  const tone = (status: Evaluation["status"]) => (status === "passed" ? "text-accent-ink" : status === "failed" ? "text-error" : "text-caution");
  const word = (status: Evaluation["status"]) => (status === "passed" ? "passed" : status === "failed" ? "failed" : "in progress");

  return (
    <>
      <div className="grid gap-4 xl:grid-cols-12 xl:gap-5">
        <div className={cn(glass.tile, "p-5 sm:p-6 xl:col-span-4 xl:self-start")}>
          <dl className="grid grid-cols-2 gap-x-6 gap-y-5 tabular-nums">
            <Stat label="Attempts" value={String(summary.attempts)} />
            <Stat label="Pass rate" value={summary.passRate === null ? "Not decided yet" : `${Math.round(summary.passRate * 100)}%`} note={`${summary.passed} passed, ${summary.failed} failed`} />
            <Stat label="Spent" value={money(summary.costMinor, currency)} />
            <Stat label="Cost per pass" value={summary.passed ? money(Math.round(summary.costMinor / summary.passed), currency) : "No pass yet"} />
          </dl>
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <button type="button" onClick={() => setAdding(true)} className="bg-text text-bg inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full pr-4 pl-3 text-[0.875rem] font-semibold">
              <Plus className="size-4" strokeWidth={2.5} aria-hidden="true" />
              Add an attempt
            </button>
            {notice}
          </div>
        </div>
        <div className={cn(glass.tile, "p-3 sm:p-4 xl:col-span-8")}>
          {!ordered.length ? (
            <p className="text-faint p-3 text-[0.875rem] leading-relaxed">No attempts in this period. Add the first one with its fee.</p>
          ) : (
            /* Each attempt on one line through time, the costs it carried beside it. Each opens to edit. */
            <ol className="relative">
              {ordered.map((row, i) => {
                const e = row.evaluation;
                const end = e.endedOn ?? today;
                const days = Math.max(0, Math.round((Date.parse(end) - Date.parse(e.startedOn)) / 86_400_000));
                return (
                  <li key={e.id} className="relative">
                    {i < ordered.length - 1 || became ? <span className="bg-line-strong absolute top-7 bottom-0 left-[17px] w-0.5" aria-hidden="true" /> : null}
                    <button type="button" onClick={() => setEditing(row)} className="fn-row focus-visible:outline-line-strong grid w-full grid-cols-[1.5rem_minmax(0,1fr)] gap-x-4 rounded-xl px-3 py-3 text-left focus-visible:outline-1">
                      <span className={cn("relative z-10 mt-1 size-3 rounded-full ring-4 ring-[var(--color-surface)]", e.status === "passed" ? "bg-accent" : e.status === "failed" ? "bg-error" : "bg-caution")} />
                      <span className="min-w-0">
                        <span className="flex flex-wrap items-baseline justify-between gap-x-4">
                          <span className="text-text text-[0.9375rem] font-semibold">
                            Attempt {i + 1}, <span className={tone(e.status)}>{word(e.status)}</span>
                          </span>
                          <span className="text-text text-[0.9375rem] font-semibold tabular-nums">{money(row.totalCostMinor, currency)}</span>
                        </span>
                        <span className="text-faint block text-[0.8125rem] tabular-nums">
                          {formatFinanceDate(e.startedOn, "long")} to {e.endedOn ? formatFinanceDate(e.endedOn, "long") : "now"}, {days} day{days === 1 ? "" : "s"}
                          {row.daysTraded !== null ? `, ${row.daysTraded} traded` : ""}
                        </span>
                        <span className="text-muted mt-1 block text-[0.8125rem] [overflow-wrap:anywhere]">
                          {row.feeMinor > 0 ? `Fee ${money(row.feeMinor, currency)}` : "Free"}
                          {row.linkedCount > 0 ? `, and ${row.linkedCount} more charge${row.linkedCount === 1 ? "" : "s"}` : ""}
                          {e.result ? `. ${e.result}` : ""}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
              {became ? (
                <li className="grid grid-cols-[1.5rem_minmax(0,1fr)] gap-x-4 px-3 py-3">
                  <span className="border-accent bg-bg relative z-10 mt-1 size-3 rounded-full border-2" />
                  <p className="text-text text-[0.9375rem] [overflow-wrap:anywhere]">
                    Became <span className="font-semibold">{became}</span>. These costs count toward its break-even.
                  </p>
                </li>
              ) : null}
            </ol>
          )}
        </div>
      </div>

      <FinanceDialog open={adding} onClose={closeAdd} title="Add an attempt" description={`${account.propFirm ? `${account.propFirm}, ` : ""}${account.name}`}>
        {adding ? <EvaluationForm account={account} today={today} onCancel={closeAdd} onDone={(m) => { setAdding(false); exit.done(); showNotice(m); }} /> : null}
      </FinanceDialog>

      <FinanceDialog open={editing !== null && deleting === null} onClose={() => setEditing(null)} title="Edit attempt">
        {editing ? (
          <>
            <EvaluationForm account={account} today={today} row={editing} onCancel={() => setEditing(null)} onDone={(m) => { setEditing(null); showNotice(m); }} />
            <div className="border-line mx-5 mb-5 border-t pt-4 sm:mx-6">
              <button type="button" onClick={() => setDeleting(editing)} className="text-error hover:bg-error/10 h-9 rounded-full px-3 text-[0.8125rem] font-medium transition-colors duration-150">
                Delete this attempt
              </button>
            </div>
          </>
        ) : null}
      </FinanceDialog>

      {deleting ? (
        <ConfirmDialog
          open
          onClose={() => setDeleting(null)}
          onDone={(m) => { setDeleting(null); setEditing(null); showNotice(m); }}
          title="Delete this attempt?"
          body={
            <>
              <p>The evaluation started {formatFinanceDate(deleting.evaluation.startedOn, "long")}{deleting.feeMinor > 0 ? `, and its ${money(deleting.feeMinor, account.currency)} fee in the ledger` : ""}.</p>
              <p className="mt-2">
                {deleting.linkedCount > 0
                  ? `${deleting.linkedCount} other charge${deleting.linkedCount === 1 ? " is" : "s are"} linked to it and must be removed or re-linked first, so this will be refused until then.`
                  : "Both are removed from every total. This cannot be undone."}
              </p>
            </>
          }
          action={deleteEvaluationAction}
          fields={{ accountId: account.id, evaluationId: deleting.evaluation.id, revision: String(deleting.evaluation.revision) }}
          confirmLabel="Delete attempt"
        />
      ) : null}
    </>
  );
}

function EvaluationForm({
  account,
  row,
  today,
  onCancel,
  onDone,
}: {
  account: EntryFormAccount;
  row?: EvaluationRow;
  today: string;
  onCancel: () => void;
  onDone: (message: string | null) => void;
}) {
  const [state, formAction, pending] = useActionState(saveEvaluationAction, INITIAL_ACTION_STATE);
  const [requestId] = useState(newRequestId);
  const [status, setStatus] = useState(row?.evaluation.status ?? "active");
  useCloseOnSuccess(state, onDone);
  const submit = useFormSubmit(formAction);
  const errors = state.errors;
  const e = row?.evaluation;

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4 px-5 py-5 sm:px-6">
      <input type="hidden" name="accountId" value={account.id} />
      {e ? (
        <>
          <input type="hidden" name="evaluationId" value={e.id} />
          <input type="hidden" name="revision" value={e.revision} />
        </>
      ) : (
        <input type="hidden" name="requestId" value={requestId} />
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id="evaluation-start" label="Start date" error={errors.startedOn}>
          <Control type="date" name="startedOn" defaultValue={e?.startedOn ?? today} />
        </FormField>
        <FormField id="evaluation-fee" label={`Fee (${account.currency})`} hint="Recorded once, in the ledger, as this evaluation's fee" error={errors.fee}>
          <Control name="fee" inputMode="decimal" autoComplete="off" defaultValue={row ? minorToString(row.feeMinor, account.currency) : ""} placeholder="0.00" />
        </FormField>
        <FormField id="evaluation-status" label="Status" hint="Active: still trading. Passed: target met. Failed: ended without passing." error={errors.status}>
          <Select name="status" value={status} onChange={(event) => setStatus(event.target.value as typeof status)}>
            {EVALUATION_STATUSES.map((value) => <option key={value} value={value}>{EVALUATION_STATUS_LABELS[value]}</option>)}
          </Select>
        </FormField>
        <FormField id="evaluation-end" label="End date" hint={status === "active" ? "Set once it has ended" : "Optional"} error={errors.endedOn}>
          <Control type="date" name="endedOn" defaultValue={e?.endedOn ?? ""} disabled={status === "active"} />
        </FormField>
      </div>
      <FormField id="evaluation-result" label="Result" hint="Optional, e.g. Hit profit target, Max loss, Rule violation" error={errors.result}>
        <Control name="result" maxLength={80} autoComplete="off" defaultValue={e?.result ?? ""} />
      </FormField>
      <FormField id="evaluation-notes" label="Notes" hint="Optional" error={errors.notes}>
        <TextArea name="notes" maxLength={500} rows={2} defaultValue={e?.notes ?? ""} />
      </FormField>
      <FormMessage state={state} />
      <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
        <button type="button" onClick={onCancel} className={SECONDARY_BUTTON}>Cancel</button>
        <button type="submit" disabled={pending} className={PRIMARY_BUTTON}>{pending ? "Saving…" : e ? "Save changes" : "Save evaluation"}</button>
      </div>
    </form>
  );
}

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-faint text-[0.75rem]">{label}</dt>
      <dd className="text-text mt-1 truncate text-[1.25rem] leading-tight font-semibold tracking-[-0.02em]">{value}</dd>
      {note ? <dd className="text-faint text-[0.75rem]">{note}</dd> : null}
    </div>
  );
}
