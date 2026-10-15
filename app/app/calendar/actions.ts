"use server";

import { revalidatePath } from "next/cache";

import { getSessionUser } from "@/lib/auth/session";
import { paidAccessRefusal } from "@/lib/billing/access";
import { listAccounts } from "@/lib/firestore/accounts";
import {
  createEvent,
  createNote,
  deleteEvent,
  deleteNote,
  isCalendarEntryId,
  MalformedCalendarEntryError,
  updateEvent,
  updateNote,
} from "@/lib/firestore/calendar";
import {
  parseTradeIds,
  validateEvent,
  validateEventEdit,
  validateNote,
  validateNoteEdit,
} from "@/lib/trading/calendar-entries";

/**
 * Calendar mutations.
 *
 * A Server Action is a public POST endpoint against the page that declares it, so every
 * one of these re-derives the owner from the session cookie rather than trusting a field
 * in the form. Nothing here takes a uid from its arguments.
 *
 * Each action returns a message on refusal rather than throwing, so the form can say what
 * was wrong without the page falling over. Each revalidates the calendar path on success,
 * which is what makes a newly created event appear on its day without any client state.
 *
 * ─── Which account a new record belongs to ─────────────────────────────────────────
 *
 * The calendar the trader is looking at, submitted as a hidden field because that choice
 * lives in the URL and a Server Action cannot see the URL. That field is a *claim*, not an
 * authority: it is checked against the accounts this uid actually owns here, and proved
 * again by reading the account in the repository. An id for someone else's account fails
 * both times. This is why neither form offers an account picker — the page's own selection
 * decides, and there is nothing for a trader to get wrong or for a forged post to exploit.
 *
 * ─── And why editing cannot change it ──────────────────────────────────────────────
 *
 * The edit actions never read an account from the form, and the types they hand the
 * repository have no field for one. A record stays on the account it was created against.
 */

const CALENDAR = "/app/calendar";

export interface CalendarFormState {
  error?: string;
}

function firstError(errors: readonly { message: string }[]): string {
  return errors[0]?.message ?? "Check the form and try again.";
}

export async function addEventAction(
  _state: CalendarFormState,
  form: FormData,
): Promise<CalendarFormState> {
  const user = await getSessionUser();
  if (!user) return { error: "Sign in to add an event." };
  const refusal = await paidAccessRefusal(user.uid);
  if (refusal) return { error: refusal };

  const accounts = await listAccounts(user.uid);
  const eventTradeIds = parseTradeIds(form.getAll("tradeIds"));

  const result = validateEvent(
    {
      accountId: form.get("accountId"),
      date: form.get("date"),
      time: form.get("time"),
      title: form.get("title"),
      category: form.get("category"),
      market: form.get("market"),
      markets: form.get("markets"),
      description: form.get("description"),
      link: form.get("link"),
    },
    accounts.map((account) => account.id),
  );

  if (!result.ok) return { error: firstError(result.errors) };

  try {
    await createEvent(user.uid, { ...result.draft, tradeIds: eventTradeIds });
  } catch (error) {
    if (error instanceof MalformedCalendarEntryError) return { error: error.message };
    console.error("[calendar] event create failed", error);
    return { error: "The event could not be saved. Try again." };
  }
  revalidatePath(CALENDAR);
  return {};
}

export async function addNoteAction(
  _state: CalendarFormState,
  form: FormData,
): Promise<CalendarFormState> {
  const user = await getSessionUser();
  if (!user) return { error: "Sign in to add a note." };
  const refusal = await paidAccessRefusal(user.uid);
  if (refusal) return { error: refusal };

  /*
   * The owned ids are read here rather than passed in: a note's account link is a
   * reference to something the trader must actually own, and the form cannot be the
   * authority on that.
   */
  const accounts = await listAccounts(user.uid);

  /*
   * The trade ids are shaped here and proved in the repository, which is the only place
   * that can read them. validateNote is given no proven ids at this layer, so it is asked
   * only about the fields this layer can actually judge.
   */
  const tradeIds = parseTradeIds(form.getAll("tradeIds"));

  /*
   * An event id arrives when the note was written from that event's panel. Like the trade
   * ids, it is shaped here and proved in the repository — the only layer that can read the
   * event and check it sits on this note's account. This layer is asked only about the
   * fields it can actually judge.
   */
  const submittedEvent = form.get("eventId");
  const eventId = isCalendarEntryId(submittedEvent) ? submittedEvent : null;

  const result = validateNote(
    { date: form.get("date"), body: form.get("body"), accountId: form.get("accountId") },
    accounts.map((account) => account.id),
  );

  if (!result.ok) return { error: firstError(result.errors) };

  try {
    await createNote(user.uid, { ...result.draft, tradeIds, eventId });
  } catch (error) {
    if (error instanceof MalformedCalendarEntryError) return { error: error.message };
    console.error("[calendar] note create failed", error);
    return { error: "The note could not be saved. Try again." };
  }
  revalidatePath(CALENDAR);
  return {};
}

export async function deleteEventAction(form: FormData): Promise<void> {
  const user = await getSessionUser();
  if (!user) return;

  const id = form.get("eventId");
  if (!isCalendarEntryId(id)) return;

  await deleteEvent(user.uid, id);
  revalidatePath(CALENDAR);
}

export async function deleteNoteAction(form: FormData): Promise<void> {
  const user = await getSessionUser();
  if (!user) return;

  const id = form.get("noteId");
  if (!isCalendarEntryId(id)) return;

  await deleteNote(user.uid, id);
  revalidatePath(CALENDAR);
}

/* ────────────────────────────────────────────────────────────────── editing ───── */

export async function editEventAction(
  _state: CalendarFormState,
  form: FormData,
): Promise<CalendarFormState> {
  const user = await getSessionUser();
  if (!user) return { error: "Sign in to edit an event." };
  const refusal = await paidAccessRefusal(user.uid);
  if (refusal) return { error: refusal };

  const id = form.get("eventId");
  if (!isCalendarEntryId(id)) return { error: "That event could not be found." };

  /* No accountId is read: an edit changes the event, never which calendar it is on. */
  const result = validateEventEdit({
    date: form.get("date"),
    time: form.get("time"),
    title: form.get("title"),
    category: form.get("category"),
    market: form.get("market"),
    markets: form.get("markets"),
    description: form.get("description"),
    link: form.get("link"),
  });

  if (!result.ok) return { error: firstError(result.errors) };

  try {
    const changed = await updateEvent(user.uid, id, {
      ...result.draft,
      tradeIds: parseTradeIds(form.getAll("tradeIds")),
    });
    if (!changed) return { error: "That event no longer exists." };
  } catch (error) {
    if (error instanceof MalformedCalendarEntryError) return { error: error.message };
    console.error("[calendar] event update failed", error);
    return { error: "The event could not be saved. Try again." };
  }

  revalidatePath(CALENDAR);
  return {};
}

export async function editNoteAction(
  _state: CalendarFormState,
  form: FormData,
): Promise<CalendarFormState> {
  const user = await getSessionUser();
  if (!user) return { error: "Sign in to edit a note." };
  const refusal = await paidAccessRefusal(user.uid);
  if (refusal) return { error: refusal };

  const id = form.get("noteId");
  if (!isCalendarEntryId(id)) return { error: "That note could not be found." };

  const tradeIds = parseTradeIds(form.getAll("tradeIds"));

  /*
   * Same rule as an event edit, and one addition: the links are proved against the note's
   * *stored* account by the repository, so an edit cannot attach another account's trade.
   */
  const result = validateNoteEdit({ date: form.get("date"), body: form.get("body") });

  if (!result.ok) return { error: firstError(result.errors) };

  try {
    const changed = await updateNote(user.uid, id, { ...result.draft, tradeIds });
    if (!changed) return { error: "That note no longer exists." };
  } catch (error) {
    if (error instanceof MalformedCalendarEntryError) return { error: error.message };
    console.error("[calendar] note update failed", error);
    return { error: "The note could not be saved. Try again." };
  }

  revalidatePath(CALENDAR);
  return {};
}
