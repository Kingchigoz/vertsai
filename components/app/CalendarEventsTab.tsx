"use client";

import { useActionState, useState } from "react";
import { CalendarClock, Pencil } from "lucide-react";

import { cn } from "@/lib/cn";
import { Button } from "@/components/ui/Button";
import { Field, Input } from "@/components/ui/Field";
import { EmptyState } from "@/components/ui/EmptyState";
import { ConfirmDelete } from "@/components/app/ConfirmDelete";
import { addEventAction, deleteEventAction, editEventAction } from "@/app/app/calendar/actions";
import {
  EVENT_CATEGORIES,
  EVENT_CATEGORY_LABELS,
  EVENT_IMPORTANCE,
  EVENT_IMPORTANCE_LABELS,
  type CalendarEvent,
} from "@/lib/trading/calendar-entries";

/**
 * The Events tab: the dates this trader decided to mark.
 *
 * ─── These are the trader's events, not the market's ───────────────────────────────
 *
 * The reference shows a populated economic calendar arriving from somewhere. Vertsai has no such source, and inventing the rows would put figures on the
 * screen that no one can stand behind. So what this builds is the half that is genuinely
 * ours: events a trader creates, stored against their own uid, shown on their own days.
 * The model carries a category and an importance precisely so a fetched feed can later be
 * written into the same shape without migrating anything a trader typed by hand.
 *
 * ─── An event belongs to the calendar it was written on ────────────────────────────
 *
 * There is no account picker here, and that is the design rather than an omission. The
 * account is whichever one the Calendar is currently showing, carried as a hidden field and
 * proved on the server; a second control would let a trader file an event against an
 * account they are not looking at, which is a mistake with no upside. Editing an event
 * never sends an account at all, so an edit cannot move one.
 */
export function CalendarEventsTab({
  events,
  accountId,
  defaultDate,
}: {
  events: readonly CalendarEvent[];
  /** The account this calendar is showing. New events are written against it. */
  accountId: string;
  defaultDate: string;
}) {
  const [state, formAction, pending] = useActionState(addEventAction, {});
  const [editing, setEditing] = useState<string | null>(null);

  const byDay = events.reduce<Map<string, CalendarEvent[]>>((days, event) => {
    const list = days.get(event.date);
    if (list) list.push(event);
    else days.set(event.date, [event]);
    return days;
  }, new Map());

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="border-line overflow-x-auto rounded-2xl border">
        {events.length === 0 ? (
          <div className="p-8">
            <EmptyState
              icon={CalendarClock}
              title="No events this month"
              description="Mark the dates that matter — a release you trade around, an earnings print, a day you are away. They appear on the calendar and beside the day you select."
            />
          </div>
        ) : (
          <table className="min-w-[52rem] w-full text-left text-[0.875rem]">
            <thead className="border-line text-muted border-b">
              <tr>
                <th scope="col" className="px-4 py-2.5 font-medium">Time</th>
                <th scope="col" className="px-4 py-2.5 font-medium">Event</th>
                <th scope="col" className="px-4 py-2.5 font-medium">Category</th>
                <th scope="col" className="px-4 py-2.5 font-medium">Market(s)</th>
                <th scope="col" className="px-4 py-2.5 font-medium">Impact</th>
                <th scope="col" className="px-4 py-2.5 text-right font-medium">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {[...byDay.entries()].map(([date, list]) => (
                <DayRows
                  key={date}
                  date={date}
                  events={list}
                  onEdit={setEditing}
                  editing={editing}
                  defaultDate={defaultDate}
                  onDone={() => setEditing(null)}
                />
              ))}
            </tbody>
          </table>
        )}
      </div>

      <form
        action={formAction}
        className="bg-surface border-line flex h-fit flex-col gap-4 rounded-2xl border p-5"
      >
        <h2 className="text-text text-[1.0625rem] font-semibold">Add event</h2>

        {/* The page's own selection, re-proved against this trader's accounts server-side. */}
        <input type="hidden" name="accountId" value={accountId} />
        <EventFields defaultDate={defaultDate} />
        {state.error ? (
          <p role="alert" className="text-error text-[0.8125rem]">
            {state.error}
          </p>
        ) : null}

        <Button type="submit" variant="primary" disabled={pending}>
          {pending ? "Adding…" : "Add event"}
        </Button>
      </form>
    </div>
  );
}

function DayRows({
  date,
  events,
  onEdit,
  editing,
  defaultDate,
  onDone,
}: {
  date: string;
  events: readonly CalendarEvent[];
  onEdit: (id: string) => void;
  editing: string | null;
  defaultDate: string;
  onDone: () => void;
}) {
  const label = new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00Z`));

  return (
    <>
      <tr className="bg-surface-raised/60">
        <th scope="colgroup" colSpan={6} className="text-muted px-4 py-2 text-left font-medium">
          {label}
        </th>
      </tr>
      {events.map((event) =>
        editing === event.id ? (
          <tr key={event.id} className="border-line border-b last:border-b-0">
            <td colSpan={6} className="p-4">
              <EventForm event={event} defaultDate={defaultDate} onDone={onDone} />
            </td>
          </tr>
        ) : (
        <tr key={event.id} className="border-line border-b last:border-b-0">
          <td className="text-muted px-4 py-3 tabular-nums">{event.time ?? "All day"}</td>
          <td className="text-text px-4 py-3">
            <p>{event.title}</p>
            {event.notes ? (
              <p className="text-muted mt-1 max-w-md whitespace-pre-line break-words text-[0.75rem]">
                {event.notes}
              </p>
            ) : null}
          </td>
          <td className="text-muted px-4 py-3">{EVENT_CATEGORY_LABELS[event.category]}</td>
          <td className="text-muted px-4 py-3">{event.markets ?? "—"}</td>
          <td className="px-4 py-3">
            <span
              className={cn(
                "inline-flex items-center gap-1.5",
                event.importance === "high" && "text-error",
                event.importance === "medium" && "text-caution",
                event.importance === "low" && "text-muted",
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  "size-2 rounded-full",
                  event.importance === "high" && "bg-error",
                  event.importance === "medium" && "bg-caution",
                  event.importance === "low" && "bg-muted",
                )}
              />
              {EVENT_IMPORTANCE_LABELS[event.importance]}
            </span>
          </td>
          <td className="px-4 py-3">
            <div className="flex items-start justify-end gap-1">
              <button
                type="button"
                onClick={() => onEdit(event.id)}
                aria-label={`Edit ${event.title}`}
                className="text-faint hover:text-text ease-out-soft inline-flex size-8 items-center justify-center rounded-lg transition-colors duration-150"
              >
                <Pencil className="size-4" aria-hidden="true" />
              </button>

              <ConfirmDelete
                action={deleteEventAction}
                idName="eventId"
                id={event.id}
                label={`Delete ${event.title}`}
                question="Delete this event?"
                consequence="This will remove this event from your Calendar."
              />
            </div>
          </td>
        </tr>
        ),
      )}
    </>
  );
}

function EventFields({
  defaultDate,
  event,
}: {
  defaultDate: string;
  event?: CalendarEvent;
}) {
  const key = event ? `edit-${event.id}` : "new";
  return (
    <>
        <Field id={`${key}-title`} label="Event name">
          <Input id={`${key}-title`} name="title" required maxLength={120} defaultValue={event?.title} placeholder="What is happening" />
        </Field>

        <div className="grid grid-cols-2 gap-3">
          <Field id={`${key}-date`} label="Date">
            <Input id={`${key}-date`} name="date" type="date" required defaultValue={event?.date ?? defaultDate} />
          </Field>
          <Field id={`${key}-time`} label="Time" hint="Optional">
            <Input id={`${key}-time`} name="time" type="time" defaultValue={event?.time ?? ""} />
          </Field>
        </div>

        <fieldset>
          <legend className="text-muted mb-2 text-[0.8125rem]">Category</legend>
          <div className="flex flex-wrap gap-1.5">
            {EVENT_CATEGORIES.map((category, index) => (
              <label key={category} className="cursor-pointer">
                <input
                  type="radio"
                  name="category"
                  value={category}
                  defaultChecked={event ? event.category === category : index === 0}
                  className="peer sr-only"
                />
                <span className="border-line-strong text-muted peer-checked:border-accent peer-checked:text-text peer-checked:bg-selected ease-out-soft inline-flex rounded-lg border px-2.5 py-1.5 text-[0.8125rem] transition-colors duration-150">
                  {EVENT_CATEGORY_LABELS[category]}
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset>
          <legend className="text-muted mb-2 text-[0.8125rem]">Importance</legend>
          <div className="flex flex-wrap gap-1.5">
            {EVENT_IMPORTANCE.map((importance) => (
              <label key={importance} className="cursor-pointer">
                <input
                  type="radio"
                  name="importance"
                  value={importance}
                  defaultChecked={(event?.importance ?? "medium") === importance}
                  className="peer sr-only"
                />
                <span className="border-line-strong text-muted peer-checked:border-accent peer-checked:text-text peer-checked:bg-selected ease-out-soft inline-flex rounded-lg border px-2.5 py-1.5 text-[0.8125rem] transition-colors duration-150">
                  {EVENT_IMPORTANCE_LABELS[importance]}
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        <Field id={`${key}-markets`} label="Market or symbols" hint="Optional">
          <Input
            id={`${key}-markets`}
            name="markets"
            maxLength={80}
            defaultValue={event?.markets ?? ""}
            placeholder="Markets or symbols"
          />
        </Field>

        <Field id={`${key}-notes`} label="Notes" hint="Optional">
          <textarea
            id={`${key}-notes`}
            name="notes"
            rows={2}
            maxLength={2000}
            defaultValue={event?.notes ?? ""}
            className="border-line-strong bg-bg text-text placeholder:text-faint focus-visible:border-accent w-full rounded-lg border px-3 py-2 text-[0.875rem] outline-none"
          />
        </Field>

    </>
  );
}

function EventForm({
  event,
  defaultDate,
  onDone,
}: {
  event: CalendarEvent;
  defaultDate: string;
  onDone: () => void;
}) {
  const [state, formAction, pending] = useActionState(editEventAction, {});

  return (
    <form action={formAction} className="flex flex-col gap-4">
      <input type="hidden" name="eventId" value={event.id} />
      <EventFields defaultDate={defaultDate} event={event} />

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
