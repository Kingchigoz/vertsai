"use client";

import { useActionState, useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";

import { deleteEvaluationAction, saveEvaluationAction } from "@/app/app/finance/actions";
import { INITIAL_ACTION_STATE } from "@/app/app/finance/finance-action-state";
import { cn } from "@/lib/cn";
import { EVALUATION_STATUSES, EVALUATION_STATUS_LABELS, type Evaluation } from "@/lib/trading/finance";
import { formatFinanceDate } from "@/lib/trading/finance-period";
import { minorToString } from "@/lib/trading/money";

import { useFormSubmit, type EntryFormAccount } from "./EntryForm";
import { ConfirmDialog, Control, FinanceDialog, FormField, FormMessage, PRIMARY_BUTTON, SECONDARY_BUTTON, Select, TextArea, newRequestId, useCloseOnSuccess } from "./FinanceDialog";
import { Badge, Missing } from "./FinanceParts";
import { ICON_BUTTON, useAddExit, useNotice } from "./TransactionsView";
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

const STATUS_TONE = { active: "neutral", passed: "neutral", failed: "muted" } as const;

export function EvaluationsView({
  account,
  rows,
  accountSize,
  today,
  initialAdd,
}: {
  account: EntryFormAccount;
  rows: readonly EvaluationRow[];
  accountSize: string | null;
  today: string;
  initialAdd: boolean;
}) {
  const [adding, setAdding] = useState(initialAdd);
  const [editing, setEditing] = useState<EvaluationRow | null>(null);
  const [deleting, setDeleting] = useState<EvaluationRow | null>(null);
  const [notice, showNotice] = useNotice();
  const exit = useAddExit();
  const closeAdd = () => {
    setAdding(false);
    exit.cancel();
  };

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-text text-[1rem] font-medium">Evaluations</h2>
        <div className="flex items-center gap-3">
          {notice}
          <button type="button" className={PRIMARY_BUTTON} onClick={() => setAdding(true)}>
            <Plus className="size-4" strokeWidth={2.5} aria-hidden="true" />
            Add evaluation
          </button>
        </div>
      </div>

      <div className="bg-surface border-line mt-3 overflow-hidden rounded-2xl border">
        {rows.length === 0 ? (
          <div className="px-5 py-12 text-center">
            <p className="text-text">No evaluations in this period</p>
            <p className="text-muted mt-1 text-[0.8125rem]">Record the evaluation you bought: when it started, what it cost, and how it ended.</p>
          </div>
        ) : (
          <div className="relative overflow-x-auto">
            <table className="w-full min-w-[56rem] border-separate border-spacing-0 text-[0.875rem]">
              <caption className="sr-only">Evaluations on {account.name}</caption>
              <thead>
                <tr className="text-faint text-left text-[0.75rem]">
                  <th scope="col" className="border-line border-b px-5 py-3 font-normal">Start date</th>
                  <th scope="col" className="border-line border-b px-3 py-3 font-normal">Firm and size</th>
                  <th scope="col" className="border-line border-b px-3 py-3 text-right font-normal">Fee</th>
                  <th scope="col" className="border-line border-b px-3 py-3 text-right font-normal">Total cost</th>
                  <th scope="col" className="border-line border-b px-3 py-3 font-normal">Status</th>
                  <th scope="col" className="border-line border-b px-3 py-3 text-right font-normal">Days traded</th>
                  <th scope="col" className="border-line border-b px-3 py-3 font-normal">Result</th>
                  <th scope="col" className="border-line border-b py-3 pr-4 pl-3 font-normal"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const e = row.evaluation;
                  return (
                    <tr key={e.id} className="hover:bg-surface-raised/50 transition-colors">
                      <td className="border-line text-muted border-b px-5 py-2.5 whitespace-nowrap tabular-nums">
                        {formatFinanceDate(e.startedOn, "long")}
                        {e.endedOn ? <span className="text-faint block text-[0.75rem]">Ended {formatFinanceDate(e.endedOn, "long")}</span> : null}
                      </td>
                      <td className="border-line border-b px-3 py-2.5">
                        <span className="text-text block">{account.propFirm ?? account.name}</span>
                        {accountSize ? <span className="text-faint block text-[0.75rem]">{accountSize} account</span> : null}
                      </td>
                      <td className="border-line text-text border-b px-3 py-2.5 text-right tabular-nums">{row.feeMinor > 0 ? money(row.feeMinor, account.currency) : "Free"}</td>
                      <td className="border-line text-text border-b px-3 py-2.5 text-right tabular-nums">
                        {money(row.totalCostMinor, account.currency)}
                        {row.linkedCount > 0 ? <span className="text-faint block text-[0.75rem]">incl. {row.linkedCount} linked charge{row.linkedCount === 1 ? "" : "s"}</span> : null}
                      </td>
                      <td className="border-line border-b px-3 py-2.5"><Badge tone={STATUS_TONE[e.status]}>{EVALUATION_STATUS_LABELS[e.status]}</Badge></td>
                      <td className="border-line text-muted border-b px-3 py-2.5 text-right tabular-nums">{row.daysTraded === null ? <Missing reason="Not available" /> : row.daysTraded}</td>
                      <td className="border-line border-b px-3 py-2.5">
                        <span className="text-text block max-w-[14rem] truncate">{e.result || <Missing reason="No result recorded" />}</span>
                        {e.notes ? <span className="text-faint block max-w-[14rem] truncate text-[0.75rem]">{e.notes}</span> : null}
                      </td>
                      <td className="border-line border-b py-1.5 pr-3 pl-3 text-right whitespace-nowrap">
                        <span className="inline-flex">
                          <button type="button" className={ICON_BUTTON} aria-label={`Edit evaluation started ${formatFinanceDate(e.startedOn, "long")}`} onClick={() => setEditing(row)}>
                            <Pencil className="size-4" aria-hidden="true" />
                          </button>
                          <button type="button" className={cn(ICON_BUTTON, "hover:text-error")} aria-label={`Delete evaluation started ${formatFinanceDate(e.startedOn, "long")}`} onClick={() => setDeleting(row)}>
                            <Trash2 className="size-4" aria-hidden="true" />
                          </button>
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <FinanceDialog open={adding} onClose={closeAdd} title="Add evaluation" description={`${account.propFirm ? `${account.propFirm}, ` : ""}${account.name}`}>
        {adding ? <EvaluationForm account={account} today={today} onCancel={closeAdd} onDone={(m) => { setAdding(false); exit.done(); showNotice(m); }} /> : null}
      </FinanceDialog>

      <FinanceDialog open={editing !== null} onClose={() => setEditing(null)} title="Edit evaluation">
        {editing ? <EvaluationForm account={account} today={today} row={editing} onCancel={() => setEditing(null)} onDone={(m) => { setEditing(null); showNotice(m); }} /> : null}
      </FinanceDialog>

      {deleting ? (
        <ConfirmDialog
          open
          onClose={() => setDeleting(null)}
          onDone={(m) => { setDeleting(null); showNotice(m); }}
          title="Delete this evaluation?"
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
          confirmLabel="Delete evaluation"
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
