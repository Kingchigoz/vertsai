"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Pencil, Plus, Search, Trash2 } from "lucide-react";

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
import { ConfirmDialog, FinanceDialog, PRIMARY_BUTTON, Select } from "./FinanceDialog";
import { AmountText, CategoryMark, PayoutStatusBadge } from "./FinanceLedger";
import { money } from "./format";

const PAGE_SIZE = 12;
const SORTS = {
  newest: "Date (newest)",
  oldest: "Date (oldest)",
  largest: "Amount (largest)",
  smallest: "Amount (smallest)",
} as const;
type Sort = keyof typeof SORTS;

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
 * The account's whole ledger. Filtering, sorting and paging happen here in the browser:
 * one account's records are a few hundred at most, and the server already scoped them.
 */
export function TransactionsView({
  account,
  entries,
  categories,
  evaluations,
  today,
  initialAdd,
  evaluationsHref,
}: {
  account: EntryFormAccount;
  entries: readonly FinanceEntry[];
  categories: readonly FinanceCategory[];
  evaluations: readonly { id: string; label: string }[];
  today: string;
  initialAdd: FinanceCategory | null;
  evaluationsHref: string;
}) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<"" | FinanceCategory>("");
  const [sort, setSort] = useState<Sort>("newest");
  const [page, setPage] = useState(0);
  const [adding, setAdding] = useState<FinanceCategory | null>(initialAdd);
  const [editing, setEditing] = useState<FinanceEntry | null>(null);
  const [deleting, setDeleting] = useState<FinanceEntry | null>(null);
  const [notice, showNotice] = useNotice();
  const exit = useAddExit();

  const present = useMemo(() => [...new Set(entries.map((e) => e.category))], [entries]);
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const rows = entries.filter(
      (e) =>
        (!category || e.category === category) &&
        (!needle || `${e.description} ${e.notes} ${FINANCE_CATEGORY_LABELS[e.category]}`.toLowerCase().includes(needle)),
    );
    const signed = (e: FinanceEntry) => (e.direction === "out" ? -e.amountMinor : e.amountMinor);
    return rows.sort((a, b) => {
      if (sort === "oldest") return a.occurredOn.localeCompare(b.occurredOn) || a.createdAt.localeCompare(b.createdAt);
      if (sort === "largest") return Math.abs(signed(b)) - Math.abs(signed(a));
      if (sort === "smallest") return Math.abs(signed(a)) - Math.abs(signed(b));
      return b.occurredOn.localeCompare(a.occurredOn) || b.createdAt.localeCompare(a.createdAt);
    });
  }, [entries, query, category, sort]);

  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const current = Math.min(page, pages - 1);
  const visible = filtered.slice(current * PAGE_SIZE, current * PAGE_SIZE + PAGE_SIZE);

  const closeAdd = () => {
    setAdding(null);
    exit.cancel();
  };

  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-[12rem] flex-1 basis-[14rem] lg:max-w-[22rem]">
          <Search className="text-faint pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2" aria-hidden="true" />
          <label htmlFor="ledger-search" className="sr-only">Search transactions</label>
          <input
            id="ledger-search"
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(0);
            }}
            placeholder="Search transactions"
            className="bg-surface border-line text-text placeholder:text-faint hover:border-line-strong focus-visible:outline-accent h-10 w-full rounded-xl border pr-3 pl-10 text-[0.875rem] focus-visible:outline-2"
          />
        </div>
        <div className="order-last grid w-full grid-cols-2 gap-3 lg:order-none lg:flex lg:w-auto">
          <label className="sr-only" htmlFor="ledger-category">Category</label>
          <Select id="ledger-category" value={category} onChange={(e) => { setCategory(e.target.value as FinanceCategory | ""); setPage(0); }} className="h-10 text-[0.875rem] lg:w-44">
            <option value="">All categories</option>
            {present.map((value) => <option key={value} value={value}>{FINANCE_CATEGORY_LABELS[value]}</option>)}
          </Select>
          <label className="sr-only" htmlFor="ledger-sort">Sort</label>
          <Select id="ledger-sort" value={sort} onChange={(e) => setSort(e.target.value as Sort)} className="h-10 text-[0.875rem] lg:w-44">
            {(Object.keys(SORTS) as Sort[]).map((key) => <option key={key} value={key}>{SORTS[key]}</option>)}
          </Select>
        </div>
        <div className="ml-auto flex items-center gap-3">
          {notice}
          <button type="button" className={PRIMARY_BUTTON} onClick={() => setAdding(categories[0])}>
            <Plus className="size-4" strokeWidth={2.5} aria-hidden="true" />
            Add transaction
          </button>
        </div>
      </div>

      <div className="bg-surface border-line mt-4 overflow-hidden rounded-2xl border">
        {filtered.length === 0 ? (
          <div className="px-5 py-12 text-center">
            <p className="text-text">{entries.length === 0 ? "No transactions in this period" : "Nothing matches these filters"}</p>
            <p className="text-muted mt-1 text-[0.8125rem]">{entries.length === 0 ? categories.includes("payout")
                ? "Record a cost, a refund or a payout to start this ledger."
                : categories.includes("deposit")
                  ? "Record a deposit, a withdrawal or an expense to start this ledger."
                  : "Record a cost or a refund to start this ledger." : "Clear the search or choose another category."}</p>
          </div>
        ) : (
          <div className="relative overflow-x-auto">
            <table className="w-full min-w-[46rem] border-separate border-spacing-0 text-[0.875rem]">
              <caption className="sr-only">Transactions for {account.name}. {filtered.length} shown.</caption>
              <thead>
                <tr className="text-faint text-left text-[0.75rem]">
                  <th scope="col" className="border-line border-b px-5 py-3 font-normal">Date</th>
                  <th scope="col" className="border-line border-b px-3 py-3 font-normal">Description</th>
                  <th scope="col" className="border-line border-b px-3 py-3 font-normal">Category</th>
                  <th scope="col" className="border-line border-b px-3 py-3 text-right font-normal">Amount</th>
                  <th scope="col" className="border-line border-b py-3 pr-4 pl-3 text-right font-normal"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {visible.map((entry) => {
                  const fee = entry.category === "evaluation";
                  return (
                    <tr key={entry.id} className="hover:bg-surface-raised/50 transition-colors">
                      <td className="border-line text-muted border-b px-5 py-2.5 whitespace-nowrap tabular-nums">{formatFinanceDate(entry.occurredOn, "long")}</td>
                      <td className="border-line border-b px-3 py-2.5">
                        <span className="flex min-w-0 items-center gap-2.5">
                          <CategoryMark category={entry.category} withLabel={false} />
                          <span className="min-w-0">
                            <span className="text-text block max-w-[24rem] truncate">{entry.description}</span>
                            {entry.notes ? <span className="text-faint block max-w-[24rem] truncate text-[0.75rem]">{entry.notes}</span> : null}
                          </span>
                        </span>
                      </td>
                      <td className="border-line border-b px-3 py-2.5">
                        <span className="flex items-center gap-2">
                          <span className="text-muted">{FINANCE_CATEGORY_LABELS[entry.category]}</span>
                          {(entry.payout && entry.payout.status !== "received") || (entry.withdrawal && entry.withdrawal.status !== "completed") ? <PayoutStatusBadge entry={entry} /> : null}
                        </span>
                      </td>
                      <td className="border-line border-b px-3 py-2.5 text-right font-medium whitespace-nowrap"><AmountText entry={entry} currency={account.currency} /></td>
                      <td className="border-line border-b py-1.5 pr-3 pl-3 text-right whitespace-nowrap">
                        {fee ? (
                          <Link href={evaluationsHref} className="text-muted hover:text-text focus-visible:outline-accent rounded px-2 py-2 text-[0.8125rem] focus-visible:outline-2">
                            In Evaluations
                          </Link>
                        ) : (
                          <span className="inline-flex">
                            <button type="button" className={ICON_BUTTON} aria-label={`Edit ${entry.description}`} onClick={() => setEditing(entry)}>
                              <Pencil className="size-4" aria-hidden="true" />
                            </button>
                            <button type="button" className={cn(ICON_BUTTON, "hover:text-error")} aria-label={`Delete ${entry.description}`} onClick={() => setDeleting(entry)}>
                              <Trash2 className="size-4" aria-hidden="true" />
                            </button>
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {filtered.length > PAGE_SIZE ? (
          <nav aria-label="Transaction pages" className="flex items-center justify-between gap-3 px-5 py-3">
            <p className="text-faint text-[0.8125rem]">
              {current * PAGE_SIZE + 1} to {Math.min(filtered.length, (current + 1) * PAGE_SIZE)} of {filtered.length}
            </p>
            <div className="flex gap-1">
              <button type="button" className={ICON_BUTTON} aria-label="Previous page" disabled={current === 0} onClick={() => setPage(current - 1)}>
                <ChevronLeft className="size-4" aria-hidden="true" />
              </button>
              <button type="button" className={ICON_BUTTON} aria-label="Next page" disabled={current >= pages - 1} onClick={() => setPage(current + 1)}>
                <ChevronRight className="size-4" aria-hidden="true" />
              </button>
            </div>
          </nav>
        ) : null}
      </div>

      <FinanceDialog open={adding !== null} onClose={closeAdd} title={adding === "payout" ? "Add payout" : "Add transaction"} description={`${account.name}, in ${account.currency}`}>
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

      <FinanceDialog open={editing !== null} onClose={() => setEditing(null)} title="Edit transaction" description={`${account.name}, in ${account.currency}`}>
        {editing ? (
          <EntryForm
            account={account}
            categories={categories}
            evaluations={evaluations}
            entry={editing}
            today={today}
            onCancel={() => setEditing(null)}
            onDone={(message) => {
              setEditing(null);
              showNotice(message);
            }}
          />
        ) : null}
      </FinanceDialog>

      {deleting ? (
        <ConfirmDialog
          open
          onClose={() => setDeleting(null)}
          onDone={(message) => {
            setDeleting(null);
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
