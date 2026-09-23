import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import {
  byDate,
  compareEvents,
  validateEvent,
  validateEventEdit,
  validateNote,
  validateNoteEdit,
  parseLink,
  type CalendarEvent,
  type EventInput,
  type NoteInput,
} from "../lib/trading/calendar-entries.ts";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

const event = (date: string, time: string | null, title: string): CalendarEvent =>
  ({ id: title, date, time, title }) as unknown as CalendarEvent;

describe("an event a trader writes", () => {
  const valid = {
    date: "2026-03-04",
    time: "14:30",
    title: "Desk review",
    category: "personal",
  };

  it("accepts a complete one and normalises its optionals to null", () => {
    const result = validateEventEdit({ ...valid, markets: "  ", description: "" });
    assert.equal(result.ok, true);
    if (!result.ok) return;

    assert.equal(result.draft.markets, null);
    assert.equal(result.draft.description, null);
    assert.equal(result.draft.time, "14:30");
  });

  /* No time is an all-day event, which is a real thing; a broken time is not. */
  it("treats an absent time as all-day and refuses a malformed one", () => {
    const allDay = validateEventEdit({ ...valid, time: "" });
    assert.equal(allDay.ok, true);
    if (allDay.ok) assert.equal(allDay.draft.time, null);

    for (const time of ["25:00", "9:30", "14:60", "noon"]) {
      const result = validateEventEdit({ ...valid, time });
      assert.equal(result.ok, false, `${time} is not a time`);
    }
  });

  it("refuses an impossible date, an empty name, and an unknown category", () => {
    assert.equal(validateEventEdit({ ...valid, date: "2026-02-30" }).ok, false);
    assert.equal(validateEventEdit({ ...valid, title: "   " }).ok, false);
    assert.equal(validateEventEdit({ ...valid, category: "macro" }).ok, false);
  });

  /*
   * ─── Importance is out of the workflow too ───────────────────────────────────────
   *
   * Events were ranked low, medium or high, and the ranking was chosen before the event
   * happened by the one person who could not yet know. It is absent from the edit shape,
   * so a submitted one has nowhere to go — and an event without one is now perfectly
   * valid, which is what the second assertion says.
   */
  it("neither asks for an importance nor accepts one", () => {
    const result = validateEventEdit({ ...valid, importance: "high" } as EventInput);
    assert.equal(result.ok, true, "an event needs no importance to be valid");
    if (result.ok) assert.equal("importance" in result.draft, false);
  });

  it("rejects overlong optional text instead of silently truncating what was submitted", () => {
    assert.equal(validateEventEdit({ ...valid, markets: "x".repeat(81) }).ok, false);
    assert.equal(validateEventEdit({ ...valid, description: "x".repeat(2001) }).ok, false);
  });

  /*
   * ─── The event's own free-text note is gone from the workflow ─────────────────────
   *
   * Events used to carry one, and it did the job CalendarNote.eventId does properly: a
   * trader's observations are notes, with their own timestamps. The field is absent from
   * the shape an event is written from, so a submitted one is not merely ignored — there
   * is nowhere for it to go.
   */
  it("has no note of its own to write", () => {
    const result = validateEventEdit({ ...valid, notes: "smuggled" } as EventInput);
    assert.equal(result.ok, true);
    if (result.ok) assert.equal("notes" in result.draft, false);
  });

  /*
   * ─── The account is what makes it this trader's calendar and not their other one ───
   *
   * An event with no account would appear on every account's calendar, beside P&L it has
   * nothing to do with. There is no "unassigned" option and no default: an absent account
   * is refused rather than filled in, because filling it in would be the system deciding
   * something the trader did not.
   */
  describe("and the account it belongs to", () => {
    const owned = ["acc-1", "acc-2"];

    it("keeps the account a new event was written against", () => {
      const result = validateEvent({ ...valid, accountId: "acc-2" }, owned);
      assert.equal(result.ok, true);
      if (result.ok) assert.equal(result.draft.accountId, "acc-2");
    });

    it("refuses an event with no account rather than choosing one", () => {
      const result = validateEvent({ ...valid }, owned);
      assert.equal(result.ok, false);
      if (!result.ok) {
        assert.equal(result.errors.some((error) => error.field === "accountId"), true);
      }
    });

    it("refuses an account the trader does not own", () => {
      assert.equal(validateEvent({ ...valid, accountId: "acc-999" }, owned).ok, false);
      assert.equal(validateEvent({ ...valid, accountId: "acc-1" }, []).ok, false);
    });

    it("keeps an optional description and a safe link", () => {
      const result = validateEvent(
        {
          ...valid,
          accountId: "acc-1",
          description: "  What this is about.  ",
          link: "https://example.test/a?b=1",
        },
        owned,
      );
      assert.equal(result.ok, true);
      if (!result.ok) return;
      assert.equal(result.draft.description, "What this is about.");
      assert.equal(result.draft.link, "https://example.test/a?b=1");
    });

    it("treats an absent description and link as absent, not as empty strings", () => {
      const result = validateEvent({ ...valid, accountId: "acc-1" }, owned);
      assert.equal(result.ok, true);
      if (!result.ok) return;
      assert.equal(result.draft.description, null);
      assert.equal(result.draft.link, null);
    });

    /*
     * ─── The link is the one field that can execute ────────────────────────────────
     *
     * javascript: and data: are well-formed URLs, so a shape check passes them and an href
     * built from one runs in the trader's own session. Only http and https are admitted,
     * and the refusal is said out loud rather than silently dropping what was typed.
     */
    it("refuses a link that is not plainly http or https", () => {
      for (const link of [
        "javascript:alert(1)",
        "JavaScript:alert(1)",
        "data:text/html;base64,PHN2Zz4=",
        "vbscript:msgbox",
        "file:///etc/passwd",
        "not a url",
        "word",
      ]) {
        assert.equal(parseLink(link), null, `${link} must not be storable`);
        assert.equal(
          validateEvent({ ...valid, accountId: "acc-1", link }, owned).ok,
          false,
          `${link} must not validate`,
        );
      }
    });

    /*
     * ─── An address typed the way people say it ──────────────────────────────────
     *
     * Nobody says "https://" out loud, and requiring it made the field feel broken. A
     * value with no scheme is retried as https — but only after failing to parse as a URL
     * at all, which is why nothing with a scheme of its own is ever re-prefixed.
     */
    it("fills in a missing scheme rather than refusing the address", () => {
      const cases: [string, string][] = [
        ["google.com", "https://google.com/"],
        ["www.google.com", "https://www.google.com/"],
        ["finance.yahoo.test/calendar", "https://finance.yahoo.test/calendar"],
        ["example.test/a?b=1#c", "https://example.test/a?b=1#c"],
      ];
      for (const [typed, stored] of cases) {
        assert.equal(parseLink(typed), stored, typed);
      }
    });

    it("leaves a scheme that is already there alone", () => {
      assert.equal(parseLink("https://google.com"), "https://google.com/");
      assert.equal(parseLink("http://google.com"), "http://google.com/");
      assert.doesNotMatch(parseLink("http://google.com") ?? "", /https:\/\/http/u);
    });

    it("treats a blank link as no link at all", () => {
      const result = validateEvent({ ...valid, accountId: "acc-1", link: "   " }, owned);
      assert.equal(result.ok, true);
      if (result.ok) assert.equal(result.draft.link, null);
    });

    it("refuses a description or a link longer than the model allows", () => {
      const base = { ...valid, accountId: "acc-1" };
      assert.equal(validateEvent({ ...base, description: "x".repeat(2001) }, owned).ok, false);
      assert.equal(
        validateEvent({ ...base, link: `https://example.test/${"x".repeat(500)}` }, owned).ok,
        false,
      );
    });

    /*
     * The edit input has no account field, so the compiler already refuses one — the cast
     * is what a forged post would be: a field the form never renders, arriving anyway. It
     * is dropped rather than honoured.
     */
    it("has no account to change when an event is edited", () => {
      const result = validateEventEdit({ ...valid, accountId: "acc-2" } as EventInput);
      assert.equal(result.ok, true);
      if (result.ok) {
        assert.equal("accountId" in result.draft, false);
      }
    });
  });
});

describe("a note a trader writes", () => {
  const owned = ["acc-1", "acc-2"];

  it("keeps the account a new note was written against", () => {
    const result = validateNote(
      { date: "2026-03-04", body: "Stayed out.", accountId: "acc-1" },
      owned,
    );
    assert.equal(result.ok, true);
    if (result.ok) assert.equal(result.draft.accountId, "acc-1");
  });

  /*
   * "No account" used to be offered and is now refused. A note sits beside one account's
   * day in the Calendar; one belonging to no account has nowhere it could honestly appear.
   */
  it("refuses a note with no account rather than storing an unassigned one", () => {
    const result = validateNote({ date: "2026-03-04", body: "Stayed out." }, owned);
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.equal(result.errors.some((error) => error.field === "accountId"), true);
    }
  });

  it("has no account to change when a note is edited", () => {
    const result = validateNoteEdit({
      date: "2026-03-04",
      body: "Edited.",
      accountId: "acc-2",
    } as NoteInput);
    assert.equal(result.ok, true);
    if (result.ok) assert.equal("accountId" in result.draft, false);
  });

  /*
   * The account id arrives from a form, and a form is a public endpoint. An id the
   * trader does not own must never be stored, or it would later be rendered as theirs.
   */
  it("refuses an account the trader does not own", () => {
    const mine = validateNote(
      { date: "2026-03-04", body: "Good discipline.", accountId: "acc-2" },
      owned,
    );
    assert.equal(mine.ok, true);

    const theirs = validateNote(
      { date: "2026-03-04", body: "Good discipline.", accountId: "acc-999" },
      owned,
    );
    assert.equal(theirs.ok, false);
  });

  it("refuses an empty body and an impossible date", () => {
    const account = { accountId: "acc-1" };
    assert.equal(validateNote({ ...account, date: "2026-03-04", body: "  " }, owned).ok, false);
    assert.equal(validateNote({ ...account, date: "nope", body: "Something." }, owned).ok, false);
  });
});

describe("arranging entries on days", () => {
  it("indexes by date and drops anything not dated", () => {
    const days = byDate([
      { date: "2026-03-04", id: "a" },
      { date: "2026-03-04", id: "b" },
      { date: "bad", id: "c" },
    ]);

    assert.equal(days.get("2026-03-04")?.length, 2);
    assert.equal(days.has("bad"), false);
  });

  it("puts all-day events first, then orders a day by the clock", () => {
    const sorted = [
      event("2026-03-04", "14:30", "Close"),
      event("2026-03-04", null, "Holiday"),
      event("2026-03-04", "08:30", "Open"),
    ].sort(compareEvents);

    assert.deepEqual(sorted.map((e) => e.title), ["Holiday", "Open", "Close"]);
  });
});

describe("Calendar route wiring", () => {
  const page = read("app/app/calendar/page.tsx");
  const events = read("components/app/CalendarEventsTab.tsx");

  /*
   * A day used to be a link that selected itself. Nothing reads that selection any more,
   * so the cell is a plain block: no href, no focus, no hover, no selected ring. What is
   * asserted here is the absence of the control, not the absence of the marks inside it.
   */
  it("draws a day as a block rather than as a control", () => {
    const grid = read("components/app/CalendarMonthGrid.tsx");
    assert.doesNotMatch(grid, /hrefFor/u);
    assert.doesNotMatch(grid, /<Link/u);
    assert.doesNotMatch(grid, /ring-accent|aria-current="date"/u);
    assert.doesNotMatch(grid, /hover:bg-surface\b/u);
    assert.doesNotMatch(page, /hrefFor=/u);
  });

  it("keeps the marks that report real state inside the cell", () => {
    const grid = read("components/app/CalendarMonthGrid.tsx");
    assert.match(grid, /cell\.tradingDay === today/u, "today is still lettered differently");
    assert.match(grid, /No trades/u);
    assert.match(grid, /calendar-note/u);
  });

  it("does not aggregate or present partial Trade pages as complete money", () => {
    assert.match(page, /tradeReads\.month\.status === "complete"/u);
    assert.match(page, /tradeDataAvailable = financials\.monthAvailable/u);
    assert.match(page, /Partial financial results are hidden\./u);
    assert.match(page, /month aggregation unavailable/u);
  });

  it("reads month Trades for the Notes picker and keeps the selected day across tabs", () => {
    assert.match(page, /tab === "notes"[\s\S]*?readMonthTrades/u);
    assert.match(page, /if \(merged\.day\) query\.set\("day", merged\.day\)/u);
  });

  it("keeps optional Event markets populated when an Event is edited", () => {
    assert.match(events, /name="markets"[\s\S]*defaultValue=\{event\?\.markets \?\? ""\}/u);
  });

  /*
   * ─── The account boundary, as the page actually wires it ─────────────────────────
   *
   * The repository cannot be asked for entries without an account, so the page cannot
   * forget to scope them. What it *could* do is pass the wrong thing, or a form could
   * grow an account control again, and neither would fail a repository test. These read
   * the shipped source for the two mistakes that would reopen the hole.
   */
  it("reads Events and Notes for the selected account, not for the trader", () => {
    assert.match(page, /listEvents\(user\.uid, account\.id, bounds\.from, bounds\.to\)/u);
    assert.match(page, /listNotes\(user\.uid, account\.id, bounds\.from, bounds\.to\)/u);
  });

  it("hands both tabs the selected account so new entries are written against it", () => {
    assert.match(page, /<CalendarEventsTab[\s\S]*?accountId=\{account\.id\}/u);
    assert.match(page, /<CalendarNotesTab[\s\S]*?accountId=\{account\.id\}/u);
  });

  /*
   * A <select name="accountId"> in either form would let a trader file an entry against an
   * account they are not looking at. The account is the page's, carried hidden and proved
   * on the server; these forms must offer no way to choose another.
   */
  /*
   * ─── A resolved product decision, pinned ─────────────────────────────────────────
   *
   * Event Details shows the notes about this event *from the month on screen*. The reading
   * is deliberately month-bounded, so this asserts the filter is taken from the month's own
   * account-scoped list — the shape that would have to change to widen it, and therefore
   * the thing to fail if someone widens it by accident.
   */
  it("reads an event's notes from the displayed month, not from every month", () => {
    assert.match(page, /notes\.filter\(\(note\) => note\.eventId === selectedEvent\.id\)/u);
    assert.match(page, /listNotes\(user\.uid, account\.id, bounds\.from, bounds\.to\)/u);
    assert.doesNotMatch(page, /listNotesForEvent|notesByEvent|eventId.*==.*where/u);
  });

  /*
   * ─── The month rail, as the page wires it ────────────────────────────────────────
   *
   * Three things could go wrong here without any domain test noticing: the rail summing a
   * different account's month, edge dates consuming the month's protected paging budget,
   * and a partial read being presented as a real total.
   */
  it("builds the month rail from separate account-scoped month and edge reads", () => {
    assert.match(page, /readCalendarTrades\(user\.uid, account\.id, tradeRanges\)/u);
    assert.match(page, /const financials = buildCalendarFinancials\(month, tradeReads\)/u);
    assert.match(page, /weeks=\{financials\.weeks\}/u);
    assert.match(page, /totals=\{totals\}/u);
    assert.match(page, /currency=\{account\.currency\}/u);
  });

  it("separates month availability from each weekly row's completeness", () => {
    assert.match(page, /monthAvailable=\{tradeDataAvailable\}/u);
    assert.match(page, /weekAvailability=\{financials\.weekAvailability\}/u);
  });

  /* The grid shows this month's days; the read is wider so the weeks can be whole. */
  it("keeps a neighbouring month's money out of the calendar cells", () => {
    const monthGrid = read("components/app/CalendarMonthGrid.tsx");
    assert.match(monthGrid, /cell\.inMonth \? days\.get\(cell\.tradingDay\) : undefined/u);
  });

  /*
   * ─── What the Event form asks for, and in what order ─────────────────────────────
   *
   * Description and link describe the event, so they sit with its name rather than behind
   * a disclosure at the foot of the form. And the form no longer offers the event a note
   * of its own: that idea is CalendarNote.eventId now, which is a different thing with its
   * own timestamps — these assert the two have not quietly merged back together.
   */
  it("asks for the description and the link directly after the event name", () => {
    /* The event's own fields — the file also holds a note form with a date of its own. */
    const fields = events.slice(events.indexOf("function EventFields("));
    const at = (name: string) => fields.indexOf(`name="${name}"`);

    assert.ok(at("title") > 0, "the form asks for a name");
    assert.ok(at("description") > at("title"), "description follows the name");
    assert.ok(at("link") > at("description"), "the link follows the description");
    assert.ok(at("date") > at("link"), "and the date comes after both");
  });

  it("no longer folds the description and link behind a disclosure", () => {
    assert.doesNotMatch(events, /More about this event/u);
    assert.doesNotMatch(events, /<details/u);
  });

  it("offers the event no free-text note of its own, in either form", () => {
    assert.doesNotMatch(events, /name="notes"/u);
    assert.doesNotMatch(events, /event\.notes/u);
  });

  /* Importance is gone from the form, the table, the panel and the month summary. */
  it("presents no importance anywhere in the Events tab", () => {
    assert.doesNotMatch(events, /name="importance"/u);
    assert.doesNotMatch(events, /EVENT_IMPORTANCE|ImpactBadge|IMPORTANCE_COLOR/u);
    assert.doesNotMatch(events, />Impact</u);
    assert.doesNotMatch(events, /High impact|Medium impact|Low impact/u);
  });

  it("summarises the month by how many events it holds and nothing else", () => {
    const summary = events.slice(events.indexOf("function MonthSummary("));
    assert.match(summary, /This month&rsquo;s events/u);
    assert.match(summary, /\{monthLabel\}/u);
    assert.match(summary, /\{events\.length\}/u);
    assert.doesNotMatch(summary.slice(0, summary.indexOf("function ")), /importance/u);
  });

  /* My notes stays what it is: CalendarNote records that name this event. */
  it("keeps My notes on the note records rather than the removed field", () => {
    assert.match(events, /My notes \(\$\{notes\.length\}\)/u);
    assert.match(events, /addNoteAction/u);
    assert.match(events, /name="eventId"/u);
    assert.match(page, /note\.eventId === selectedEvent\.id/u);
  });

  it("builds the market filter from the registry, never from what a trader typed", () => {
    assert.match(events, /MARKETS\.map\(\(id\) => \(\{ value: id, label: MARKET_SPECS\[id\]\.label \}\)\)/u);
    assert.match(events, /event\.market !== market/u);
    assert.doesNotMatch(events, /splitMarkets/u);
  });

  it("offers no account chooser in any form", () => {
    const notes = read("components/app/CalendarNotesTab.tsx");

    for (const source of [events, notes]) {
      /*
       * Every accountId field is a hidden one the page fills — there may be several forms
       * in a file, and what matters is that none of them lets a trader pick an account.
       */
      const fields = (source.match(/name="accountId"/gu) ?? []).length;
      const hidden = (
        source.match(/<input type="hidden" name="accountId" value=\{accountId\} \/>/gu) ?? []
      ).length;

      assert.ok(fields > 0, "the account must be carried");
      assert.equal(hidden, fields, "every accountId field is the hidden one");
      assert.doesNotMatch(source, /<select[^>]*name="accountId"/u);
    }
  });
});

/*
 * ─── The rule that matters most about this feature ─────────────────────────────────
 *
 * The Calendar was built from screenshots full of invented trading history. None of it may
 * reach the product. This reads the shipped source and asserts the reference data is not
 * in it — a test that would fail the moment someone pasted the mockup's numbers in to make
 * a screen look populated.
 */
describe("no reference data reached the product", () => {
  const sources = [
    "lib/trading/calendar.ts",
    "lib/trading/calendar-entries.ts",
    "lib/firestore/calendar.ts",
    "lib/firestore/calendar-month.ts",
    "app/app/calendar/page.tsx",
    "app/app/calendar/actions.ts",
    "components/app/CalendarMonthGrid.tsx",
    "components/app/CalendarMonthStats.tsx",
    "components/app/CalendarChrome.tsx",
    "components/app/CalendarEventsTab.tsx",
    "components/app/CalendarNotesTab.tsx",
    "components/app/CalendarAccountSelect.tsx",
    "components/app/CalendarMonthPicker.tsx",
    "components/app/ConfirmDelete.tsx",
  ].map((path) => ({ path, source: read(path) }));

  /* Account names, tickers and event names lifted straight from the mockups. */
  const forbidden = [
    "Trade The Pool",
    "MAX5031907",
    "Prop Firm",
    "FOMC",
    "NFP",
    "Non-Farm",
    "Jobless Claims",
    "NVDA",
    "TSLA",
    "Memorial Day",
    "ISM ",
    "CPI Data",
    "Retail Sales",
  ];

  for (const { path, source } of sources) {
    it(`${path} contains no invented trading data`, () => {
      for (const needle of forbidden) {
        assert.equal(
          source.includes(needle),
          false,
          `${path} must not contain reference data: ${needle}`,
        );
      }

      /* The mockups' money. A literal P&L in a component is fabricated by definition. */
      assert.doesNotMatch(
        source.replace(/^\s*\*.*$/gmu, ""),
        /[+-]\$\d/u,
        `${path} must not hardcode a P&L figure`,
      );
    });
  }

  it("ships no seed, fixture or demo data alongside the feature", () => {
    for (const { path, source } of sources) {
      for (const needle of ["SEED", "FIXTURE", "demoTrades", "sampleEvents", "mockNotes"]) {
        assert.equal(source.includes(needle), false, `${path} must not ship ${needle}`);
      }
    }
  });
});
