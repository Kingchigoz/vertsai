"use client";

/*
 * Payouts (funded) and Withdrawals (personal), in the approved redesign (King, 2026-10-14;
 * preview `app/app/zz-fin-overview`). On the left: what was received or withdrawn in the period,
 * how many, the average, the largest, and what is pending (never counted until it arrives), with
 * Add. On the right: each one as a row; a payout shows its gross against your share as a bar when
 * the firm reported a split. The whole row opens the record; "Allocated" and "To allocate" go to
 * Allocation. Edit and delete use the same forms and rules as before (an allocated one keeps its
 * amount and status fixed until its allocation is deleted).
 */

import Link from "next/link";
import { useState } from "react";
import { Plus } from "lucide-react";

import { deleteEntryAction } from "@/app/app/finance/actions";
import { glass } from "@/components/app/trades/glass";
import { cn } from "@/lib/cn";
import { PAYOUT_STATUS_LABELS, WITHDRAWAL_STATUS_LABELS, type FinanceEntry } from "@/lib/trading/finance";
import { formatFinanceDate } from "@/lib/trading/finance-period";

import { EntryForm, type EntryFormAccount } from "./EntryForm";
import { ConfirmDialog, FinanceDialog } from "./FinanceDialog";
import { useAddExit, useNotice } from "./TransactionsView";
import { money } from "./format";

export type AllocationMark = "allocated" | "unallocated" | "needs-attention" | null;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dateOf = (on: string) => `${Number(on.slice(8))} ${MONTHS[Number(on.slice(5, 7)) - 1]} ${on.slice(0, 4)}`;

export function MoneyFlowView({
  kind,
  account,
  entries,
  allocation,
  today,
  initialAdd,
  allocationHref,
}: {
  kind: "payout" | "withdrawal";
  account: EntryFormAccount;
  entries: readonly FinanceEntry[];
  allocation: Record<string, AllocationMark>;
  today: string;
  initialAdd: boolean;
  /** Allocation, with `payout=<id>` added to open that row there. */
  allocationHref: string;
}) {
  const [adding, setAdding] = useState(initialAdd);
  const [editing, setEditing] = useState<FinanceEntry | null>(null);
  const [deleting, setDeleting] = useState<FinanceEntry | null>(null);
  const [notice, showNotice] = useNotice();
  const exit = useAddExit();
  const payouts = kind === "payout";
  const noun = payouts ? "payout" : "withdrawal";
  const closeAdd = () => {
    setAdding(false);
    exit.cancel();
  };

  const counted = (e: FinanceEntry) => (payouts ? e.payout?.status === "received" : e.withdrawal?.status === "completed");
  const pending = (e: FinanceEntry) => (payouts ? e.payout?.status === "pending" : e.withdrawal?.status === "pending");
  const rows = [...entries].sort((a, b) => b.occurredOn.localeCompare(a.occurredOn) || b.createdAt.localeCompare(a.createdAt));
  const got = rows.filter(counted);
  const gotMinor = got.reduce((a, e) => a + e.amountMinor, 0);
  const waiting = rows.filter(pending);
  const waitingMinor = waiting.reduce((a, e) => a + e.amountMinor, 0);
  const largest = got.reduce<FinanceEntry | null>((a, e) => (!a || e.amountMinor > a.amountMinor ? e : a), null);
  const scale = Math.max(1, ...rows.map((e) => e.payout?.grossMinor ?? e.amountMinor));
  const currency = account.currency;
  const statusText = (e: FinanceEntry) =>
    e.payout && e.payout.status !== "received" ? PAYOUT_STATUS_LABELS[e.payout.status] : e.withdrawal && e.withdrawal.status !== "completed" ? WITHDRAWAL_STATUS_LABELS[e.withdrawal.status] : null;

  return (
    <>
      <div className="grid gap-4 xl:grid-cols-12 xl:gap-5">
        <div className={cn(glass.tile, "p-5 sm:p-6 xl:col-span-4 xl:self-start")}>
          <p className="text-faint text-[0.8125rem]">{payouts ? "Received in this period, your share" : "Withdrawn in this period"}</p>
          <p className={cn("mt-1 truncate text-[2rem] leading-none font-semibold tracking-[-0.03em] tabular-nums", payouts ? "text-accent-ink" : "text-text")}>{money(gotMinor, currency)}</p>
          <dl className="mt-6 grid grid-cols-2 gap-x-6 gap-y-5 tabular-nums">
            <Stat label={payouts ? "Received" : "Completed"} value={String(got.length)} />
            <Stat label="Average" value={got.length ? money(Math.round(gotMinor / got.length), currency) : "None yet"} />
            <Stat label="Largest" value={largest ? money(largest.amountMinor, currency) : "None yet"} note={largest ? dateOf(largest.occurredOn) : undefined} />
            <Stat label="Pending" value={waiting.length ? money(waitingMinor, currency) : "None"} note={waiting.length ? "Not counted until it arrives" : undefined} />
          </dl>
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <button type="button" onClick={() => setAdding(true)} className="bg-text text-bg inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full pr-4 pl-3 text-[0.875rem] font-semibold">
              <Plus className="size-4" strokeWidth={2.5} aria-hidden="true" />
              Add a {noun}
            </button>
            {notice}
          </div>
        </div>

        <div className={cn(glass.tile, "overflow-hidden xl:col-span-8")}>
          {!rows.length ? (
            <div className="p-6">
              <p className="text-faint text-[0.875rem] leading-relaxed">
                No {noun}s in this period. Choose a longer period above, or add one.
              </p>
            </div>
          ) : (
            <ul>
              {rows.map((e) => {
                const mark = allocation[e.id] ?? null;
                const status = statusText(e);
                const gross = e.payout?.grossMinor ?? null;
                const split = e.payout?.splitBps ?? null;
                return (
                  <li key={e.id} className="fn-row border-line grid grid-cols-[minmax(0,1fr)_auto] gap-x-6 gap-y-2 border-b px-5 py-4 last:border-b-0 sm:grid-cols-[6rem_minmax(0,1fr)_auto] sm:px-6">
                    <button type="button" onClick={() => setEditing(e)} className="text-muted hover:text-text text-left text-[0.8125rem] tabular-nums underline-offset-4 hover:underline">
                      {dateOf(e.occurredOn)}
                    </button>
                    <button type="button" onClick={() => setEditing(e)} aria-label={`Open the ${noun} of ${dateOf(e.occurredOn)}`} className="col-span-2 row-start-2 min-w-0 text-left sm:col-span-1 sm:row-start-auto">
                      {/* Gross against your share: the split as a bar, when the firm reported one. */}
                      {gross && split ? (
                        <>
                          <span className="bg-text/[0.07] relative block h-1.5 overflow-hidden rounded-full" style={{ width: `${(gross / scale) * 100}%` }} aria-hidden="true">
                            <span className={cn("absolute inset-y-0 left-0 rounded-full", counted(e) ? "bg-accent" : "bg-text/30")} style={{ width: `${split / 100}%` }} />
                          </span>
                          <span className="text-faint mt-1.5 block truncate text-[0.75rem] tabular-nums">
                            {money(gross, currency)} gross at {split / 100}%{e.description ? `, ${e.description}` : ""}
                          </span>
                        </>
                      ) : (
                        <span className="text-faint block truncate text-[0.75rem]">{e.description || (payouts ? "Payout" : "Withdrawal")}</span>
                      )}
                    </button>
                    <div className="row-start-1 text-right sm:row-start-auto">
                      <p className={cn("text-[0.9375rem] font-semibold tabular-nums", !counted(e) ? "text-faint line-through decoration-1" : payouts ? "text-accent-ink" : "text-text")}>
                        {payouts ? `+${money(e.amountMinor, currency)}` : money(e.amountMinor, currency)}
                      </p>
                      <p className="text-[0.75rem]">
                        {status ? (
                          <span className={pending(e) ? "text-caution" : "text-faint"}>{pending(e) ? "Pending, not counted" : status}</span>
                        ) : mark === "allocated" ? (
                          <Link href={allocationHref} className="text-faint hover:text-text underline-offset-4 hover:underline">
                            Allocated
                          </Link>
                        ) : mark === "needs-attention" ? (
                          <Link href={allocationHref} className="text-caution underline-offset-4 hover:underline">
                            Needs attention
                          </Link>
                        ) : (
                          <Link href={`${allocationHref}&payout=${e.id}`} className="text-caution underline-offset-4 hover:underline">
                            To allocate
                          </Link>
                        )}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>

      <FinanceDialog open={adding} onClose={closeAdd} title={`Add a ${noun}`} description={payouts ? `${account.propFirm ? `${account.propFirm}, ` : ""}${account.name}` : `Money taken out of ${account.name}`}>
        {adding ? (
          <EntryForm account={account} categories={[kind]} evaluations={[]} initialCategory={kind} today={today} onCancel={closeAdd} onDone={(m) => { setAdding(false); exit.done(); showNotice(m); }} />
        ) : null}
      </FinanceDialog>

      <FinanceDialog
        open={editing !== null && deleting === null}
        onClose={() => setEditing(null)}
        title={`Edit ${noun}`}
        description={editing && allocation[editing.id] === "allocated" ? `This ${noun} is allocated. Its amount and status are fixed until the allocation is deleted.` : undefined}
      >
        {editing ? (
          <>
            <EntryForm account={account} categories={[kind]} evaluations={[]} entry={editing} today={today} onCancel={() => setEditing(null)} onDone={(m) => { setEditing(null); showNotice(m); }} />
            <div className="border-line mx-5 mb-5 border-t pt-4 sm:mx-6">
              <button type="button" onClick={() => setDeleting(editing)} className="text-error hover:bg-error/10 h-9 rounded-full px-3 text-[0.8125rem] font-medium transition-colors duration-150">
                Delete this {noun}
              </button>
            </div>
          </>
        ) : null}
      </FinanceDialog>

      {deleting ? (
        <ConfirmDialog
          open
          onClose={() => setDeleting(null)}
          onDone={(m) => {
            setDeleting(null);
            setEditing(null);
            showNotice(m);
          }}
          title={`Delete this ${noun}?`}
          body={
            <>
              <p>
                <span className="text-text">{deleting.description || (payouts ? "Payout" : "Withdrawal")}</span>, {money(deleting.amountMinor, currency)} on {formatFinanceDate(deleting.occurredOn, "long")}
                {statusText(deleting) ? `, ${statusText(deleting)!.toLowerCase()}` : ""}.
              </p>
              <p className="mt-2">
                It is removed from {payouts ? "Payouts" : "Withdrawals"} and from the ledger.
                {allocation[deleting.id] === "allocated" || allocation[deleting.id] === "needs-attention" ? " Its allocation is removed with it, so nothing is left pointing at a record that no longer exists." : ""} This cannot be undone.
              </p>
            </>
          }
          action={deleteEntryAction}
          fields={{ accountId: account.id, entryId: deleting.id, revision: String(deleting.revision) }}
          confirmLabel={`Delete ${noun}`}
        />
      ) : null}
    </>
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
