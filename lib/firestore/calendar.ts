import "server-only";
import { randomUUID } from "node:crypto";

import { getAdminDb } from "@/lib/firestore/admin";
import { getAccount } from "@/lib/firestore/accounts";
import { getTrade } from "@/lib/firestore/trades";
import { isExactInstant } from "@/lib/trading/executions";
import { isMarket } from "@/lib/trading/markets";
import { isTradingDay } from "@/lib/trading/trading-day";
import {
  MAX_BODY,
  MAX_LINK,
  MAX_MARKETS,
  MAX_TITLE,
  MAX_TRADE_LINKS,
  isEventCategory,
  isEventImportance,
  isEventTime,
  parseLink,
  validateEvent,
  validateEventEdit,
  validateNote,
  validateNoteEdit,
  type CalendarEvent,
  type CalendarNote,
  type EventDraft,
  type EventEdit,
  type NoteDraft,
  type NoteEdit,
} from "@/lib/trading/calendar-entries";

/**
 * Calendar storage: the trader's own events and notes.
 *
 * users/{uid}/calendarEvents/{id} and users/{uid}/calendarNotes/{id}, beneath the owner
 * exactly as trades, accounts and setups are. Every function takes the uid first and
 * builds its path from it, so there is no query here — correct or buggy — that can read
 * across traders, and the uid is never accepted from a request: callers take it from the
 * verified session cookie.
 *
 * ─── Why two flat collections and not a day document ───────────────────────────────
 *
 * The obvious alternative was users/{uid}/calendarDays/{YYYY-MM-DD} holding both lists.
 * It reads a single day in one get, which the day panel would like. It is wrong for
 * everything else: the Events tab pages a month at a time and would have to fetch
 * thirty-one documents to show ten events, a note moved to another date becomes a
 * read-modify-write of two documents instead of one field, and a day with nothing on it
 * still costs a document to prove it is empty.
 *
 * Flat collections with a `date` field answer both shapes with one range query, and the
 * calendar month is exactly a range. The cost is an index per collection, which is a
 * line of configuration rather than a design.
 *
 * ─── Every read is scoped to one account ───────────────────────────────────────────
 *
 * The uid decides whose records these are; the accountId decides which of that trader's
 * calendars they belong to. Both are applied in the query, never after it: filtering a
 * fetched list in the page would still have fetched another account's records, and the
 * one thing that guarantees the boundary cannot be forgotten by a caller is that no
 * function here can list entries without being told which account to list them for.
 *
 * Records written before events and notes were account-scoped carry no accountId. A
 * Firestore equality filter does not match a document whose field is missing, so those
 * records are excluded by the query itself — not hidden by a branch someone could remove,
 * and not adopted by an account that merely happened to be selected. They remain readable
 * one at a time (getEvent/getNote) so a future migration can find and assign them
 * deliberately. Nothing here guesses an account for them.
 *
 * ─── The date is a string on purpose ───────────────────────────────────────────────
 *
 * Not a Timestamp. A Timestamp is an instant, and an instant asks "in which zone?" every
 * time it is read — the question that moves a record onto the wrong day. What the trader
 * chose was a square on a calendar, so what is stored is that square: "YYYY-MM-DD",
 * lexicographically ordered, which for ISO dates is also chronological order. The same
 * key the trades carry as `tradingDay`, so the two line up without conversion.
 *
 * `createdAt`/`updatedAt` are instants, because those are genuinely moments in time and
 * nothing joins on them.
 */

export class MalformedCalendarEntryError extends Error {}

const ID = /^[A-Za-z0-9_-]{1,128}$/u;

/** A month's worth of entries is small; this is a safety valve, not pagination. */
export const MAX_ENTRIES = 500;

export function isCalendarEntryId(value: unknown): value is string {
  return typeof value === "string" && ID.test(value);
}

function assertUid(uid: string): string {
  if (!isCalendarEntryId(uid)) throw new MalformedCalendarEntryError("Unsafe identifier.");
  return uid;
}

function eventsCollection(uid: string) {
  return getAdminDb().collection("users").doc(assertUid(uid)).collection("calendarEvents");
}

function notesCollection(uid: string) {
  return getAdminDb().collection("users").doc(assertUid(uid)).collection("calendarNotes");
}

function bad(field: string): never {
  throw new MalformedCalendarEntryError(`invalid or missing field: ${field}`);
}

function readString(value: unknown, field: string): string {
  if (typeof value !== "string" || value.length === 0) bad(field);
  return value as string;
}

function readBoundedString(value: unknown, field: string, max: number): string {
  const result = readString(value, field);
  if (result.length > max) bad(field);
  return result;
}

function readOptional(value: unknown, field: string): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") bad(field);
  return value as string;
}

function readOptionalBounded(value: unknown, field: string, max: number): string | null {
  const result = readOptional(value, field);
  if (result !== null && (result.length === 0 || result.length > max)) bad(field);
  return result;
}

function readLink(value: unknown): string | null {
  const stored = readOptionalBounded(value, "link", MAX_LINK);
  if (stored === null) return null;
  const safe = parseLink(stored);
  if (safe === null) bad("link");
  return safe;
}

/** A bounded list of safe ids. Absent reads as none, which is what a legacy record has. */
function readIdList(value: unknown, field: string): string[] {
  const raw = value === undefined || value === null ? [] : value;
  if (!Array.isArray(raw)) bad(field);
  if (raw.length > MAX_TRADE_LINKS) bad(field);
  return raw.map((entry: unknown) => {
    if (!isCalendarEntryId(entry)) bad(field);
    return entry;
  });
}

function readInstant(value: unknown, field: string): string {
  if (!isExactInstant(value)) bad(field);
  return value;
}

/* ─────────────────────────────────────────────────────────────────── events ───── */

function toEvent(id: string, data: FirebaseFirestore.DocumentData | undefined): CalendarEvent {
  if (!data) bad("event");
  const date = readString(data.date, "date");
  if (!isTradingDay(date)) bad("date");

  /*
   * Absent on a legacy event, and that is not corruption — it is a record written before
   * events belonged to accounts. It parses to null so the document can still be read;
   * what it can never do is arrive in an account-scoped list, because the query excludes
   * it. A present value must still be a safe id.
   */
  const accountId = readOptional(data.accountId, "accountId");
  if (accountId !== null && !isCalendarEntryId(accountId)) bad("accountId");

  const time = readOptional(data.time, "time");
  if (time !== null && !isEventTime(time)) bad("time");

  if (!isEventCategory(data.category)) bad("category");
  /*
   * Absent on anything written since importance left the product, and that is not
   * corruption. A stored value must still be one of the three it could ever have been.
   */
  const importance =
    data.importance === undefined || data.importance === null ? null : data.importance;
  if (importance !== null && !isEventImportance(importance)) bad("importance");

  /* Absent on an event written before the field, which is not corruption. */
  const market = data.market === undefined || data.market === null ? null : data.market;
  if (market !== null && !isMarket(market)) bad("market");

  return {
    id,
    accountId,
    date,
    time,
    title: readBoundedString(data.title, "title", MAX_TITLE),
    category: data.category,
    importance,
    market,
    markets: readOptionalBounded(data.markets, "markets", MAX_MARKETS),
    /* Legacy, read so an older document still parses. Nothing writes or shows it. */
    notes: readOptionalBounded(data.notes, "notes", MAX_BODY),
    /*
     * Both absent on every event written before they existed, which is not corruption —
     * they read as null and the panel simply omits those sections. A stored link is
     * re-checked on the way out as well as in: what reaches an href has been proved to be
     * http or https on this read, not merely on the write that put it there.
     */
    description: readOptionalBounded(data.description, "description", MAX_BODY),
    link: readLink(data.link),
    tradeIds: readIdList(data.tradeIds, "tradeIds"),
    createdAt: readInstant(data.createdAt, "createdAt"),
    updatedAt: readInstant(data.updatedAt, "updatedAt"),
  };
}

/**
 * Creates an event against one of this trader's own accounts.
 *
 * The account is re-proved here by reading it, exactly as a note's is, because this is the
 * last layer before storage and the only one that can be sure. A caller that has already
 * checked loses nothing; a caller that has not cannot slip an unowned id past.
 */
export async function createEvent(uid: string, draft: EventDraft): Promise<string> {
  const accounts = await ownedAccountIds(uid, draft.accountId);
  const trades = await ownedTradeIds(uid, draft.tradeIds, draft.accountId);
  const validated = validateEvent(draft, accounts, trades);
  if (!validated.ok) throw new MalformedCalendarEntryError(validated.errors[0].message);

  const id = randomUUID();
  const now = new Date().toISOString();
  const event = validated.draft;

  await eventsCollection(uid)
    .doc(id)
    .set({
      accountId: event.accountId,
      date: event.date,
      time: event.time,
      title: event.title,
      category: event.category,
      market: event.market,
      markets: event.markets,
      description: event.description,
      link: event.link,
      tradeIds: event.tradeIds,
      createdAt: now,
      updatedAt: now,
    });

  return id;
}

/** One event, or null. */
export async function getEvent(uid: string, eventId: string): Promise<CalendarEvent | null> {
  if (!isCalendarEntryId(eventId)) throw new MalformedCalendarEntryError("Unsafe identifier.");
  const doc = await eventsCollection(uid).doc(eventId).get();
  return doc.exists ? toEvent(doc.id, doc.data()) : null;
}

/**
 * Edits an event in place, keeping its id, its createdAt, and its account.
 *
 * Same reasoning as updateNote: an edit is a change to this event, not a replacement of
 * it. Returns false when the document is gone, so an edit racing a delete reports "not
 * found" instead of recreating what someone just removed.
 *
 * ─── The account is not in the payload at all ──────────────────────────────────────
 *
 * Not "ignored if submitted" — absent from EventEdit, so there is no value here to write.
 * An event cannot be moved between accounts by editing it, and a legacy event with no
 * account is not quietly adopted by one either: update() touches only the named fields, so
 * an absent accountId stays absent until a deliberate migration assigns it.
 *
 * ─── And the stored account is what the trade links are proved against ─────────────
 *
 * Read from the document, never taken from the caller. So an edit can neither move the
 * event nor attach a trade belonging to a different account: a link that does not resolve
 * to a trade of *this event's* account is refused, whatever the form submitted. A legacy
 * event with no account keeps that, and its links are still proved to be this trader's.
 */
export async function updateEvent(
  uid: string,
  eventId: string,
  edit: EventEdit,
): Promise<boolean> {
  if (!isCalendarEntryId(eventId)) throw new MalformedCalendarEntryError("Unsafe identifier.");

  const ref = eventsCollection(uid).doc(eventId);
  const existing = await ref.get();
  if (!existing.exists) return false;

  const stored = toEvent(existing.id, existing.data());
  const trades = await ownedTradeIds(uid, edit.tradeIds, stored.accountId);
  const validated = validateEventEdit(edit, trades);
  if (!validated.ok) throw new MalformedCalendarEntryError(validated.errors[0].message);

  const event = validated.draft;
  await ref.update({
    date: event.date,
    time: event.time,
    title: event.title,
    category: event.category,
    /* `importance` is absent here too: an edit leaves a legacy ranking untouched. */
    market: event.market,
    markets: event.markets,
    /* `notes` is deliberately absent: update() leaves a legacy value where it is. */
    description: event.description,
    link: event.link,
    tradeIds: event.tradeIds,
    updatedAt: new Date().toISOString(),
  });

  return true;
}

export async function deleteEvent(uid: string, eventId: string): Promise<void> {
  if (!isCalendarEntryId(eventId)) throw new MalformedCalendarEntryError("Unsafe identifier.");
  await eventsCollection(uid).doc(eventId).delete();
}

export interface CalendarEntryPage<T> {
  entries: T[];
  truncated: boolean;
}

/** This account's events whose date falls inside an inclusive civil-date range. */
export async function listEvents(
  uid: string,
  accountId: string,
  from: string,
  to: string,
): Promise<CalendarEntryPage<CalendarEvent>> {
  if (!isCalendarEntryId(accountId)) throw new MalformedCalendarEntryError("Unsafe identifier.");
  if (!isTradingDay(from) || !isTradingDay(to) || from > to) {
    throw new MalformedCalendarEntryError("invalid date range");
  }

  const snapshot = await eventsCollection(uid)
    .where("accountId", "==", accountId)
    .where("date", ">=", from)
    .where("date", "<=", to)
    .orderBy("date", "asc")
    .limit(MAX_ENTRIES + 1)
    .get();

  return {
    entries: snapshot.docs.slice(0, MAX_ENTRIES).map((doc) => toEvent(doc.id, doc.data())),
    truncated: snapshot.docs.length > MAX_ENTRIES,
  };
}

/* ──────────────────────────────────────────────────────────────────── notes ───── */

function toNote(id: string, data: FirebaseFirestore.DocumentData | undefined): CalendarNote {
  if (!data) bad("note");
  const date = readString(data.date, "date");
  if (!isTradingDay(date)) bad("date");

  const accountId = readOptional(data.accountId, "accountId");
  if (accountId !== null && !isCalendarEntryId(accountId)) bad("accountId");

  const eventId = readOptional(data.eventId, "eventId");
  if (eventId !== null && !isCalendarEntryId(eventId)) bad("eventId");

  return {
    id,
    date,
    body: readBoundedString(data.body, "body", MAX_BODY),
    accountId,
    eventId,
    tradeIds: readIdList(data.tradeIds, "tradeIds"),
    createdAt: readInstant(data.createdAt, "createdAt"),
    updatedAt: readInstant(data.updatedAt, "updatedAt"),
  };
}

/**
 * Which of these trade ids actually belong to this trader — established by reading them.
 *
 * ─── Why every id is read, and not merely shaped ───────────────────────────────────
 *
 * The only honest answer to "is this trade theirs" is the document at users/{uid}/trades/
 * {id}. getTrade() is used rather than a raw get because it also re-checks the trade
 * against an owned account, so a malformed or orphaned document cannot be linked either.
 * Ids that do not resolve are simply absent from the result; the validator then refuses
 * them, so an unowned id can never reach storage.
 *
 * When the note names an account, a link must also belong to *that* account. Otherwise a
 * note filed under one account could carry another account's trade, and the day panel
 * would show a trade the account it is scoped to never made.
 */
async function ownedTradeIds(
  uid: string,
  tradeIds: readonly string[],
  accountId: string | null,
): Promise<string[]> {
  if (tradeIds.length === 0) return [];
  if (tradeIds.length > MAX_TRADE_LINKS) {
    throw new MalformedCalendarEntryError(`Link at most ${MAX_TRADE_LINKS} trades.`);
  }

  const owned: string[] = [];
  for (const tradeId of tradeIds) {
    if (!isCalendarEntryId(tradeId)) continue;
    let trade;
    try {
      trade = await getTrade(uid, tradeId);
    } catch {
      /* A malformed trade document is not a linkable trade. Fail closed, never throw. */
      continue;
    }
    if (!trade) continue;
    if (accountId !== null && trade.accountId !== accountId) continue;
    owned.push(trade.id);
  }

  return owned;
}

/**
 * Whether this event id is one this trader may link a note to.
 *
 * Proved by reading it under this uid — so another trader's event resolves to nothing —
 * and then by requiring it to sit on the same account as the note. Two accounts belonging
 * to the same person are still two accounts: a note filed under one may not point at an
 * event of the other, or the Calendar would show it on a day it has no business being on.
 */
async function ownedEventIds(
  uid: string,
  eventId: string | null,
  accountId: string | null,
): Promise<string[]> {
  if (eventId === null) return [];
  if (!isCalendarEntryId(eventId)) return [];

  let event;
  try {
    event = await getEvent(uid, eventId);
  } catch {
    /* A malformed event document is not something to hang a note on. Fail closed. */
    return [];
  }
  if (!event) return [];
  if (event.accountId !== accountId) return [];
  return [event.id];
}

/** The account ids this trader owns, among the one a draft names. */
async function ownedAccountIds(uid: string, accountId: string | null): Promise<string[]> {
  if (accountId === null) return [];
  const account = await getAccount(uid, accountId);
  return account ? [account.id] : [];
}

export async function createNote(uid: string, draft: NoteDraft): Promise<string> {
  const accounts = await ownedAccountIds(uid, draft.accountId);
  const trades = await ownedTradeIds(uid, draft.tradeIds, draft.accountId);
  const events = await ownedEventIds(uid, draft.eventId, draft.accountId);
  const validated = validateNote(draft, accounts, trades, events);
  if (!validated.ok) throw new MalformedCalendarEntryError(validated.errors[0].message);
  const note = validated.draft;

  const id = randomUUID();
  const now = new Date().toISOString();

  await notesCollection(uid)
    .doc(id)
    .set({
      date: note.date,
      body: note.body,
      accountId: note.accountId,
      eventId: note.eventId,
      tradeIds: note.tradeIds,
      createdAt: now,
      updatedAt: now,
    });

  return id;
}

/** One note, or null. */
export async function getNote(uid: string, noteId: string): Promise<CalendarNote | null> {
  if (!isCalendarEntryId(noteId)) throw new MalformedCalendarEntryError("Unsafe identifier.");
  const doc = await notesCollection(uid).doc(noteId).get();
  return doc.exists ? toNote(doc.id, doc.data()) : null;
}

/**
 * Edits a note in place, keeping its id, its createdAt, and its account.
 *
 * The document keeps its id and its createdAt: this is the same note, changed. A
 * delete-and-recreate would mint a new id, which anything holding a reference to this
 * note would silently lose — and would move createdAt to now, erasing when the trader
 * actually wrote it.
 *
 * The write is an update() against a document read first, so editing a note that has been
 * deleted in another tab fails as "not found" rather than quietly resurrecting it.
 *
 * ─── The stored account decides what may be linked ─────────────────────────────────
 *
 * The note's own accountId is read from the document, never taken from the caller, and is
 * what each submitted trade link is proved against. So an edit can neither move the note
 * to another account nor smuggle in a trade belonging to one: a link that does not resolve
 * to a trade of *this note's* account is refused, whatever the form said. A legacy note
 * with no account keeps that — its links are still proved to be the trader's own, which is
 * exactly the protection it had before, and no account is invented for it here.
 */
export async function updateNote(
  uid: string,
  noteId: string,
  edit: NoteEdit,
): Promise<boolean> {
  if (!isCalendarEntryId(noteId)) throw new MalformedCalendarEntryError("Unsafe identifier.");

  const ref = notesCollection(uid).doc(noteId);
  const existing = await ref.get();
  if (!existing.exists) return false;

  const stored = toNote(existing.id, existing.data());
  const trades = await ownedTradeIds(uid, edit.tradeIds, stored.accountId);
  const validated = validateNoteEdit(edit, trades);
  if (!validated.ok) throw new MalformedCalendarEntryError(validated.errors[0].message);
  const note = validated.draft;

  await ref.update({
    date: note.date,
    body: note.body,
    tradeIds: note.tradeIds,
    updatedAt: new Date().toISOString(),
  });

  return true;
}

export async function deleteNote(uid: string, noteId: string): Promise<void> {
  if (!isCalendarEntryId(noteId)) throw new MalformedCalendarEntryError("Unsafe identifier.");
  await notesCollection(uid).doc(noteId).delete();
}

/** This account's notes whose date falls inside an inclusive range, newest day first. */
export async function listNotes(
  uid: string,
  accountId: string,
  from: string,
  to: string,
): Promise<CalendarEntryPage<CalendarNote>> {
  if (!isCalendarEntryId(accountId)) throw new MalformedCalendarEntryError("Unsafe identifier.");
  if (!isTradingDay(from) || !isTradingDay(to) || from > to) {
    throw new MalformedCalendarEntryError("invalid date range");
  }

  const snapshot = await notesCollection(uid)
    .where("accountId", "==", accountId)
    .where("date", ">=", from)
    .where("date", "<=", to)
    .orderBy("date", "desc")
    .limit(MAX_ENTRIES + 1)
    .get();

  return {
    entries: snapshot.docs.slice(0, MAX_ENTRIES).map((doc) => toNote(doc.id, doc.data())),
    truncated: snapshot.docs.length > MAX_ENTRIES,
  };
}
