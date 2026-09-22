"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { NotebookPen, Pencil } from "lucide-react";

import { Button } from "@/components/ui/Button";
import { Field, Input } from "@/components/ui/Field";
import { EmptyState } from "@/components/ui/EmptyState";
import { ConfirmDelete } from "@/components/app/ConfirmDelete";
import { CalendarLayout, type CalendarTabLink } from "@/components/app/CalendarLayout";
import { CalendarToolbar, type CalendarToolbarLinks } from "@/components/app/CalendarToolbar";
import { addNoteAction, deleteNoteAction, editNoteAction } from "@/app/app/calendar/actions";
import type { CalendarNote } from "@/lib/trading/calendar-entries";

/**
 * The Notes tab: a line about a day, and optionally about particular trades in it.
 *
 * ─── Why this is not a trade review ────────────────────────────────────────────────
 *
 * Reviews already exist in Vertsai and they hang off a trade — they carry how that
 * position was judged, with provenance. A calendar note is the thing a review structurally
 * cannot be: a remark about a *day*, including a day with no trades on it, which is often
 * the day most worth remarking on. So a note never replaces a review, and deliberately has
 * no rating and no rule checklist of its own.
 *
 * ─── What a linked trade is, and is not ────────────────────────────────────────────
 *
 * An id. The picker offers only trades this trader actually has in view, the server proves
 * ownership again before storing, and nothing about the trade is copied into the note — so
 * a linked trade always renders as it currently is, and a link to a trade that has since
 * been deleted says so rather than showing a remembered ghost of it.
 *
 * ─── And which account it belongs to ───────────────────────────────────────────────
 *
 * The one the Calendar is showing. There used to be an account select here, including a
 * "No account" option, and both were wrong: a note is a remark about a day *of an account*
 * — it is rendered beside that account's P&L — so one filed against a different account
 * than the calendar it was written on could only ever surface somewhere its author did not
 * expect, and an unassigned one had nowhere to surface at all. The account now comes from
 * the page, is proved on the server, and cannot be changed by editing. Every note listed
 * here already belongs to the selected account, which is why no row repeats its name.
 */

/** The minimum a picker needs to show a trade. Never stored on the note. */
export interface LinkableTrade {
  id: string;
  tradingDay: string;
  symbol: string;
  accountId: string;
}

export function CalendarNotesTab({
  notes,
  accountId,
  trades,
  resolvedTrades,
  defaultDate,
  tabs,
  toolbarLinks,
}: {
  notes: readonly CalendarNote[];
  /** The account this calendar is showing. New notes are written against it. */
  accountId: string;
  /** Current-month choices offered for a new link. */
  trades: readonly LinkableTrade[];
  /** Current authoritative details for existing links, including Trades moved later. */
  resolvedTrades: readonly LinkableTrade[];
  defaultDate: string;
  tabs: readonly CalendarTabLink[];
  toolbarLinks: CalendarToolbarLinks;
}) {
  const [state, formAction, pending] = useActionState(addNoteAction, {});
  const [editing, setEditing] = useState<string | null>(null);

  const tradeById = new Map(resolvedTrades.map((trade) => [trade.id, trade]));

  return (
    <CalendarLayout
      tabs={tabs}
      activeTab="notes"
      toolbar={<CalendarToolbar links={toolbarLinks} />}
      rail={
        <form
          action={formAction}
          className="bg-surface border-line flex h-fit flex-col gap-3 rounded-2xl border p-4"
        >
          <h2 className="text-text text-[0.875rem] font-semibold">Add note</h2>

          {/* The page's own selection, re-proved against this trader's accounts server-side. */}
          <input type="hidden" name="accountId" value={accountId} />
          <NoteFields trades={trades} defaultDate={defaultDate} />

          {state.error ? (
            <p role="alert" className="text-error text-[0.8125rem]">
              {state.error}
            </p>
          ) : null}

          <Button type="submit" variant="primary" size="sm" disabled={pending}>
            {pending ? "Saving…" : "Save note"}
          </Button>
        </form>
      }
    >
      <div className="border-line bg-surface/40 overflow-hidden rounded-2xl border">
        {notes.length === 0 ? (
          <div className="p-8">
            <EmptyState
              icon={NotebookPen}
              title="No notes this month"
              description="Keep what you noticed against the day you noticed it — how you felt, what you waited for, what you would do again. Notes show on the calendar and beside the day you select."
            />
          </div>
        ) : (
          <ul className="divide-line divide-y">
            {notes.map((note) =>
              editing === note.id ? (
                <li key={note.id} className="p-4">
                  <NoteForm
                    note={note}
                    trades={trades}
                    resolvedTrades={resolvedTrades}
                    defaultDate={defaultDate}
                    onDone={() => setEditing(null)}
                  />
                </li>
              ) : (
                <li key={note.id} className="flex items-start gap-4 p-4">
                  <DateChip date={note.date} />

                  <div className="min-w-0 flex-1">
                    <p className="text-text text-[0.9375rem] whitespace-pre-line">{note.body}</p>

                    <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
                      {note.tradeIds.map((tradeId) => {
                        const trade = tradeById.get(tradeId);
                        return trade ? (
                          <Link
                            key={tradeId}
                            href={`/app/trades/${tradeId}`}
                            className="text-accent hover:underline text-[0.75rem] underline-offset-4"
                          >
                            {trade.symbol} · {trade.tradingDay}
                          </Link>
                        ) : (
                          /* Resolved, not remembered: a link that no longer resolves says so. */
                          <span key={tradeId} className="text-faint text-[0.75rem] italic">
                            Linked trade unavailable
                          </span>
                        );
                      })}
                    </div>
                  </div>

                  <div className="flex shrink-0 items-start gap-1">
                    <button
                      type="button"
                      onClick={() => setEditing(note.id)}
                      aria-label="Edit note"
                      className="text-faint hover:text-text ease-out-soft inline-flex size-8 items-center justify-center rounded-lg transition-colors duration-150"
                    >
                      <Pencil className="size-4" aria-hidden="true" />
                    </button>

                    <ConfirmDelete
                      action={deleteNoteAction}
                      idName="noteId"
                      id={note.id}
                      label="Delete note"
                      question="Delete this note?"
                      consequence="This will remove this note from your Calendar. Any trades it links to are not affected."
                    />
                  </div>
                </li>
              ),
            )}
          </ul>
        )}
      </div>

    </CalendarLayout>
  );
}

function NoteForm({
  note,
  trades,
  resolvedTrades,
  defaultDate,
  onDone,
}: {
  note: CalendarNote;
  trades: readonly LinkableTrade[];
  resolvedTrades: readonly LinkableTrade[];
  defaultDate: string;
  onDone: () => void;
}) {
  const [state, formAction, pending] = useActionState(editNoteAction, {});

  return (
    <form action={formAction} className="flex flex-col gap-4">
      {/* No accountId: an edit changes the note, never which calendar it belongs to. */}
      <input type="hidden" name="noteId" value={note.id} />
      <NoteFields
        trades={trades}
        resolvedTrades={resolvedTrades}
        defaultDate={defaultDate}
        note={note}
      />

      {state.error ? (
        <p role="alert" className="text-error text-[0.8125rem]">
          {state.error}
        </p>
      ) : null}

      <div className="flex items-center gap-2">
        <Button type="submit" variant="primary" disabled={pending}>
          {pending ? "Saving…" : "Save changes"}
        </Button>
        <Button type="button" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function NoteFields({
  trades,
  resolvedTrades = trades,
  defaultDate,
  note,
}: {
  trades: readonly LinkableTrade[];
  resolvedTrades?: readonly LinkableTrade[];
  defaultDate: string;
  note?: CalendarNote;
}) {
  const id = note ? `edit-${note.id}` : "new";
  const linked = new Set(note?.tradeIds ?? []);
  const pickerIds = new Set(trades.map((trade) => trade.id));
  const resolvedById = new Map(resolvedTrades.map((trade) => [trade.id, trade]));
  const existingOutsideMonth = (note?.tradeIds ?? []).filter(
    (tradeId) => !pickerIds.has(tradeId),
  );

  return (
    <>
      <Field id={`${id}-date`} label="Date">
        <Input
          id={`${id}-date`}
          name="date"
          type="date"
          required
          defaultValue={note?.date ?? defaultDate}
        />
      </Field>

      <Field id={`${id}-body`} label="Note">
        <textarea
          id={`${id}-body`}
          name="body"
          rows={4}
          required
          maxLength={2000}
          defaultValue={note?.body}
          placeholder="What happened, and what you want to remember about it."
          className="border-line-strong bg-bg text-text placeholder:text-faint focus-visible:border-accent w-full rounded-lg border px-3 py-2 text-[0.875rem] outline-none"
        />
      </Field>

      <fieldset>
        <legend className="text-muted mb-2 text-[0.8125rem]">
          Link to trades <span className="text-faint">(optional)</span>
        </legend>

        {trades.length === 0 && existingOutsideMonth.length === 0 ? (
          <p className="text-faint text-[0.8125rem]">
            No trades in this month to link to.
          </p>
        ) : (
          <div className="border-line-strong max-h-40 overflow-y-auto rounded-lg border">
            {trades.map((trade) => (
              <label
                key={trade.id}
                className="hover:bg-surface-raised flex cursor-pointer items-center gap-2.5 px-3 py-2 text-[0.8125rem]"
              >
                <input
                  type="checkbox"
                  name="tradeIds"
                  value={trade.id}
                  defaultChecked={linked.has(trade.id)}
                  className="accent-accent size-4"
                />
                <span className="text-text">{trade.symbol}</span>
                <span className="text-faint ml-auto tabular-nums">{trade.tradingDay}</span>
              </label>
            ))}
            {existingOutsideMonth.map((tradeId) => {
              const trade = resolvedById.get(tradeId);
              return (
                <label
                  key={tradeId}
                  className="hover:bg-surface-raised flex cursor-pointer items-center gap-2.5 px-3 py-2 text-[0.8125rem]"
                >
                  <input
                    type="checkbox"
                    name="tradeIds"
                    value={tradeId}
                    defaultChecked
                    className="accent-accent size-4"
                  />
                  <span className={trade ? "text-text" : "text-faint italic"}>
                    {trade?.symbol ?? "Linked trade unavailable"}
                  </span>
                  {trade ? (
                    <span className="text-faint ml-auto tabular-nums">
                      {trade.tradingDay}
                    </span>
                  ) : null}
                </label>
              );
            })}
          </div>
        )}
      </fieldset>
    </>
  );
}

function DateChip({ date }: { date: string }) {
  const at = new Date(`${date}T00:00:00Z`);
  const month = new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "UTC" }).format(at);
  const weekday = new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "UTC" }).format(at);

  return (
    <div className="border-line bg-surface-raised flex w-14 shrink-0 flex-col items-center rounded-xl border py-2">
      <span className="text-muted text-[0.6875rem] tracking-wide uppercase">{month}</span>
      <span className="text-text text-[1.125rem] leading-tight font-semibold">
        {at.getUTCDate()}
      </span>
      <span className="text-faint text-[0.6875rem]">{weekday}</span>
    </div>
  );
}
