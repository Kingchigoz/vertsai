"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Plus, Search } from "lucide-react";

import { deleteEntryAction } from "@/app/app/finance/actions";
import { cn } from "@/lib/cn";
import {
  FINANCE_CATEGORY_LABELS,
  PAYOUT_STATUS_LABELS,
  WITHDRAWAL_STATUS_LABELS,
  type FinanceCategory,
  type FinanceEntry,
} from "@/lib/trading/finance";
import { formatFinanceDate } from "@/lib/trading/finance-period";

import { EntryForm, type EntryFormAccount } from "./EntryForm";
import { glass } from "@/components/app/trades/glass";

import { ConfirmDialog, FinanceDialog } from "./FinanceDialog";
import { money, signedMoney } from "./format";


export const ICON_BUTTON =
  "text-muted hover:text-text hover:bg-surface-raised focus-visible:outline-accent inline-flex size-9 items-center justify-center rounded-lg transition-colors duration-150 focus-visible:outline-2";

/**
 * Leaving an Add dialog opened from a link (?add=…).
 *
 * Saving stays here, where the new record is listed, and only drops the one-shot flags.
 * Cancelling returns to where the trader was: this page, or the Overview whose first action
 * opened it (?from=overview). When the previous history entry is provably that Overview,
 * Cancel steps back to it and Forward reopens the dialog, as with any modal route.
 * Otherwise (a tab opened straight onto the dialog, or a browser without the Navigation
 * API) it is replaced by that Overview, so Cancel can never leave Vertsai. Never the
 * illustrated first-run: an account's Overview shows that only to a trader with no record
 * anywhere, and this never chooses which Overview mode to render.
 */
export function useAddExit() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const leaving = useRef(false);
  useEffect(() => {
    leaving.current = false;
  }, [params]);
  const without = useCallback(() => {
    const next = new URLSearchParams(params.toString());
    next.delete("add");
    next.delete("from");
    return next.toString();
  }, [params]);
  const done = useCallback(() => {
    if (!params.has("add") && !params.has("from")) return;
    router.replace(`${pathname}?${without()}`, { scroll: false });
  }, [params, pathname, router, without]);
  const cancel = useCallback(() => {
    if (params.get("from") !== "overview") return done();
    // Escape and the close event can both report one cancel; step back only once.
    if (leaving.current) return;
    leaving.current = true;
    const overview = `/app/finance?${without()}`;
    if (previousEntryIs(overview)) router.back();
    else router.replace(overview);
  }, [done, params, router, without]);
  return { cancel, done };
}

/** Whether the history entry before this one is exactly `path` (same origin only; false when unknown). */
function previousEntryIs(path: string): boolean {
  const navigation = (window as { navigation?: { currentEntry: { index: number } | null; entries: () => { url: string | null }[] } }).navigation;
  const index = navigation?.currentEntry?.index;
  if (!navigation || index === undefined || index < 1) return false;
  const previous = navigation.entries()[index - 1]?.url;
  if (!previous) return false;
  const url = new URL(previous);
  const wanted = new URL(path, window.location.origin);
  return url.origin === wanted.origin && url.pathname === wanted.pathname && url.searchParams.toString() === wanted.searchParams.toString();
}

/** A short-lived confirmation after a save, announced politely. */
export function useNotice() {
  const [notice, setNotice] = useState<string | null>(null);
  const show = useCallback((message: string | null) => {
    setNotice(message);
    if (message) window.setTimeout(() => setNotice((current) => (current === message ? null : current)), 4000);
  }, []);
  const node = (
    <p role="status" aria-live="polite" className={cn("text-small transition-opacity", notice ? "text-(--fin-gain) opacity-100" : "opacity-0")}>
      {notice ?? ""}
    </p>
  );
  return [node, show] as const;
}

/**
 * The account's whole ledger (approved redesign, King 2026-10-14): filter chips, search and Add;
 * records grouped by month, each month with its count and net; the whole row opens the record,
 * to edit or delete it. An evaluation fee is managed with its attempt, so its row opens that
 * attempt in Evaluations. Filtering happens here in the browser: one account's records are a few
 * hundred at most, and the server already scoped them to the period.
 */
type Filter = "all" | "in" | "costs" | "transfers";
const MONTHS_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export function TransactionsView({
  account,
  entries,
  categories,
  evaluations,
  today,
  initialAdd,
  initialEdit = null,
  evaluationsHref,
  kind,
}: {
  account: EntryFormAccount;
  entries: readonly FinanceEntry[];
  categories: readonly FinanceCategory[];
  evaluations: readonly { id: string; label: string }[];
  today: string;
  initialAdd: FinanceCategory | null;
  /** A record opened from elsewhere (Overview), by id. */
  initialEdit?: string | null;
  evaluationsHref: string;
  kind: "funded" | "evaluation" | "cash";
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [adding, setAdding] = useState<FinanceCategory | null>(initialAdd);
  const [editing, setEditing] = useState<FinanceEntry | null>(() => entries.find((e) => e.id === initialEdit) ?? null);
  const [deleting, setDeleting] = useState<FinanceEntry | null>(null);
  const [notice, showNotice] = useNotice();
  const exit = useAddExit();
  const personal = kind === "cash";

  /* Closing a record opened from a link takes "edit" out of the address, so a reload does not reopen it. */
  const closeEdit = () => {
    setEditing(null);
    if (params.has("edit")) {
      const next = new URLSearchParams(params.toString());
      next.delete("edit");
      router.replace(`${pathname}?${next.toString()}`, { scroll: false });
    }
  };

  const filters: [Filter, string][] = personal
    ? [["all", "All"], ["transfers", "Deposits and withdrawals"], ["costs", "Expenses"]]
    : [["all", "All"], ["in", kind === "evaluation" ? "Refunds" : "Payouts and refunds"], ["costs", "Costs"]];
  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return entries
      .filter((e) => {
        if (filter === "costs" && e.direction !== "out") return false;
        if (filter === "in" && e.direction !== "in") return false;
        if (filter === "transfers" && e.direction !== "transfer") return false;
        return !needle || `${e.description} ${e.notes} ${FINANCE_CATEGORY_LABELS[e.category]}`.toLowerCase().includes(needle);
      })
      .sort((a, b) => b.occurredOn.localeCompare(a.occurredOn) || b.createdAt.localeCompare(a.createdAt));
  }, [entries, query, filter]);
  const months = [...new Set(shown.map((e) => e.occurredOn.slice(0, 7)))];

  const closeAdd = () => {
    setAdding(null);
    exit.cancel();
  };

  return (
    <>
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="flex min-w-0 flex-wrap gap-1" role="group" aria-label="Show">
          {filters.map(([k, label]) => (
            <button key={k} type="button" aria-pressed={k === filter} onClick={() => setFilter(k)} className={cn("h-8 rounded-full px-3 text-[0.8125rem] font-medium transition-colors duration-150", k === filter ? "bg-text text-bg" : "text-muted hover:text-text hover:bg-text/[0.06]")}>
              {label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          {notice}
          <label className="border-line-strong focus-within:outline-accent-ink flex h-9 min-w-0 flex-1 items-center gap-2 rounded-full border px-3 focus-within:outline-2 focus-within:outline-offset-2 md:w-64 md:flex-none">
            <Search className="text-faint size-4 shrink-0" aria-hidden="true" />
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search" aria-label="Search transactions" className="text-text placeholder:text-faint min-w-0 flex-1 bg-transparent text-[0.875rem] outline-none" />
          </label>
          <button type="button" onClick={() => setAdding(categories[0])} className="bg-text text-bg inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full pr-4 pl-3 text-[0.875rem] font-semibold">
            <Plus className="size-4" strokeWidth={2.5} aria-hidden="true" />
            Add
          </button>
        </div>
      </div>

      {!shown.length ? (
        <div className={cn(glass.tile, "mt-4 p-6")}>
          <p className="text-faint text-[0.875rem] leading-relaxed">
            {entries.length ? "Nothing matches. Clear the search or choose All." : "Nothing recorded in this period. Choose a longer period above, or add a record."}
          </p>
        </div>
      ) : (
        <div className={cn(glass.tile, "mt-4 overflow-hidden")}>
          {months.map((month) => {
            const rows = shown.filter((e) => e.occurredOn.startsWith(month));
            const net = rows.reduce((total, e) => total + monthSigned(e, personal), 0);
            return (
              <div key={month}>
                {/* Each month heads its rows, with its count and net. */}
                <div className="bg-text/[0.03] border-line flex items-baseline justify-between gap-3 border-b px-5 py-2.5 sm:px-6">
                  <p className="text-text text-[0.875rem] font-semibold">
                    {MONTHS_LONG[Number(month.slice(5)) - 1]} {month.slice(0, 4)}
                  </p>
                  <p className="text-faint text-[0.75rem] tabular-nums">
                    {rows.length} record{rows.length === 1 ? "" : "s"}, net <span className={personal ? "text-text" : net >= 0 ? "text-accent-ink" : "text-error"}>{signedMoney(net, account.currency)}</span>
                  </p>
                </div>
                <ul>
                  {rows.map((entry) => {
                    const fee = entry.category === "evaluation";
                    const status = statusOf(entry);
                    const row = (
                      <>
                        <span className="text-faint text-[0.8125rem] tabular-nums">{dayOf(entry.occurredOn)}</span>
                        <span className="min-w-0">
                          <span className="text-text block truncate text-[0.875rem]" title={entry.description}>
                            {entry.description || FINANCE_CATEGORY_LABELS[entry.category]}
                          </span>
                          <span className="text-faint block text-[0.75rem] sm:hidden">{FINANCE_CATEGORY_LABELS[entry.category]}</span>
                          {status ? <span className={cn("text-[0.6875rem] whitespace-nowrap", status.pending ? "text-caution" : "text-faint")}>{status.text}</span> : null}
                          {fee ? <span className="text-faint block text-[0.6875rem]">Managed in Evaluations</span> : null}
                        </span>
                        <span className="text-muted hidden truncate text-[0.8125rem] sm:block">{FINANCE_CATEGORY_LABELS[entry.category]}</span>
                        <span className={cn("text-right text-[0.875rem] font-medium tabular-nums", amountTone(entry))}>{amountText(entry, account.currency)}</span>
                      </>
                    );
                    const rowClass = "fn-row focus-visible:outline-line-strong grid w-full grid-cols-[2.75rem_minmax(0,1fr)_auto] items-baseline gap-x-4 px-5 py-3 text-left focus-visible:outline-1 focus-visible:-outline-offset-1 sm:grid-cols-[3.5rem_minmax(0,1fr)_10rem_8.5rem] sm:px-6";
                    return (
                      <li key={entry.id} className="border-line border-b last:border-b-0">
                        {fee ? (
                          <Link href={entry.evaluationId ? `${evaluationsHref}&edit=${entry.evaluationId}` : evaluationsHref} className={rowClass} aria-label={`Open the attempt for ${entry.description}`}>
                            {row}
                          </Link>
                        ) : (
                          <button type="button" onClick={() => setEditing(entry)} aria-label={`Open ${entry.description || FINANCE_CATEGORY_LABELS[entry.category]}, ${formatFinanceDate(entry.occurredOn, "long")}`} className={rowClass}>
                            {row}
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </div>
      )}

      <FinanceDialog open={adding !== null} onClose={closeAdd} title={adding === "payout" ? "Add payout" : "Add a record"} description={`${account.name}, in ${account.currency}`}>
        {adding !== null ? (
          <EntryForm
            account={account}
            categories={categories}
            evaluations={evaluations}
            initialCategory={adding}
            today={today}
            onCancel={closeAdd}
            onDone={(message) => {
              setAdding(null);
              exit.done();
              showNotice(message);
            }}
          />
        ) : null}
      </FinanceDialog>

      <FinanceDialog open={editing !== null && deleting === null} onClose={closeEdit} title={editing ? `Edit ${DELETE_NOUN[editing.category] ?? "record"}` : "Edit record"} description={`${account.name}, in ${account.currency}`}>
        {editing ? (
          <>
            <EntryForm
              account={account}
              categories={categories}
              evaluations={evaluations}
              entry={editing}
              today={today}
              onCancel={closeEdit}
              onDone={(message) => {
                closeEdit();
                showNotice(message);
              }}
            />
            <div className="border-line mx-5 mb-5 border-t pt-4 sm:mx-6">
              <button type="button" onClick={() => setDeleting(editing)} className="text-error hover:bg-error/10 h-9 rounded-full px-3 text-[0.8125rem] font-medium transition-colors duration-150">
                Delete this {DELETE_NOUN[editing.category] ?? "record"}
              </button>
            </div>
          </>
        ) : null}
      </FinanceDialog>

      {deleting ? (
        <ConfirmDialog
          open
          onClose={() => setDeleting(null)}
          onDone={(message) => {
            setDeleting(null);
            closeEdit();
            showNotice(message);
          }}
          title={`Delete this ${DELETE_NOUN[deleting.category] ?? "transaction"}?`}
          body={<DeleteBody entry={deleting} currency={account.currency} />}
          action={deleteEntryAction}
          fields={{ accountId: account.id, entryId: deleting.id, revision: String(deleting.revision) }}
          confirmLabel={`Delete ${DELETE_NOUN[deleting.category] ?? "transaction"}`}
        />
      ) : null}
    </>
  );
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dayOf = (on: string) => `${Number(on.slice(8))} ${MONTHS[Number(on.slice(5, 7)) - 1]}`;

/* Pending, rejected and cancelled are shown, struck through, and never counted. */
function statusOf(entry: FinanceEntry): { text: string; pending: boolean } | null {
  if (entry.payout?.status === "pending" || entry.withdrawal?.status === "pending") return { text: "Pending, not counted", pending: true };
  if (entry.payout?.status === "rejected") return { text: "Rejected", pending: false };
  if (entry.withdrawal?.status === "cancelled") return { text: "Cancelled", pending: false };
  return null;
}
const counted = (entry: FinanceEntry) => statusOf(entry) === null;

/* Money to the trader is plus, money from the trader minus; a personal account's own capital is plain. */
function monthSigned(entry: FinanceEntry, personal: boolean): number {
  if (!counted(entry)) return 0;
  if (entry.direction === "out") return -entry.amountMinor;
  if (entry.direction === "in") return entry.amountMinor;
  if (!personal) return 0;
  return entry.category === "withdrawal" ? entry.amountMinor : -entry.amountMinor;
}
function amountTone(entry: FinanceEntry): string {
  if (!counted(entry)) return "text-faint line-through decoration-1";
  if (entry.direction === "transfer") return "text-text";
  return entry.direction === "out" ? "text-error" : "text-accent-ink";
}
function amountText(entry: FinanceEntry, currency: string): string {
  if (entry.direction === "transfer") return money(entry.amountMinor, currency);
  return `${entry.direction === "out" ? "−" : "+"}${money(entry.amountMinor, currency)}`;
}

/** What a delete confirmation calls the record, where "transaction" is too vague. */
const DELETE_NOUN: Partial<Record<FinanceCategory, string>> = { payout: "payout", deposit: "deposit", withdrawal: "withdrawal" };

function DeleteBody({ entry, currency }: { entry: FinanceEntry; currency: string }) {
  return (
    <>
      <p>
        <span className="text-text">{entry.description}</span>, {money(entry.amountMinor, currency)} on {formatFinanceDate(entry.occurredOn, "long")}
        {entry.payout ? `, ${PAYOUT_STATUS_LABELS[entry.payout.status].toLowerCase()}` : ""}
        {entry.withdrawal ? `, ${WITHDRAWAL_STATUS_LABELS[entry.withdrawal.status].toLowerCase()}` : ""}.
      </p>
      <p className="mt-2">
        {entry.category === "payout"
          ? "It is removed from the ledger and from Payouts. If it has been allocated, that allocation is removed with it. This cannot be undone."
          : entry.category === "withdrawal"
          ? "It is removed from the ledger and from Withdrawals. If it has been allocated, that allocation is removed with it. This cannot be undone."
          : "It is removed from the ledger and from every total. This cannot be undone."}
      </p>
    </>
  );
}
