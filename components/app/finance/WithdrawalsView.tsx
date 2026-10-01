"use client";

import Link from "next/link";
import { useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";

import { deleteEntryAction } from "@/app/app/finance/actions";
import { cn } from "@/lib/cn";
import { WITHDRAWAL_STATUS_LABELS, type FinanceEntry } from "@/lib/trading/finance";
import { formatFinanceDate } from "@/lib/trading/finance-period";

import { EntryForm, type EntryFormAccount } from "./EntryForm";
import { ConfirmDialog, FinanceDialog, PRIMARY_BUTTON } from "./FinanceDialog";
import { PayoutStatusBadge } from "./FinanceLedger";
import { Badge } from "./FinanceParts";
import type { AllocationMark } from "./PayoutsView";
import { ICON_BUTTON, useAddExit, useNotice } from "./TransactionsView";
import { money } from "./format";

/**
 * A personal account's withdrawals: the trader's own money taken out of it. The same
 * records as Transactions, filtered to withdrawals, with what matters for them — when, how
 * much, whether it has arrived, and whether it has been allocated yet. No firm, no gross,
 * no split: nobody paid this out but the trader.
 */
export function WithdrawalsView({
  account,
  withdrawals,
  allocation,
  today,
  initialAdd,
  allocationHref,
}: {
  account: EntryFormAccount;
  withdrawals: readonly FinanceEntry[];
  allocation: Record<string, AllocationMark>;
  today: string;
  initialAdd: boolean;
  allocationHref: string;
}) {
  const [adding, setAdding] = useState(initialAdd);
  const [editing, setEditing] = useState<FinanceEntry | null>(null);
  const [deleting, setDeleting] = useState<FinanceEntry | null>(null);
  const [notice, showNotice] = useNotice();
  const exit = useAddExit();
  const closeAdd = () => {
    setAdding(false);
    exit.cancel();
  };

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-text text-[1rem] font-medium">Withdrawal history</h2>
        <div className="flex items-center gap-3">
          {notice}
          <button type="button" className={cn(PRIMARY_BUTTON, "max-sm:h-11")} onClick={() => setAdding(true)}>
            <Plus className="size-4" strokeWidth={2.5} aria-hidden="true" />
            Add withdrawal
          </button>
        </div>
      </div>

      <div className="bg-surface border-line mt-3 overflow-hidden rounded-2xl border">
        {withdrawals.length === 0 ? (
          <div className="px-5 py-12 text-center">
            <p className="text-text">No withdrawals in this period</p>
            <p className="text-muted mx-auto mt-1 max-w-[52ch] text-[0.8125rem]">
              When you take money out of {account.name}, record it here. A completed withdrawal is ready to allocate straight away.
            </p>
          </div>
        ) : (
          <div className="relative overflow-x-auto">
            <table className="w-full min-w-[40rem] border-separate border-spacing-0 text-[0.875rem]">
              <caption className="sr-only">Withdrawals from {account.name}</caption>
              <thead>
                <tr className="text-faint text-left text-[0.75rem]">
                  <th scope="col" className="border-line border-b px-5 py-3 font-normal">Date</th>
                  <th scope="col" className="border-line border-b px-3 py-3 font-normal">Description</th>
                  <th scope="col" className="border-line border-b px-3 py-3 text-right font-normal">Amount</th>
                  <th scope="col" className="border-line border-b px-3 py-3 font-normal">Status</th>
                  <th scope="col" className="border-line border-b px-3 py-3 font-normal">Allocation</th>
                  <th scope="col" className="border-line border-b py-3 pr-4 pl-3 font-normal"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {withdrawals.map((withdrawal) => {
                  const mark = allocation[withdrawal.id] ?? null;
                  const completed = withdrawal.withdrawal?.status === "completed";
                  return (
                    <tr key={withdrawal.id} className="hover:bg-surface-raised/50 transition-colors">
                      <td className="border-line text-muted border-b px-5 py-2.5 whitespace-nowrap tabular-nums">{formatFinanceDate(withdrawal.occurredOn, "long")}</td>
                      <td className="border-line border-b px-3 py-2.5">
                        <span className="text-text block max-w-[22rem] truncate" title={withdrawal.description}>{withdrawal.description}</span>
                        {withdrawal.notes ? <span className="text-faint block max-w-[22rem] truncate text-[0.75rem]" title={withdrawal.notes}>{withdrawal.notes}</span> : null}
                      </td>
                      <td className={cn("border-line border-b px-3 py-2.5 text-right font-medium tabular-nums", completed ? "text-text" : "text-faint")}>
                        {money(withdrawal.amountMinor, account.currency)}
                      </td>
                      <td className="border-line border-b px-3 py-2.5"><PayoutStatusBadge entry={withdrawal} /></td>
                      <td className="border-line border-b px-3 py-2.5">
                        {mark === "allocated" ? (
                          <Badge tone="neutral">Allocated</Badge>
                        ) : mark === "unallocated" ? (
                          <Link href={allocationHref} className="focus-visible:outline-accent rounded focus-visible:outline-2">
                            <Badge tone="caution">Unallocated</Badge>
                          </Link>
                        ) : mark === "needs-attention" ? (
                          <Badge tone="caution">Needs attention</Badge>
                        ) : (
                          <span className="text-faint text-[0.8125rem]">{withdrawal.withdrawal?.status === "cancelled" ? "Not allocated" : "Once completed"}</span>
                        )}
                      </td>
                      <td className="border-line border-b py-1.5 pr-3 pl-3 text-right whitespace-nowrap">
                        <span className="inline-flex">
                          <button type="button" className={ICON_BUTTON} aria-label={`Edit ${withdrawal.description}`} onClick={() => setEditing(withdrawal)}>
                            <Pencil className="size-4" aria-hidden="true" />
                          </button>
                          <button type="button" className={cn(ICON_BUTTON, "hover:text-error")} aria-label={`Delete ${withdrawal.description}`} onClick={() => setDeleting(withdrawal)}>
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

      <FinanceDialog open={adding} onClose={closeAdd} title="Add withdrawal" description={`Money taken out of ${account.name}`}>
        {adding ? (
          <EntryForm account={account} categories={["withdrawal"]} evaluations={[]} initialCategory="withdrawal" today={today} onCancel={closeAdd} onDone={(m) => { setAdding(false); exit.done(); showNotice(m); }} />
        ) : null}
      </FinanceDialog>

      <FinanceDialog
        open={editing !== null}
        onClose={() => setEditing(null)}
        title="Edit withdrawal"
        description={editing && allocation[editing.id] === "allocated" ? "This withdrawal is allocated. Its amount and status are fixed until the allocation is deleted." : undefined}
      >
        {editing ? (
          <EntryForm account={account} categories={["withdrawal"]} evaluations={[]} entry={editing} today={today} onCancel={() => setEditing(null)} onDone={(m) => { setEditing(null); showNotice(m); }} />
        ) : null}
      </FinanceDialog>

      {deleting ? (
        <ConfirmDialog
          open
          onClose={() => setDeleting(null)}
          onDone={(m) => { setDeleting(null); showNotice(m); }}
          title="Delete this withdrawal?"
          body={
            <>
              <p>
                <span className="text-text">{deleting.description}</span>, {money(deleting.amountMinor, account.currency)} on {formatFinanceDate(deleting.occurredOn, "long")}
                {deleting.withdrawal ? `, ${WITHDRAWAL_STATUS_LABELS[deleting.withdrawal.status].toLowerCase()}` : ""}.
              </p>
              <p className="mt-2">
                It is removed from Withdrawals and from the ledger.
                {allocation[deleting.id] === "allocated" || allocation[deleting.id] === "needs-attention" ? " Its allocation is removed with it, so nothing is left pointing at money that is no longer recorded." : ""} This cannot be undone.
              </p>
            </>
          }
          action={deleteEntryAction}
          fields={{ accountId: account.id, entryId: deleting.id, revision: String(deleting.revision) }}
          confirmLabel="Delete withdrawal"
        />
      ) : null}
    </>
  );
}
