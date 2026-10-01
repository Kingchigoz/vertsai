"use client";

import { useActionState, useEffect, useMemo, useRef, useState } from "react";
import { ArrowDownToLine, CircleCheck, Pencil, Plus, Trash2, Wallet, X } from "lucide-react";

import { deleteAllocationAction, saveAllocationAction, savePlanAction } from "@/app/app/finance/actions";
import { INITIAL_ACTION_STATE } from "@/app/app/finance/finance-action-state";
import { cn } from "@/lib/cn";
import { sourceNoun, type FinanceEntry } from "@/lib/trading/finance";
import { formatFinanceDate } from "@/lib/trading/finance-period";
import { minorToString, parseAmountToMinor } from "@/lib/trading/money";
import {
  FULL_BPS,
  MAX_ALLOCATION_LINES,
  PRESET_CATEGORIES,
  customKey,
  formatBps,
  largestRemainder,
  parsePercentBps,
  type AllocationMode,
  type AllocationPlan,
  type PayoutAllocation,
} from "@/lib/trading/payout-allocation";

import { useFormSubmit } from "./EntryForm";
import { ConfirmDialog, FinanceDialog, FormMessage, PRIMARY_BUTTON, SECONDARY_BUTTON, TextArea, useCloseOnSuccess } from "./FinanceDialog";
import { Badge, Donut } from "./FinanceParts";
import { ICON_BUTTON, useNotice } from "./TransactionsView";
import { categoryColour, money } from "./format";
import { PAYOUT_TRIGGER, returnFocusToPayout } from "./focus-return";

/**
 * One Allocation product, in the words of the money it splits: a funded account allocates
 * received payouts, a personal account allocates completed withdrawals.
 */
const TERMS = {
  payout: { one: "payout", One: "Payout", ready: "received", pendingJoins: "once received", home: "Payouts" },
  withdrawal: { one: "withdrawal", One: "Withdrawal", ready: "completed", pendingJoins: "once completed", home: "Withdrawals" },
} as const;
export type AllocationSource = keyof typeof TERMS;

/* ──────────────────────────────────────────────────────────── editor state ───── */

interface DraftLine {
  id: string;
  key: string;
  label: string;
  custom: boolean;
  percent: string;
  amount: string;
}

let lineSeq = 0;
const nextLineId = () => `line-${++lineSeq}`;

/*
 * The preset categories offered as suggestions. A personal account's withdrawals are not
 * spent on prop-firm evaluations by default, so that preset is not suggested there; a
 * trader who wants it can still name it as a custom category.
 */
function presetsFor(noun: AllocationSource) {
  return noun === "withdrawal" ? PRESET_CATEGORIES.filter((c) => c.key !== "new_evaluations") : PRESET_CATEGORIES;
}

function linesFromPlan(plan: AllocationPlan | null, noun: AllocationSource): DraftLine[] {
  if (plan && plan.lines.length > 0) {
    return plan.lines.map((l) => ({ id: nextLineId(), key: l.key, label: l.label, custom: l.custom, percent: String(l.bps / 100), amount: "" }));
  }
  return presetsFor(noun).map((c) => ({ id: nextLineId(), key: c.key, label: c.label, custom: false, percent: "", amount: "" }));
}

function linesFromAllocation(allocation: PayoutAllocation, currency: string): DraftLine[] {
  return allocation.lines.map((l) => ({
    id: nextLineId(),
    key: l.key,
    label: l.label,
    custom: l.custom,
    percent: String(l.bps / 100),
    amount: minorToString(l.amountMinor, currency),
  }));
}

/**
 * What the editor shows while the trader types: the amount each percentage becomes (or the
 * share each amount is), the running total, and whether it reconciles. The server repeats
 * every check; this is only so nothing is a surprise when Save is pressed.
 */
function preview(lines: readonly DraftLine[], mode: AllocationMode, payoutMinor: number, currency: string) {
  if (mode === "percent") {
    const bps = lines.map((l) => (l.percent.trim() === "" ? 0 : parsePercentBps(l.percent)));
    const invalid = bps.some((b) => b === null);
    const total = bps.reduce<number>((sum, b) => sum + (b ?? 0), 0);
    const amounts = !invalid && total === FULL_BPS ? largestRemainder(payoutMinor, bps as number[]) : bps.map((b) => (b === null ? 0 : Math.floor((payoutMinor * b) / FULL_BPS)));
    return { bps: bps.map((b) => b ?? 0), amounts, invalid, totalBps: total, totalMinor: amounts.reduce((a, b) => a + b, 0), balanced: !invalid && total === FULL_BPS };
  }
  const amounts = lines.map((l) => {
    if (l.amount.trim() === "") return 0;
    try {
      return parseAmountToMinor(l.amount, currency);
    } catch {
      return null;
    }
  });
  const invalid = amounts.some((a) => a === null || a < 0);
  const clean = amounts.map((a) => (a === null || a < 0 ? 0 : a));
  const total = clean.reduce((a, b) => a + b, 0);
  const bps = total > 0 ? largestRemainder(FULL_BPS, clean) : clean.map(() => 0);
  return { bps, amounts: clean, invalid, totalBps: total === payoutMinor ? FULL_BPS : Math.round((total / payoutMinor) * FULL_BPS), totalMinor: total, balanced: !invalid && total === payoutMinor };
}

/* ───────────────────────────────────────────────────────────── the screen ───── */

export interface AllocatedRow {
  payout: FinanceEntry;
  allocation: PayoutAllocation;
  reconciles: boolean;
}

export function AllocationView({
  account,
  unallocated,
  awaiting,
  allocated,
  plan,
  overview,
  initialPayout,
  moneyKind,
}: {
  account: { id: string; name: string; propFirm: string | null; currency: string };
  unallocated: readonly FinanceEntry[];
  awaiting: readonly FinanceEntry[];
  allocated: readonly AllocatedRow[];
  plan: AllocationPlan | null;
  overview: React.ReactNode;
  initialPayout: string | null;
  moneyKind: AllocationSource;
}) {
  const t = TERMS[moneyKind];
  const [editingState, setEditing] = useState<{ payout: FinanceEntry; allocation: PayoutAllocation | null } | null>(() => {
    const payout = unallocated.find((p) => p.id === initialPayout);
    return payout ? { payout, allocation: null } : null;
  });
  const [viewing, setViewing] = useState<AllocatedRow | null>(null);
  const [deleting, setDeleting] = useState<AllocatedRow | null>(null);
  const [planOpen, setPlanOpen] = useState(false);
  const [notice, showNotice] = useNotice();
  const editorRef = useRef<HTMLElement>(null);
  // A first-time editor whose payout is no longer unallocated (saved elsewhere, deleted) is not shown.
  const editing =
    editingState && (editingState.allocation || unallocated.some((p) => p.id === editingState.payout.id)) ? editingState : null;
  const source = account.propFirm ?? account.name;
  // Where focus goes when a flow on a payout ends: back to that payout's Allocate or View.
  const backToPayout = (payoutId: string) => returnFocusToPayout(document, payoutId);

  useEffect(() => {
    if (editing) editorRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [editing]);

  return (
    <div className="flex flex-col gap-4">
      <section aria-labelledby="unallocated-title" className="bg-surface border-line rounded-2xl border">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-4 sm:px-5">
          <div>
            <h2 id="unallocated-title" className="text-text text-[1rem] font-medium">Unallocated {t.one}s</h2>
            <p className="text-muted text-[0.8125rem]">Every {t.ready} {t.one} arrives here on its own, ready to be split.</p>
          </div>
          {notice}
        </div>
        {unallocated.length === 0 ? (
          <div className="flex items-center gap-3 px-4 py-5 sm:px-5">
            <span className="bg-surface-raised text-muted flex size-10 shrink-0 items-center justify-center rounded-xl">
              <CircleCheck className="size-5" strokeWidth={1.75} aria-hidden="true" />
            </span>
            <div>
              <p className="text-text text-[0.9375rem] font-medium">No unallocated {t.one}s</p>
              <p className="text-muted text-[0.8125rem]">
                {allocated.length > 0
                  ? `Every ${t.ready} ${t.one} on this account has been allocated.`
                  : moneyKind === "withdrawal"
                    ? "When you record a completed withdrawal, it appears here."
                    : "When this account receives a payout, it appears here."}
                {awaiting.length > 0 ? ` ${awaiting.length} pending ${t.one}${awaiting.length === 1 ? "" : "s"} will join ${t.pendingJoins}.` : ""}
              </p>
            </div>
          </div>
        ) : (
          <ul className="flex flex-col px-2 pt-2 pb-2 sm:px-3">
            {unallocated.map((payout) => {
              const selected = editing?.payout.id === payout.id;
              return (
                <li key={payout.id} className={cn("flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl px-2 py-2.5 sm:flex-nowrap sm:px-3", selected && "bg-selected")}>
                  <span className="text-muted w-24 shrink-0 text-[0.8125rem] tabular-nums">{formatFinanceDate(payout.occurredOn, "long")}</span>
                  <span className="flex min-w-0 flex-1 items-center gap-2.5">
                    <span className="bg-surface-raised text-muted flex size-8 shrink-0 items-center justify-center rounded-lg">
                      <SourceIcon entry={payout} className="size-4" />
                    </span>
                    <span className="min-w-0">
                      <span className="text-text block truncate text-[0.875rem]">{payout.description}</span>
                      <span className="text-faint block truncate text-[0.75rem]">{source}, {t.one}</span>
                    </span>
                  </span>
                  <span className="text-text text-[1rem] font-semibold tabular-nums">{money(payout.amountMinor, account.currency)}</span>
                  <Badge tone="caution">Unallocated</Badge>
                  <button
                    type="button"
                    className={cn(SECONDARY_BUTTON, "h-9 px-4")}
                    aria-pressed={selected}
                    {...{ [PAYOUT_TRIGGER]: payout.id }}
                    onClick={() => setEditing(selected ? null : { payout, allocation: null })}
                  >
                    {selected ? "Close" : "Allocate"}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {unallocated.length > 0 && awaiting.length > 0 ? (
          <p className="text-faint px-4 pb-4 text-[0.75rem] sm:px-5">{awaiting.length} pending {t.one}{awaiting.length === 1 ? "" : "s"} will appear here {t.pendingJoins}.</p>
        ) : null}
      </section>

      {editing ? (
        <section ref={editorRef} aria-labelledby="editor-title" className="bg-surface border-line-strong scroll-mt-4 rounded-2xl border">
          <AllocationEditor
            key={`${editing.payout.id}-${editing.allocation?.revision ?? "new"}`}
            account={account}
            payout={editing.payout}
            existing={editing.allocation}
            plan={plan}
            onCancel={() => {
              setEditing(null);
              backToPayout(editing.payout.id);
            }}
            onDone={(message) => {
              setEditing(null);
              showNotice(message);
              backToPayout(editing.payout.id);
            }}
          />
        </section>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        {overview}
        <PlanPanel noun={t.one} plan={plan} onEdit={() => setPlanOpen(true)} />
      </div>

      <section aria-labelledby="history-title" className="bg-surface border-line rounded-2xl border">
        <div className="px-4 pt-4 sm:px-5">
          <h2 id="history-title" className="text-text text-[1rem] font-medium">Allocation history</h2>
          <p className="text-muted text-[0.8125rem]">How each {t.one} in this period was split.</p>
        </div>
        {allocated.length === 0 ? (
          <p className="text-muted px-4 py-6 text-[0.875rem] sm:px-5">No allocations yet. Allocate a {t.ready} {t.one} above and it will be listed here.</p>
        ) : (
          <div className="relative mt-2 overflow-x-auto">
            <table className="w-full min-w-[52rem] border-separate border-spacing-0 text-[0.875rem]">
              <caption className="sr-only">Allocation history for {account.name}</caption>
              <thead>
                <tr className="text-faint text-left text-[0.75rem]">
                  <th scope="col" className="border-line border-b px-5 py-2.5 font-normal">Date</th>
                  <th scope="col" className="border-line border-b px-3 py-2.5 font-normal">{t.One}</th>
                  <th scope="col" className="border-line border-b px-3 py-2.5 text-right font-normal">Amount</th>
                  <th scope="col" className="border-line border-b px-3 py-2.5 font-normal">Breakdown</th>
                  <th scope="col" className="border-line border-b px-3 py-2.5 font-normal">Status</th>
                  <th scope="col" className="border-line border-b py-2.5 pr-5 pl-3 text-right font-normal"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {allocated.map((row) => (
                  <tr key={row.payout.id}>
                    <td className="border-line text-muted border-b px-5 py-3 whitespace-nowrap tabular-nums">{formatFinanceDate(row.payout.occurredOn, "long")}</td>
                    <td className="border-line border-b px-3 py-3">
                      <span className="text-text block max-w-[14rem] truncate">{row.payout.description}</span>
                      <span className="text-faint block text-[0.75rem]">{source}</span>
                    </td>
                    <td className="border-line text-text border-b px-3 py-3 text-right font-medium tabular-nums">{money(row.payout.amountMinor, account.currency)}</td>
                    <td className="border-line border-b px-3 py-3">
                      {/* Where each payout went, by name and amount; the shares are in the plan and in View. */}
                      <ul className="flex flex-wrap gap-x-5 gap-y-1.5" aria-label="Breakdown">
                        {row.allocation.lines.map((line) => (
                          <li key={line.key} className="flex items-start gap-1.5 text-[0.75rem] leading-tight">
                            <span aria-hidden="true" className="mt-0.5 size-2 shrink-0 rounded-[3px]" style={{ background: categoryColour(line.key) }} />
                            <span>
                              <span className="text-muted block">{line.label}</span>
                              <span className="text-text block tabular-nums">{money(line.amountMinor, account.currency)}</span>
                            </span>
                          </li>
                        ))}
                      </ul>
                    </td>
                    <td className="border-line border-b px-3 py-3">{row.reconciles ? <Badge tone="neutral">Allocated</Badge> : <Badge tone="caution">Needs attention</Badge>}</td>
                    <td className="border-line border-b py-2 pr-4 pl-3 text-right">
                      <button
                        type="button"
                        className={cn(SECONDARY_BUTTON, "h-9 px-4")}
                        onClick={() => setViewing(row)}
                        aria-label={`View allocation of ${row.payout.description}`}
                        {...{ [PAYOUT_TRIGGER]: row.payout.id }}
                      >
                        View
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <FinanceDialog open={viewing !== null} onClose={() => setViewing(null)} title={`${t.One} allocation`} description={`How this ${t.one} was allocated.`} wide>
        {viewing ? (
          <AllocationDetail
            row={viewing}
            account={account}
            onClose={() => setViewing(null)}
            onEdit={() => {
              const row = viewing;
              setViewing(null);
              setEditing({ payout: row.payout, allocation: row.allocation });
            }}
            onDelete={() => {
              const row = viewing;
              setViewing(null);
              setDeleting(row);
            }}
          />
        ) : null}
      </FinanceDialog>

      {deleting ? (
        <ConfirmDialog
          open
          onClose={() => {
            setDeleting(null);
            backToPayout(deleting.payout.id);
          }}
          onDone={(message) => {
            setDeleting(null);
            showNotice(message);
            backToPayout(deleting.payout.id);
          }}
          title="Delete this allocation?"
          body={
            <>
              <p>The breakdown of <span className="text-text">{deleting.payout.description}</span>, {money(deleting.payout.amountMinor, account.currency)}.</p>
              <p className="mt-2">Only the allocation is deleted. The {t.one} stays in {t.home} and the ledger exactly as it is, and returns to Unallocated so it can be allocated again.</p>
            </>
          }
          action={deleteAllocationAction}
          fields={{ accountId: account.id, payoutId: deleting.payout.id, revision: String(deleting.allocation.revision) }}
          confirmLabel="Delete allocation"
        />
      ) : null}

      <FinanceDialog open={planOpen} onClose={() => setPlanOpen(false)} title="Default allocation plan" description={`Percentages for ${account.name}. Applied as a starting point to each ${t.one}, never automatically.`}>
        {planOpen ? (
          <PlanEditor
            accountId={account.id}
            plan={plan}
            noun={moneyKind}
            onCancel={() => setPlanOpen(false)}
            onDone={(message) => {
              setPlanOpen(false);
              showNotice(message);
            }}
          />
        ) : null}
      </FinanceDialog>
    </div>
  );
}

/* ─────────────────────────────────────────────────────────────── editor ───── */

function AllocationEditor({
  account,
  payout,
  existing,
  plan,
  onCancel,
  onDone,
}: {
  account: { id: string; name: string; propFirm: string | null; currency: string };
  payout: FinanceEntry;
  existing: PayoutAllocation | null;
  plan: AllocationPlan | null;
  onCancel: () => void;
  onDone: (message: string | null) => void;
}) {
  const [state, formAction, pending] = useActionState(saveAllocationAction, INITIAL_ACTION_STATE);
  const [mode, setMode] = useState<AllocationMode>(existing?.mode ?? "percent");
  const [lines, setLines] = useState<DraftLine[]>(() => (existing ? linesFromAllocation(existing, account.currency) : linesFromPlan(plan, sourceNoun(payout))));
  useCloseOnSuccess(state, onDone);
  const submit = useFormSubmit(formAction);
  const currency = account.currency;
  const live = useMemo(() => preview(lines, mode, payout.amountMinor, currency), [lines, mode, payout.amountMinor, currency]);
  const firstInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    firstInput.current?.focus({ preventScroll: true });
  }, []);

  const update = (id: string, patch: Partial<DraftLine>) => setLines((all) => all.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  const switchMode = (next: AllocationMode) => {
    if (next === mode) return;
    // Carry the numbers across so switching never loses what was entered.
    setLines((all) =>
      all.map((l, i) =>
        next === "amount"
          ? { ...l, amount: live.amounts[i] ? minorToString(live.amounts[i], currency) : "" }
          : { ...l, percent: live.bps[i] ? String(live.bps[i] / 100) : "" },
      ),
    );
    setMode(next);
  };
  const segments = lines
    .map((l, i) => ({ key: l.key || l.id, label: l.label || "Unnamed", amountMinor: live.amounts[i] ?? 0, color: categoryColour(l.key) }))
    .filter((s) => s.amountMinor > 0);
  const remaining = payout.amountMinor - live.totalMinor;

  return (
    <form onSubmit={submit} noValidate>
      <input type="hidden" name="accountId" value={account.id} />
      <input type="hidden" name="payoutId" value={payout.id} />
      <input type="hidden" name="payoutMinor" value={payout.amountMinor} />
      <input type="hidden" name="mode" value={mode} />
      {existing ? <input type="hidden" name="revision" value={existing.revision} /> : null}

      <div className="flex flex-wrap items-center justify-between gap-3 px-4 pt-4 sm:px-5">
        <h2 id="editor-title" className="text-text text-[1rem] font-medium">{existing ? "Edit allocation" : `Allocate ${TERMS[sourceNoun(payout)].one}`}</h2>
        <div className="flex items-center gap-2">
          <div role="group" aria-label="Enter as" className="border-line flex rounded-full border p-0.5">
            {(["percent", "amount"] as const).map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={mode === m}
                onClick={() => switchMode(m)}
                className={cn("focus-visible:outline-accent h-8 rounded-full px-3 text-[0.8125rem] transition-colors focus-visible:outline-2", mode === m ? "bg-surface-raised text-text font-medium" : "text-muted hover:text-text")}
              >
                {m === "percent" ? "Percent" : "Amount"}
              </button>
            ))}
          </div>
          <button
            type="button"
            className={cn(SECONDARY_BUTTON, "h-9 px-4")}
            disabled={!plan}
            title={plan ? undefined : "Save a default plan first"}
            onClick={() => {
              setMode("percent");
              setLines(linesFromPlan(plan, sourceNoun(payout)));
            }}
          >
            Use default plan
          </button>
        </div>
      </div>

      <div className="grid gap-5 px-4 pt-4 pb-5 sm:px-5 lg:grid-cols-[14rem_minmax(0,1fr)_minmax(0,18rem)] xl:grid-cols-[15rem_minmax(0,1fr)_20rem]">
        <div className="bg-surface-raised/60 border-line flex flex-col gap-1 self-start rounded-xl border p-4">
          <p className="text-faint text-[0.75rem]">{TERMS[sourceNoun(payout)].One}</p>
          <p className="text-text text-[0.9375rem] font-medium">{payout.description}</p>
          <p className="text-muted text-[0.8125rem]">{account.propFirm ?? account.name}, {formatFinanceDate(payout.occurredOn, "long")}</p>
          <p className="text-text mt-2 text-[1.5rem] font-semibold tracking-[-0.02em] tabular-nums">{money(payout.amountMinor, currency)}</p>
          <div className="mt-1">{existing ? <Badge tone="neutral">Allocated</Badge> : <Badge tone="caution">Unallocated</Badge>}</div>
        </div>

        <fieldset className="min-w-0">
          <legend className="text-text text-[0.875rem] font-medium">Breakdown</legend>
          <p className="text-muted text-[0.8125rem]">Must total exactly 100%, {money(payout.amountMinor, currency)}.</p>
          <ul className="mt-3 flex flex-col gap-2">
            {lines.map((line, index) => {
              const error = state.errors[`line-${index}`];
              return (
                <li key={line.id}>
                  <div className="grid grid-cols-[minmax(0,1fr)_6.5rem_2.25rem] items-center gap-2 sm:grid-cols-[minmax(0,1fr)_6.5rem_7rem_2.25rem]">
                    <input type="hidden" name="lineKey" value={line.custom ? "" : line.key} />
                    <span className="flex min-w-0 items-center gap-2">
                      <span aria-hidden="true" className="size-2.5 shrink-0 rounded-[3px]" style={{ background: categoryColour(line.key) }} />
                      {line.custom ? (
                        <input
                          name="lineLabel"
                          aria-label={`Category ${index + 1} name`}
                          value={line.label}
                          maxLength={40}
                          onChange={(e) => update(line.id, { label: e.target.value, key: customKey(e.target.value) })}
                          placeholder="Category name"
                          className="bg-surface border-line text-text placeholder:text-faint hover:border-line-strong focus-visible:outline-accent h-10 w-full min-w-0 rounded-lg border px-3 text-[0.875rem] focus-visible:outline-2"
                        />
                      ) : (
                        <>
                          <input type="hidden" name="lineLabel" value={line.label} />
                          <span className="text-text truncate text-[0.875rem]">{line.label}</span>
                        </>
                      )}
                    </span>
                    <label className="relative">
                      <span className="sr-only">{line.label || `Category ${index + 1}`} {mode === "percent" ? "percent" : `amount in ${currency}`}</span>
                      <input
                        ref={index === 0 ? firstInput : undefined}
                        name="lineValue"
                        inputMode="decimal"
                        autoComplete="off"
                        value={mode === "percent" ? line.percent : line.amount}
                        onChange={(e) => update(line.id, mode === "percent" ? { percent: e.target.value } : { amount: e.target.value })}
                        aria-invalid={Boolean(error) || undefined}
                        className="bg-surface border-line text-text hover:border-line-strong focus-visible:outline-accent aria-invalid:border-error h-10 w-full rounded-lg border pr-7 pl-3 text-right text-[0.875rem] tabular-nums focus-visible:outline-2"
                      />
                      <span aria-hidden="true" className="text-faint pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-[0.8125rem]">{mode === "percent" ? "%" : ""}</span>
                    </label>
                    <span className="text-muted hidden text-right text-[0.8125rem] tabular-nums sm:block">
                      {mode === "percent" ? money(live.amounts[index] ?? 0, currency) : formatBps(live.bps[index] ?? 0)}
                    </span>
                    <button type="button" className={cn(ICON_BUTTON, "hover:text-error")} aria-label={`Remove ${line.label || `category ${index + 1}`}`} onClick={() => setLines((all) => all.filter((l) => l.id !== line.id))} disabled={lines.length <= 1}>
                      <X className="size-4" aria-hidden="true" />
                    </button>
                  </div>
                  {error ? <p className="text-error mt-1 text-[0.75rem]">{error}</p> : null}
                </li>
              );
            })}
          </ul>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <AddCategory lines={lines} noun={sourceNoun(payout)} onAdd={(line) => setLines((all) => [...all, line])} />
            <p className={cn("text-[0.8125rem] tabular-nums", live.balanced ? "text-(--fin-gain)" : "text-muted")} aria-live="polite">
              Total {mode === "percent" ? formatBps(live.totalBps) : money(live.totalMinor, currency)}
              {live.balanced ? ", balanced" : remaining > 0 ? `, ${money(remaining, currency)} left to allocate` : remaining < 0 ? `, ${money(-remaining, currency)} over` : ""}
            </p>
          </div>
          <label className="mt-4 flex flex-col gap-1.5">
            <span className="text-muted text-[0.8125rem]">Notes (optional)</span>
            <TextArea name="notes" rows={2} maxLength={500} defaultValue={existing?.notes ?? ""} />
          </label>
        </fieldset>

        <div className="border-line flex flex-col gap-4 lg:border-l lg:pl-5">
          <p className="text-text text-[0.875rem] font-medium">Preview</p>
          <div className="flex items-center gap-4 lg:flex-col lg:items-start xl:flex-row xl:items-center">
            <Donut segments={segments} size={124} thickness={13} centre={money(live.totalMinor, currency)} caption="Allocated" label="Allocation preview" />
            <ul className="flex min-w-0 flex-1 flex-col gap-1.5 text-[0.8125rem]">
              {segments.length === 0 ? <li className="text-faint">Enter a {mode === "percent" ? "percentage" : "amount"} to see the split.</li> : null}
              {segments.map((s) => (
                <li key={s.key} className="flex items-center gap-2">
                  <span aria-hidden="true" className="size-2 shrink-0 rounded-[3px]" style={{ background: s.color }} />
                  <span className="text-muted min-w-0 flex-1 leading-snug">{s.label}</span>
                  <span className="text-text tabular-nums">{money(s.amountMinor, currency)}</span>
                </li>
              ))}
            </ul>
          </div>
          <FormMessage state={state} />
          <div className="mt-auto flex gap-2">
            <button type="button" onClick={onCancel} className={cn(SECONDARY_BUTTON, "flex-1")}>Cancel</button>
            <button type="submit" disabled={pending || !live.balanced} className={cn(PRIMARY_BUTTON, "flex-[1.4]")}>
              {pending ? "Saving…" : existing ? "Save changes" : "Save allocation"}
            </button>
          </div>
        </div>
      </div>
    </form>
  );
}

function AddCategory({ lines, noun, onAdd }: { lines: readonly DraftLine[]; noun: AllocationSource; onAdd: (line: DraftLine) => void }) {
  const missing = presetsFor(noun).filter((c) => !lines.some((l) => l.key === c.key));
  if (lines.length >= MAX_ALLOCATION_LINES) return <span className="text-faint text-[0.8125rem]">{MAX_ALLOCATION_LINES} categories at most</span>;
  return (
    <span className="flex flex-wrap items-center gap-1">
      {missing.map((c) => (
        <button key={c.key} type="button" onClick={() => onAdd({ id: nextLineId(), key: c.key, label: c.label, custom: false, percent: "", amount: "" })} className="text-muted hover:text-text focus-visible:outline-accent inline-flex h-8 items-center gap-1 rounded-lg px-2 text-[0.8125rem] focus-visible:outline-2">
          <Plus className="size-3.5" aria-hidden="true" />
          {c.label}
        </button>
      ))}
      <button type="button" onClick={() => onAdd({ id: nextLineId(), key: "", label: "", custom: true, percent: "", amount: "" })} className="text-text hover:bg-surface-raised focus-visible:outline-accent inline-flex h-8 items-center gap-1 rounded-lg px-2 text-[0.8125rem] font-medium focus-visible:outline-2">
        <Plus className="size-3.5" aria-hidden="true" />
        Custom category
      </button>
    </span>
  );
}

/* ─────────────────────────────────────────────────────────────── detail ───── */

function AllocationDetail({
  row,
  account,
  onClose,
  onEdit,
  onDelete,
}: {
  row: AllocatedRow;
  account: { name: string; propFirm: string | null; currency: string };
  onClose: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const { payout, allocation } = row;
  const currency = account.currency;
  const segments = allocation.lines.map((l) => ({ key: l.key, label: l.label, amountMinor: l.amountMinor, color: categoryColour(l.key) }));
  const stamp = (iso: string) => (iso ? new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short" }).format(new Date(iso)) : "–");

  return (
    <div className="flex flex-col gap-4 px-5 py-5 sm:px-6">
      <div className="bg-surface-raised/60 border-line flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3">
        <div className="flex items-center gap-3">
          <span className="bg-surface-raised text-muted flex size-10 items-center justify-center rounded-xl">
            <SourceIcon entry={payout} className="size-5" />
          </span>
          <div>
            <p className="text-text text-[0.9375rem] font-medium">{account.propFirm ?? account.name}</p>
            <p className="text-muted text-[0.8125rem]">{payout.description}, {formatFinanceDate(payout.occurredOn, "long")}</p>
          </div>
        </div>
        <div className="text-right">
          <p className="text-text text-[1.5rem] font-semibold tracking-[-0.02em] tabular-nums">{money(payout.amountMinor, currency)}</p>
          {row.reconciles ? <Badge tone="neutral">Allocated</Badge> : <Badge tone="caution">Needs attention</Badge>}
        </div>
      </div>

      {!row.reconciles ? (
        <p className="border-caution/40 bg-caution/10 text-text rounded-lg border px-3 py-2 text-[0.8125rem]">
          This breakdown no longer adds up to the {TERMS[sourceNoun(payout)].one} as it is recorded now, so it is left out of the allocation totals. Edit it to reconcile, or delete it.
        </p>
      ) : null}

      <div className="grid gap-4 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <section aria-labelledby="detail-breakdown" className="border-line rounded-xl border p-4">
          <h3 id="detail-breakdown" className="text-text text-[0.875rem] font-medium">Allocation breakdown</h3>
          <div className="mt-3 flex flex-col items-start gap-4 sm:flex-row sm:items-center">
            <Donut segments={segments} size={132} thickness={14} centre={money(payout.amountMinor, currency)} caption="Allocated" label="Allocation breakdown" />
            <table className="w-full text-[0.8125rem]">
              <caption className="sr-only">Breakdown by category</caption>
              <thead className="sr-only"><tr><th scope="col">Category</th><th scope="col">Share</th><th scope="col">Amount</th></tr></thead>
              <tbody>
                {allocation.lines.map((l) => (
                  <tr key={l.key}>
                    <th scope="row" className="py-1 pr-2 text-left font-normal">
                      <span className="flex items-center gap-2">
                        <span aria-hidden="true" className="size-2 shrink-0 rounded-[3px]" style={{ background: categoryColour(l.key) }} />
                        <span className="text-muted">{l.label}</span>
                        {l.custom ? <span className="text-faint text-[0.6875rem]">custom</span> : null}
                      </span>
                    </th>
                    <td className="text-faint py-1 pr-3 text-right tabular-nums">{formatBps(l.bps)}</td>
                    <td className="text-text py-1 text-right tabular-nums">{money(l.amountMinor, currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
        <section aria-labelledby="detail-payout" className="border-line rounded-xl border p-4">
          <h3 id="detail-payout" className="text-text text-[0.875rem] font-medium">{TERMS[sourceNoun(payout)].One} details</h3>
          <dl className="mt-3 flex flex-col gap-2 text-[0.8125rem]">
            {[
              ...(payout.category === "withdrawal"
                ? [
                    ["From", account.name],
                    ["Date withdrawn", formatFinanceDate(payout.occurredOn, "long")],
                    ["Amount", money(payout.amountMinor, currency)],
                  ]
                : [
                    ["Source", `${account.propFirm ? `${account.propFirm}, ` : ""}${account.name}`],
                    ["Date received", formatFinanceDate(payout.occurredOn, "long")],
                    ["Gross payout", payout.payout?.grossMinor ? money(payout.payout.grossMinor, currency) : "Not recorded"],
                    ["Your split", payout.payout?.splitBps ? `${payout.payout.splitBps / 100}%` : "Not recorded"],
                    ["Your share", money(payout.amountMinor, currency)],
                  ]),
              ["Allocated on", stamp(allocation.allocatedAt)],
              ...(allocation.updatedAt && allocation.updatedAt !== allocation.allocatedAt ? [["Last edited", stamp(allocation.updatedAt)]] : []),
              ["Entered as", allocation.mode === "percent" ? "Percentages" : "Amounts"],
            ].map(([label, value]) => (
              <div key={label} className="flex justify-between gap-3">
                <dt className="text-muted">{label}</dt>
                <dd className="text-text text-right">{value}</dd>
              </div>
            ))}
          </dl>
          {allocation.notes ? (
            <div className="border-line mt-3 border-t pt-3">
              <p className="text-muted text-[0.75rem]">Notes</p>
              <p className="text-text mt-0.5 text-[0.8125rem] whitespace-pre-wrap">{allocation.notes}</p>
            </div>
          ) : null}
        </section>
      </div>

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center">
        <button type="button" onClick={onDelete} className="text-error hover:bg-error/10 focus-visible:outline-accent inline-flex h-10 items-center justify-center gap-2 rounded-full px-4 text-small font-medium transition-colors focus-visible:outline-2 sm:mr-auto">
          <Trash2 className="size-4" aria-hidden="true" />
          Delete allocation
        </button>
        <button type="button" onClick={onClose} className={SECONDARY_BUTTON}>Close</button>
        <button type="button" onClick={onEdit} className={PRIMARY_BUTTON}>
          <Pencil className="size-4" aria-hidden="true" />
          Edit allocation
        </button>
      </div>
    </div>
  );
}

/* ───────────────────────────────────────────────────────────────── plan ───── */

function PlanPanel({ plan, onEdit, noun }: { plan: AllocationPlan | null; onEdit: () => void; noun: string }) {
  return (
    <section aria-labelledby="plan-title" className="bg-surface border-line flex flex-col rounded-2xl border">
      <div className="flex items-center justify-between gap-3 px-4 pt-4 sm:px-5">
        <h2 id="plan-title" className="text-text text-[1rem] font-medium">Default allocation plan</h2>
        <button type="button" onClick={onEdit} className={cn(SECONDARY_BUTTON, "h-9 px-4")}>
          <Pencil className="size-3.5" aria-hidden="true" />
          {plan ? "Edit plan" : "Set up plan"}
        </button>
      </div>
      <div className="px-4 pt-3 pb-4 sm:px-5">
        {plan ? (
          <ul className="flex flex-col gap-2">
            {plan.lines.map((line) => (
              <li key={line.key} className="flex items-center gap-3 text-[0.875rem]">
                <span aria-hidden="true" className="size-2.5 shrink-0 rounded-[3px]" style={{ background: categoryColour(line.key) }} />
                <span className="text-muted min-w-0 flex-1 truncate">{line.label}</span>
                <span className="bg-surface-raised h-1.5 w-24 overflow-hidden rounded-full sm:w-32" aria-hidden="true">
                  <span className="block h-full rounded-full" style={{ width: `${line.bps / 100}%`, background: categoryColour(line.key) }} />
                </span>
                <span className="text-text w-14 text-right tabular-nums">{formatBps(line.bps)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted text-[0.875rem]">No plan yet. A plan is a set of percentages for this account, offered as the starting point whenever you allocate a {noun}.</p>
        )}
      </div>
    </section>
  );
}

function PlanEditor({ accountId, plan, noun, onCancel, onDone }: { accountId: string; plan: AllocationPlan | null; noun: AllocationSource; onCancel: () => void; onDone: (message: string | null) => void }) {
  const [state, formAction, pending] = useActionState(savePlanAction, INITIAL_ACTION_STATE);
  const [lines, setLines] = useState<DraftLine[]>(() => linesFromPlan(plan, noun));
  useCloseOnSuccess(state, onDone);
  const submit = useFormSubmit(formAction);
  const total = lines.reduce((sum, l) => sum + (l.percent.trim() === "" ? 0 : parsePercentBps(l.percent) ?? 0), 0);
  const update = (id: string, patch: Partial<DraftLine>) => setLines((all) => all.map((l) => (l.id === id ? { ...l, ...patch } : l)));

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4 px-5 py-5 sm:px-6">
      <input type="hidden" name="accountId" value={accountId} />
      {plan ? <input type="hidden" name="revision" value={plan.revision} /> : null}
      <ul className="flex flex-col gap-2">
        {lines.map((line, index) => {
          const error = state.errors[`line-${index}`];
          return (
            <li key={line.id}>
              <div className="grid grid-cols-[minmax(0,1fr)_6.5rem_2.25rem] items-center gap-2">
                <input type="hidden" name="lineKey" value={line.custom ? "" : line.key} />
                <span className="flex min-w-0 items-center gap-2">
                  <span aria-hidden="true" className="size-2.5 shrink-0 rounded-[3px]" style={{ background: categoryColour(line.key) }} />
                  {line.custom ? (
                    <input name="lineLabel" aria-label={`Category ${index + 1} name`} value={line.label} maxLength={40} placeholder="Category name" onChange={(e) => update(line.id, { label: e.target.value, key: customKey(e.target.value) })} className="bg-surface border-line text-text placeholder:text-faint focus-visible:outline-accent h-10 w-full min-w-0 rounded-lg border px-3 text-[0.875rem] focus-visible:outline-2" />
                  ) : (
                    <>
                      <input type="hidden" name="lineLabel" value={line.label} />
                      <span className="text-text truncate text-[0.875rem]">{line.label}</span>
                    </>
                  )}
                </span>
                <label className="relative">
                  <span className="sr-only">{line.label || `Category ${index + 1}`} percent</span>
                  <input name="lineValue" inputMode="decimal" autoComplete="off" value={line.percent} onChange={(e) => update(line.id, { percent: e.target.value })} aria-invalid={Boolean(error) || undefined} className="bg-surface border-line text-text focus-visible:outline-accent aria-invalid:border-error h-10 w-full rounded-lg border pr-7 pl-3 text-right text-[0.875rem] tabular-nums focus-visible:outline-2" />
                  <span aria-hidden="true" className="text-faint pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-[0.8125rem]">%</span>
                </label>
                <button type="button" className={cn(ICON_BUTTON, "hover:text-error")} aria-label={`Remove ${line.label || `category ${index + 1}`}`} onClick={() => setLines((all) => all.filter((l) => l.id !== line.id))} disabled={lines.length <= 1}>
                  <X className="size-4" aria-hidden="true" />
                </button>
              </div>
              {error ? <p className="text-error mt-1 text-[0.75rem]">{error}</p> : null}
            </li>
          );
        })}
      </ul>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <AddCategory lines={lines} noun={noun} onAdd={(line) => setLines((all) => [...all, line])} />
        <p className={cn("text-[0.8125rem] tabular-nums", total === FULL_BPS ? "text-(--fin-gain)" : "text-muted")} aria-live="polite">
          Total {formatBps(total)}{total === FULL_BPS ? ", balanced" : ""}
        </p>
      </div>
      <FormMessage state={state} />
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <button type="button" onClick={onCancel} className={SECONDARY_BUTTON}>Cancel</button>
        <button type="submit" disabled={pending || total !== FULL_BPS} className={PRIMARY_BUTTON}>{pending ? "Saving…" : "Save plan"}</button>
      </div>
    </form>
  );
}

/** A payout arrives from a firm; a withdrawal leaves the trader's own account. */
function SourceIcon({ entry, className }: { entry: FinanceEntry; className: string }) {
  const Icon = entry.category === "withdrawal" ? ArrowDownToLine : Wallet;
  return <Icon className={className} strokeWidth={1.75} aria-hidden="true" />;
}
