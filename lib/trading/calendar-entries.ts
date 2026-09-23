import { isTradingDay } from "./trading-day.ts";
import { isMarket, type Market } from "./markets.ts";

/**
 * Two dated things a trader puts on their own calendar: an event, and a note.
 *
 * ─── Why they are one module and not two ───────────────────────────────────────────
 *
 * They are the same shape of idea — a short record the trader authors, pinned to a date,
 * optionally pointing at an account — and they are validated, stored and read the same
 * way. Splitting them would duplicate the date rule, the length rule and the ownership
 * rule three times over before either grew a field the other lacks.
 *
 * ─── What these are NOT ────────────────────────────────────────────────────────────
 *
 * A calendar note is not a trade review. Reviews already exist, they hang off a specific
 * trade, and they carry provenance about how that trade was judged. A calendar note is
 * the lighter thing a review cannot be: a line about a *day* — including a day with no
 * trades on it at all, which is exactly the day a review can never describe. Keeping the
 * two apart is deliberate; a note never edits, replaces or summarises a review.
 *
 * Nor is either of these an economic-data feed. The events here are the trader's own:
 * what they chose to mark. Ingesting a real economic calendar is a different product
 * with a different source of truth, and the model below is deliberately neutral about
 * where an event came from so that work can be added later without a migration.
 *
 * ─── Both belong to an account ─────────────────────────────────────────────────────
 *
 * The selected account is the whole context of the Calendar: its trades, its P&L, its
 * events, its notes. An event or note without an account would float across every account
 * a trader has, and a day's page would then mix one account's marked dates into another
 * account's results — the one thing the rest of this feature is built to prevent.
 *
 * So a *draft* — anything being written — carries a required accountId, while a *stored*
 * record types it as nullable. That asymmetry is deliberate and is the whole of the legacy
 * story: records written before this rule have no account, must still parse rather than
 * crash the page they appear on, and are simply not returned by account-scoped reads. The
 * type system therefore makes it impossible to write an unassigned record and impossible
 * to forget that an old one may be read.
 *
 * ─── Dates ─────────────────────────────────────────────────────────────────────────
 *
 * Both carry a plain civil date, "YYYY-MM-DD", validated by the same isTradingDay the
 * trades use. That is the join: a note on 2026-03-04 lands on the cell that trades whose
 * `tradingDay` is 2026-03-04 land on. No instant, no timezone conversion at read time —
 * converting would be the bug, because the trader picked the day they meant on the
 * calendar in front of them.
 */

/* ─────────────────────────────────────────────────────────────────── events ───── */

export const EVENT_CATEGORIES = [
  "economic",
  "earnings",
  "market",
  "personal",
  "other",
] as const;
export type EventCategory = (typeof EVENT_CATEGORIES)[number];

export const EVENT_IMPORTANCE = ["low", "medium", "high"] as const;
export type EventImportance = (typeof EVENT_IMPORTANCE)[number];

export function isEventCategory(value: unknown): value is EventCategory {
  return typeof value === "string" && (EVENT_CATEGORIES as readonly string[]).includes(value);
}

export function isEventImportance(value: unknown): value is EventImportance {
  return typeof value === "string" && (EVENT_IMPORTANCE as readonly string[]).includes(value);
}

export const EVENT_CATEGORY_LABELS: Record<EventCategory, string> = {
  economic: "Economic",
  earnings: "Earnings",
  market: "Market",
  personal: "Personal",
  other: "Other",
};

export const EVENT_IMPORTANCE_LABELS: Record<EventImportance, string> = {
  low: "Low",
  medium: "Medium",
  high: "High",
};

export interface CalendarEvent {
  id: string;
  /**
   * The account this event belongs to.
   *
   * Null only for a record written before events were account-scoped. Never null on
   * anything written since: EventDraft requires it. Such a record is readable but is not
   * returned by an account-scoped query, so it can never be attributed to the wrong
   * account by a read that guessed.
   */
  accountId: string | null;
  /** Civil date, "YYYY-MM-DD". The day the trader pinned this to. */
  date: string;
  /** Local time of day as "HH:MM", or null for an all-day event. */
  time: string | null;
  title: string;
  category: EventCategory;
  /**
   * Legacy. Events used to be ranked low, medium or high.
   *
   * Null on anything written since that was removed. It is still read so a document that
   * has one still parses, and an edit leaves it where it is — but nothing writes it and
   * nothing shows it. An event is a date a trader marked; how much it matters is what
   * their own notes and their own trades around it say, not a label chosen in advance.
   */
  importance: EventImportance | null;
  /**
   * Which asset class this event is about, from the product's own registry.
   *
   * ─── Why this is not the `markets` field below ────────────────────────────────────
   *
   * That one is free text — "SPY, NQ", "the front month", whatever the trader finds useful
   * — and it is shown, never parsed. Treating it as a taxonomy is what let a typo become a
   * filter option. This is the taxonomy: the same six MARKETS that Accounts and Trades use,
   * so the Events filter and the Trades filter cannot drift apart.
   *
   * Optional. Null on events written before the field existed, and on any event whose
   * asset class the trader did not care to state.
   */
  market: Market | null;
  /** Free text the trader types, e.g. an index or a currency. Never parsed, only shown. */
  markets: string | null;
  /**
   * Legacy. Events used to carry a free-text note of their own, before a note could name
   * the event it was written about.
   *
   * It is still read so a document written then still parses, and an edit leaves whatever
   * it holds alone — but nothing writes it, nothing shows it, and it is absent from the
   * edit shape, so no new event can acquire one. What replaced it is CalendarNote.eventId:
   * a trader's own observations are notes, with their own timestamps and their own life,
   * and Event.description is what the event *is*. Those were two ideas in one field.
   */
  notes: string | null;
  /** What this event is. Longer prose than `notes`, shown as the event's description. */
  description: string | null;
  /**
   * Trades the trader has associated with this event. Ids and nothing else.
   *
   * The same rule as a note's links, for the same reason: the trade owns its own figures,
   * and a copy kept here would be a second version of a number that gets corrected when an
   * import is re-run. Empty on every event written before the field existed.
   */
  tradeIds: string[];
  /**
   * Somewhere to read more: an http(s) address the trader saved.
   *
   * Null on anything written before the field existed, and never anything but http or
   * https — see validateLink. A stored value is opened in a new tab with the opener
   * severed, because it is a destination the product does not control.
   */
  link: string | null;
  createdAt: string;
  updatedAt: string;
}

/* ──────────────────────────────────────────────────────────────────── notes ───── */

export interface CalendarNote {
  id: string;
  /** Civil date, "YYYY-MM-DD". */
  date: string;
  body: string;
  /**
   * The account this note belongs to. Never a name — names change, ids do not.
   *
   * Null only for a legacy record, exactly as on CalendarEvent. New notes require one.
   */
  accountId: string | null;
  /**
   * The event this note was written about, if it was written about one.
   *
   * Null for a note about the day rather than about an event — which is most of them, and
   * remains the normal case. A note may only point at an event of its own account; that is
   * proved when it is written, never assumed from the fact that both ids exist.
   */
  eventId: string | null;
  /**
   * Real trade ids this note is about. A reference and nothing else.
   *
   * Deliberately not a copy of anything from the trade. A note that stored the symbol or
   * the P&L would be a second, silently diverging record of a number the trade already
   * owns — and the trade is the one that gets corrected when an import is re-run. Holding
   * only the id means a linked trade is always read as it currently is, or reported as
   * gone; it can never be shown as it was remembered.
   */
  tradeIds: string[];
  createdAt: string;
  updatedAt: string;
}

/* ─────────────────────────────────────────────────────────────── validation ───── */

export const MAX_TITLE = 120;
export const MAX_MARKETS = 80;
export const MAX_BODY = 2000;
/** Long enough for a real article URL, short enough not to be a payload. */
export const MAX_LINK = 500;
/** A note is a remark, not a report. More links than this is a different feature. */
export const MAX_TRADE_LINKS = 20;

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/u;

export function isEventTime(value: unknown): value is string {
  return typeof value === "string" && TIME.test(value);
}

/**
 * What an edit may change — everything except which account the record belongs to.
 *
 * Account is absent from this type rather than merely ignored downstream, so "an edit
 * cannot move a record between accounts" is enforced by the compiler rather than by a
 * line of code someone could later delete. A create is this plus the account, below.
 */
export interface EventEdit {
  date: string;
  time: string | null;
  title: string;
  category: EventCategory;
  market: Market | null;
  markets: string | null;
  description: string | null;
  link: string | null;
  /** Trades to associate. Proven to be this event's account's own before storing. */
  tradeIds: string[];
}

export interface EventDraft extends EventEdit {
  /** Required on every new event, and proven to belong to this trader before it is used. */
  accountId: string;
}

export interface NoteEdit {
  date: string;
  body: string;
  tradeIds: string[];
}

export interface NoteDraft extends NoteEdit {
  accountId: string;
  /**
   * The event this note is about, or null.
   *
   * Absent from NoteEdit on purpose, exactly like accountId: an edit changes what the note
   * says, never what it is about. Moving a note between events is not an edit.
   */
  eventId: string | null;
}

export type DraftFailure = { field: string; message: string };

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export interface EventInput {
  date?: unknown;
  time?: unknown;
  title?: unknown;
  category?: unknown;
  market?: unknown;
  markets?: unknown;
  description?: unknown;
  link?: unknown;
  tradeIds?: unknown;
}

/**
 * A link the product is willing to store and later hand a browser.
 *
 * ─── Why a scheme allow-list and not a pattern ─────────────────────────────────────
 *
 * Because the dangerous values are not malformed — they are well-formed URLs of the wrong
 * kind. `javascript:` and `data:` both parse; rendered into an href they execute in the
 * trader's session. So this parses the value properly and then admits exactly two schemes,
 * which is the only form of this check that cannot be talked around by a clever string.
 *
 * ─── Why a missing scheme is filled in, and only then ──────────────────────────────
 *
 * Nobody types "https://" in front of a domain when they are telling a colleague where to
 * look, and requiring it here made the field feel broken. So a value that carries no scheme
 * is retried as https — but only after it has failed to parse *as a URL at all*, which is
 * what keeps "javascript:alert(1)" out: that parses, its scheme is rejected, and it never
 * reaches the retry. Nothing with a scheme is ever re-prefixed.
 *
 * The retry additionally insists on a dotted host, so an arbitrary word does not quietly
 * become "https://word". This is the one place either rule is written: writing, reading and
 * rendering all come through here, so they cannot develop different ideas of a safe URL.
 *
 * Returns the parsed form, so what is stored is what a browser would actually navigate to
 * rather than the raw text somebody typed.
 */
export function parseLink(value: string): string | null {
  const raw = value.trim();
  if (raw === "" || raw.length > MAX_LINK) return null;

  const parsed = asWebUrl(raw);
  if (parsed) return parsed;

  /* No scheme at all — "example.com/path". Anything that had one has already been judged. */
  if (/^[a-z][a-z0-9+.-]*:/iu.test(raw)) return null;
  const prefixed = asWebUrl(`https://${raw}`);
  if (!prefixed) return null;

  /* A bare word is not an address; a dotted host is the least this can ask for. */
  return new URL(prefixed).hostname.includes(".") ? prefixed : null;
}

function asWebUrl(value: string): string | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  const href = url.toString();
  return href.length > MAX_LINK ? null : href;
}

/**
 * Everything about an event except which account it belongs to.
 *
 * @param ownedTradeIds Trade ids the caller has already proven belong to this trader *and*
 * to this event's account. Absent means the caller cannot prove it, so every link is
 * refused — the same fail-closed contract a note's links are held to.
 */
export function validateEventEdit(
  input: EventInput,
  ownedTradeIds: readonly string[] = [],
): { ok: true; draft: EventEdit } | { ok: false; errors: DraftFailure[] } {
  const errors: DraftFailure[] = [];

  const date = text(input.date);
  if (!isTradingDay(date)) errors.push({ field: "date", message: "Choose a valid date." });

  const title = text(input.title);
  if (!title) errors.push({ field: "title", message: "Give the event a name." });
  else if (title.length > MAX_TITLE) {
    errors.push({ field: "title", message: `Keep the name under ${MAX_TITLE} characters.` });
  }

  const category = input.category;
  if (!isEventCategory(category)) {
    errors.push({ field: "category", message: "Choose a category." });
  }

  /* An absent time is an all-day event, which is legitimate; a malformed one is not. */
  const rawTime = text(input.time);
  const time = rawTime ? rawTime : null;
  if (time !== null && !isEventTime(time)) {
    errors.push({ field: "time", message: "Use a 24-hour time, like 14:30." });
  }

  /* Absent is fine. Present and not one of the six is a value the product never issued. */
  const rawMarket = text(input.market);
  const market = rawMarket === "" ? null : rawMarket;
  if (market !== null && !isMarket(market)) {
    errors.push({ field: "market", message: "Choose one of the markets Vertsai records." });
  }

  const marketsText = text(input.markets);
  if (marketsText.length > MAX_MARKETS) {
    errors.push({ field: "markets", message: `Keep markets under ${MAX_MARKETS} characters.` });
  }

  const descriptionText = text(input.description);
  if (descriptionText.length > MAX_BODY) {
    errors.push({
      field: "description",
      message: `Keep the description under ${MAX_BODY} characters.`,
    });
  }

  /* Absent is fine; present and unusable is not, and is said rather than silently dropped. */
  const linkText = text(input.link);
  const link = linkText ? parseLink(linkText) : null;
  if (linkText && link === null) {
    errors.push({ field: "link", message: "Use a full http or https web address." });
  }

  const tradeIds = parseTradeIds(input.tradeIds);
  if (tradeIds.length > MAX_TRADE_LINKS) {
    errors.push({ field: "tradeIds", message: `Link at most ${MAX_TRADE_LINKS} trades.` });
  }
  if (tradeIds.some((id) => !ownedTradeIds.includes(id))) {
    errors.push({ field: "tradeIds", message: "Link only your own trades." });
  }

  if (errors.length > 0) return { ok: false, errors };

  return {
    ok: true,
    draft: {
      date,
      time,
      title: title.slice(0, MAX_TITLE),
      category: category as EventCategory,
      market: market as Market | null,
      markets: marketsText || null,
      description: descriptionText || null,
      link,
      tradeIds,
    },
  };
}

/**
 * A new event, including the account it belongs to.
 *
 * The account is checked against what the trader owns rather than trusted, for the same
 * reason a note's is: it arrives from a form, and a form is a public endpoint. An absent
 * account is refused outright — there is no unassigned event any more, and defaulting one
 * to "the first account" would be the system inventing an association nobody asked for.
 */
export function validateEvent(
  input: EventInput & { accountId?: unknown },
  /** Ids the trader actually owns. */
  ownedAccountIds: readonly string[],
  ownedTradeIds: readonly string[] = [],
): { ok: true; draft: EventDraft } | { ok: false; errors: DraftFailure[] } {
  const edit = validateEventEdit(input, ownedTradeIds);
  const errors: DraftFailure[] = edit.ok ? [] : [...edit.errors];

  const accountId = text(input.accountId);
  if (!accountId) {
    errors.push({ field: "accountId", message: "Choose the account this belongs to." });
  } else if (!ownedAccountIds.includes(accountId)) {
    errors.push({ field: "accountId", message: "Choose one of your accounts." });
  }

  if (!edit.ok || errors.length > 0) return { ok: false, errors };
  return { ok: true, draft: { ...edit.draft, accountId } };
}

export interface NoteInput {
  date?: unknown;
  body?: unknown;
  tradeIds?: unknown;
}

/**
 * Everything about a note except which account it belongs to.
 *
 * @param ownedTradeIds Trade ids the caller has already proven belong to this trader, and
 * — when the note has an account — to that same account. Absent means the caller is not in
 * a position to prove it, and any link is therefore refused rather than trusted: a pure
 * validator cannot reach the database, so it fails closed.
 */
export function validateNoteEdit(
  input: NoteInput,
  ownedTradeIds: readonly string[] = [],
): { ok: true; draft: NoteEdit } | { ok: false; errors: DraftFailure[] } {
  const errors: DraftFailure[] = [];

  const date = text(input.date);
  if (!isTradingDay(date)) errors.push({ field: "date", message: "Choose a valid date." });

  const body = text(input.body);
  if (!body) errors.push({ field: "body", message: "Write the note." });
  else if (body.length > MAX_BODY) {
    errors.push({ field: "body", message: `Keep the note under ${MAX_BODY} characters.` });
  }

  /*
   * Trade links get the same treatment, and the same reason. The difference is that a
   * trade id cannot be checked here — proving one exists means reading it — so this
   * insists the caller has already done that and passes the proof in. An id that is not
   * in that set is refused, which is what makes "link to someone else's trade by typing
   * their id" impossible rather than merely unlikely.
   */
  const tradeIds = parseTradeIds(input.tradeIds);
  if (tradeIds.length > MAX_TRADE_LINKS) {
    errors.push({ field: "tradeIds", message: `Link at most ${MAX_TRADE_LINKS} trades.` });
  }
  const unowned = tradeIds.filter((id) => !ownedTradeIds.includes(id));
  if (unowned.length > 0) {
    errors.push({ field: "tradeIds", message: "Link only your own trades." });
  }

  if (errors.length > 0) return { ok: false, errors };

  return { ok: true, draft: { date, body, tradeIds } };
}

/**
 * A new note, including the account it belongs to.
 *
 * Required, like an event's. A note is a remark about a day *of an account* — it sits
 * beside that account's P&L in the day panel — so an unassigned one has nowhere it could
 * honestly be shown.
 */
export function validateNote(
  input: NoteInput & { accountId?: unknown; eventId?: unknown },
  /** Ids the trader actually owns. A note may only point at one of these. */
  ownedAccountIds: readonly string[],
  ownedTradeIds: readonly string[] = [],
  /**
   * Event ids the caller has already proven belong to this trader *and* to this note's
   * account. Absent means no event link may be stored, for the same reason an unproven
   * trade link may not be.
   */
  ownedEventIds: readonly string[] = [],
): { ok: true; draft: NoteDraft } | { ok: false; errors: DraftFailure[] } {
  const edit = validateNoteEdit(input, ownedTradeIds);
  const errors: DraftFailure[] = edit.ok ? [] : [...edit.errors];

  const accountId = text(input.accountId);
  if (!accountId) {
    errors.push({ field: "accountId", message: "Choose the account this belongs to." });
  } else if (!ownedAccountIds.includes(accountId)) {
    errors.push({ field: "accountId", message: "Choose one of your accounts." });
  }

  const rawEvent = text(input.eventId);
  const eventId = rawEvent ? rawEvent : null;
  if (eventId !== null && !ownedEventIds.includes(eventId)) {
    errors.push({ field: "eventId", message: "Link only to an event on this account." });
  }

  if (!edit.ok || errors.length > 0) return { ok: false, errors };
  return { ok: true, draft: { ...edit.draft, accountId, eventId } };
}

/** Accepts a repeated form field, a single value, or an already-parsed array. */
export function parseTradeIds(value: unknown): string[] {
  const raw = value === null || value === undefined ? [] : Array.isArray(value) ? value : [value];
  const ids = raw
    .map((entry) => (typeof entry === "string" ? entry.trim() : ""))
    .filter((entry) => entry.length > 0);
  /* A duplicate link is the same link; collapse so the count means what it says. */
  return [...new Set(ids)];
}

/* ───────────────────────────────────────────────────────────────── grouping ───── */

/** Indexes dated records by their day, for the month grid to read. */
export function byDate<T extends { date: string }>(
  entries: readonly T[],
): Map<string, T[]> {
  const days = new Map<string, T[]>();
  for (const entry of entries) {
    if (!isTradingDay(entry.date)) continue;
    const existing = days.get(entry.date);
    if (existing) existing.push(entry);
    else days.set(entry.date, [entry]);
  }
  return days;
}

/** Events sort within a day by time, all-day first, then by title for stability. */
export function compareEvents(a: CalendarEvent, b: CalendarEvent): number {
  if (a.date !== b.date) return a.date < b.date ? -1 : 1;
  if (a.time === b.time) return a.title.localeCompare(b.title);
  if (a.time === null) return -1;
  if (b.time === null) return 1;
  return a.time < b.time ? -1 : 1;
}
