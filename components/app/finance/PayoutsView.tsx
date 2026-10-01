"use client";

import Link from "next/link";
import { useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";

import { deleteEntryAction } from "@/app/app/finance/actions";
import { cn } from "@/lib/cn";
import { PAYOUT_STATUS_LABELS, type FinanceEntry } from "@/lib/trading/finance";
import { formatFinanceDate } from "@/lib/trading/finance-period";

import { EntryForm, type EntryFormAccount } from "./EntryForm";
import { ConfirmDialog, FinanceDialog, PRIMARY_BUTTON } from "./FinanceDialog";
import { PayoutStatusBadge } from "./FinanceLedger";
import { Badge, Missing } from "./FinanceParts";
import { ICON_BUTTON, useAddExit, useNotice } from "./TransactionsView";
import { money } from "./format";

export type AllocationMark = "allocated" | "unallocated" | "needs-attention" | null;

/**
 * The payout ledger. The same records as Transactions, filtered to payouts, with the
 * facts that matter for them: gross, split, the share received, status, and whether the
 * payout has been allocated yet.
 */
export function PayoutsView({
  account,
  payouts,
  allocation,
  today,
  initialAdd,
  allocationHref,
}: {
  account: EntryFormAccount;
  payouts: readonly FinanceEntry[];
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
        <h2 className="text-text text-[1rem] font-medium">Payouts</h2>
        <div className="flex items-center gap-3">
          {notice}
          <button type="button" className={PRIMARY_BUTTON} onClick={() => setAdding(true)}>
            <Plus className="size-4" strokeWidth={2.5} aria-hidden="true" />
            Add payout
          </button>
        </div>
      </div>

      <div className="bg-surface border-line mt-3 overflow-hidden rounded-2xl border">
        {payouts.length === 0 ? (
          <div className="px-5 py-12 text-center">
            <p className="text-text">No payouts in this period</p>
            <p className="text-muted mt-1 text-[0.8125rem]">When the firm pays you, record it here. A received payout is ready to allocate straight away.</p>
          </div>
        ) : (
          <div className="relative overflow-x-auto">
            <table className="w-full min-w-[52rem] border-separate border-spacing-0 text-[0.875rem]">
              <caption className="sr-only">Payouts for {account.name}</caption>
              <thead>
                <tr className="text-faint text-left text-[0.75rem]">
                  <th scope="col" className="border-line border-b px-5 py-3 font-normal">Date</th>
                  <th scope="col" className="border-line border-b px-3 py-3 font-normal">Description</th>
                  <th scope="col" className="border-line border-b px-3 py-3 text-right font-normal">Gross</th>
                  <th scope="col" className="border-line border-b px-3 py-3 text-right font-normal">Split</th>
                  <th scope="col" className="border-line border-b px-3 py-3 text-right font-normal">Your share</th>
                  <th scope="col" className="border-line border-b px-3 py-3 font-normal">Status</th>
                  <th scope="col" className="border-line border-b px-3 py-3 font-normal">Allocation</th>
                  <th scope="col" className="border-line border-b py-3 pr-4 pl-3 font-normal"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {payouts.map((payout) => {
                  const mark = allocation[payout.id] ?? null;
                  return (
                    <tr key={payout.id} className="hover:bg-surface-raised/50 transition-colors">
                      <td className="border-line text-muted border-b px-5 py-2.5 whitespace-nowrap tabular-nums">{formatFinanceDate(payout.occurredOn, "long")}</td>
                      <td className="border-line border-b px-3 py-2.5">
                        <span className="text-text block max-w-[18rem] truncate">{payout.description}</span>
                        {payout.notes ? <span className="text-faint block max-w-[18rem] truncate text-[0.75rem]">{payout.notes}</span> : null}
                      </td>
                      <td className="border-line text-muted border-b px-3 py-2.5 text-right tabular-nums">{payout.payout?.grossMinor ? money(payout.payout.grossMinor, account.currency) : <Missing reason="Not recorded" />}</td>
                      <td className="border-line text-muted border-b px-3 py-2.5 text-right tabular-nums">{payout.payout?.splitBps ? `${payout.payout.splitBps / 100}%` : <Missing reason="Not recorded" />}</td>
                      <td className={cn("border-line border-b px-3 py-2.5 text-right font-medium tabular-nums", payout.payout?.status === "received" ? "text-text" : "text-faint")}>
                        {money(payout.amountMinor, account.currency)}
                      </td>
                      <td className="border-line border-b px-3 py-2.5"><PayoutStatusBadge entry={payout} /></td>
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
                          <span className="text-faint text-[0.8125rem]">Once received</span>
                        )}
                      </td>
                      <td className="border-line border-b py-1.5 pr-3 pl-3 text-right whitespace-nowrap">
                        <span className="inline-flex">
                          <button type="button" className={ICON_BUTTON} aria-label={`Edit ${payout.description}`} onClick={() => setEditing(payout)}>
                            <Pencil className="size-4" aria-hidden="true" />
                          </button>
                          <button type="button" className={cn(ICON_BUTTON, "hover:text-error")} aria-label={`Delete ${payout.description}`} onClick={() => setDeleting(payout)}>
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

      <FinanceDialog open={adding} onClose={closeAdd} title="Add payout" description={`${account.propFirm ? `${account.propFirm}, ` : ""}${account.name}`}>
        {adding ? (
          <EntryForm account={account} categories={["payout"]} evaluations={[]} initialCategory="payout" today={today} onCancel={closeAdd} onDone={(m) => { setAdding(false); exit.done(); showNotice(m); }} />
        ) : null}
      </FinanceDialog>

      <FinanceDialog open={editing !== null} onClose={() => setEditing(null)} title="Edit payout" description={editing && allocation[editing.id] === "allocated" ? "This payout is allocated. Its amount and status are fixed until the allocation is deleted." : undefined}>
        {editing ? (
          <EntryForm account={account} categories={["payout"]} evaluations={[]} entry={editing} today={today} onCancel={() => setEditing(null)} onDone={(m) => { setEditing(null); showNotice(m); }} />
        ) : null}
      </FinanceDialog>

      {deleting ? (
        <ConfirmDialog
          open
          onClose={() => setDeleting(null)}
          onDone={(m) => { setDeleting(null); showNotice(m); }}
          title="Delete this payout?"
          body={
            <>
              <p><span className="text-text">{deleting.description}</span>, {money(deleting.amountMinor, account.currency)} on {formatFinanceDate(deleting.occurredOn, "long")}, {deleting.payout ? PAYOUT_STATUS_LABELS[deleting.payout.status].toLowerCase() : ""}.</p>
              <p className="mt-2">
                It is removed from Payouts and from the ledger.
                {allocation[deleting.id] === "allocated" || allocation[deleting.id] === "needs-attention" ? " Its allocation is removed with it, so nothing is left pointing at a payout that no longer exists." : ""} This cannot be undone.
              </p>
            </>
          }
          action={deleteEntryAction}
          fields={{ accountId: account.id, entryId: deleting.id, revision: String(deleting.revision) }}
          confirmLabel="Delete payout"
        />
      ) : null}
    </>
  );
}
