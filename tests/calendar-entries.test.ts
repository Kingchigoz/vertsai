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

  /*
   * A day used to be a link that selected itself. Nothing reads that selection any more,
   * so the cell is a plain block: no href, no focus, no hover, no selected ring. What is
   * asserted here is the absence of the control, not the absence of the marks inside it.
   */
  it("draws a day as a block rather than as a control", () => {
    const grid = read("components/app/CalendarMonthGrid.tsx");
    assert.doesNotMatch(grid, /hrefFor/u);
    assert.doesNotMatch(grid, /<Link/u);
    assert.doesNotMatch(grid, /aria-current="date"/u);
    /* The one accent outline is the marker another surface asks for (lib/calendar-focus), never a selected cell. */
    assert.ok((grid.match(/ring-accent/gu) ?? []).length === 1 && /focused\.has\(cell\.tradingDay\) && cell\.inMonth && "ring-accent/u.test(grid));
    assert.doesNotMatch(grid, /hover:bg-surface\b/u);
    assert.doesNotMatch(page, /hrefFor=/u);
  });

  it("steps between months without a Today button and without jumping to the top", () => {
    const toolbar = read("components/app/CalendarToolbar.tsx");
    const picker = read("components/app/CalendarMonthPicker.tsx");
    assert.doesNotMatch(toolbar, /todayHref|>\s*Today\s*</u);
    assert.doesNotMatch(page, /todayHref/u);
    /* Previous, next, both year arrows and all twelve months keep the page where it was. (`<Link\s`: LinkPendingIcon is not a link.) */
    assert.equal(toolbar.match(/<Link\s/gu)?.length, 2);
    assert.equal(toolbar.match(/scroll=\{false\}/gu)?.length, 2);
    assert.equal(picker.match(/<Link\s/gu)?.length, 3);
    assert.equal(picker.match(/scroll=\{false\}/gu)?.length, 3);
  });

  it("keeps the marks that report real state inside the cell", () => {
    const grid = read("components/app/CalendarMonthGrid.tsx");
    assert.match(grid, /cell\.tradingDay === today/u, "today is still lettered differently");
    assert.match(grid, /No trades/u);
  });

  it("does not aggregate or present partial Trade pages as complete money", () => {
    assert.match(page, /tradeDataAvailable = financials\.monthAvailable/u);
    assert.match(page, /Partial financial results are hidden\./u);
    assert.match(page, /month aggregation unavailable/u);
  });

  /*
   * ─── Events and Notes are no longer part of the Calendar ─────────────────────────
   *
   * Their stored records, repository and actions stay exactly as they are; the page just
   * no longer reads or shows them, and an old ?tab=events or ?tab=notes link lands on the
   * Calendar because only calendar and stats are tabs.
   */
  it("offers exactly two tabs, Calendar and Stats", () => {
    assert.match(page, /const TABS = \["calendar", "stats"\] as const;/u);
    assert.match(page, /\{ id: "calendar", label: "Calendar" \}/u);
    assert.match(page, /\{ id: "stats", label: "Stats" \}/u);
    assert.match(page, /: "calendar";/u, "anything else, events and notes included, is the calendar");
  });

  it("neither reads nor shows Events and Notes", () => {
    assert.doesNotMatch(page, /listEvents|listNotes|CalendarEventsTab|CalendarNotesTab/u);
    const grid = read("components/app/CalendarMonthGrid.tsx");
    assert.doesNotMatch(grid, /CalendarEvent|CalendarNote|calendar-note|dayEvents|dayNotes/u);
  });

  it("leaves the Events and Notes data layer in place", () => {
    assert.match(read("lib/firestore/calendar.ts"), /export async function listEvents/u);
    assert.match(read("lib/firestore/calendar.ts"), /export async function listNotes/u);
    assert.match(read("app/app/calendar/actions.ts"), /addNoteAction|createEventAction|"use server"/u);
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
    // Since the redesign (2026-10-14) a week counts this month's days only, summed from the
    // month's own days in CalendarMonth, so the weeks add up to the month.
    assert.match(page, /monthNetMinor=\{totals\.netPnlMinor\}/u);
    assert.match(page, /currency=\{account\.currency\}/u);
    const month = read("components/app/CalendarMonth.tsx");
    assert.match(month, /const traded = week\.filter\(\(k\) => inMonth\(k\) && days\[k\]\);/u);
  });

  it("separates month availability from each weekly row's completeness", () => {
    assert.match(page, /available=\{tradeDataAvailable\}/u);
    // A month that could not be read completely shows no figures at all, days or weeks.
    const month = read("components/app/CalendarMonth.tsx");
    assert.match(month, /const day = available \? days\[key\] : undefined;/u);
    assert.match(month, /\{!available \? null : traded\.length \?/u);
  });

  /*
   * ─── One calendar, with each week's result in its own row ───────────────────────
   *
   * The month's figure is a reading beside the month control, not a stats card, and each
   * week's result is the last cell of that week's own row: the eighth column from xl, a band
   * directly beneath its days below. Never a separate list, never a link, never the dates.
   */
  it("shows the month as a P&L reading, leaving trade counts and ratios to Stats", () => {
    const month = read("components/app/CalendarMonth.tsx");
    assert.match(month, /Month P&amp;L/u);
    assert.doesNotMatch(month, /Month stats|Total trades|Win rate|Profit factor|winRate|profitFactor/u);
    assert.doesNotMatch(page, /<CalendarMonthStats|rail=\{|weekRows=/u);
  });

  it("puts each week's result inside its own calendar row, matched by the row's first day", () => {
    const grid = read("components/app/CalendarMonthGrid.tsx");
    assert.match(grid, /new Map\(weekSummaries\.map\(\(week, index\) => \[week\.from,/u);
    assert.match(grid, /const summary = summaryOf\.get\(week\[0\]\.tradingDay\);/u);
    assert.match(grid, /\{summary \? <CalendarWeekSummary week=\{summary\.week\}/u);
    assert.match(grid, /xl:grid-cols-\[repeat\(7,minmax\(0,1fr\)\)_minmax\(8\.5rem,0\.8fr\)\]/u);
    /* Seven columns at every width: no sideways scroller around the month any more. */
    assert.doesNotMatch(grid, /overflow-x-auto|min-w-\[42rem\]/u);
  });

  it("keeps a week's result a plain reading: no dates repeated, no link, no chevron", () => {
    const rail = read("components/app/CalendarMonthStats.tsx");
    assert.doesNotMatch(rail, /range\(|week\.to\b|DateTimeFormat/u);
    assert.doesNotMatch(rail, /<Link|href=|Chevron|hover:|tabIndex|onClick/u);
    assert.match(rail, /col-span-7/u, "a band beneath its own days below xl");
    assert.match(rail, /xl:col-span-1/u, "the row's eighth column from xl");
  });

  it("hides a phone-width day's figure from sight only, never from the text", () => {
    const grid = read("components/app/CalendarMonthGrid.tsx");
    assert.match(grid, /max-sm:sr-only/u);
    assert.match(grid, /text-\[clamp\(0\.6875rem,15cqi,0\.9375rem\)\]/u, "a figure shrinks to its cell rather than being clipped");
  });

  it("ends the calendar at its last week, with no legend beneath it", () => {
    const grid = read("components/app/CalendarMonthGrid.tsx");
    assert.doesNotMatch(grid, /Legend|Profitable day|Losing day/u);
    assert.match(grid, /\[&>:last-child>\*\]:border-b-0/u, "the card's own border is the bottom edge");
  });

  it("prints profit, loss and today in daylight tones that read as text, as Finance's gains do", () => {
    const layout = read("components/app/CalendarLayout.tsx");
    assert.match(layout, /\[--calendar-emerald:var\(--color-accent\)\] \[\[data-theme=light\]_&\]:\[--calendar-emerald:color-mix\(in_oklab,var\(--color-accent-deep\)_65%,var\(--color-text\)\)\]/u);
    assert.match(layout, /\[--calendar-loss:var\(--color-error\)\] \[\[data-theme=light\]_&\]:\[--calendar-loss:color-mix\(in_oklab,var\(--color-error\)_80%,var\(--color-text\)\)\]/u);
    for (const path of ["components/app/CalendarMonthGrid.tsx", "components/app/CalendarMonthStats.tsx"]) {
      const source = read(path);
      assert.match(source, /"profit"[^\n]*text-\(--calendar-emerald\)/u, path);
      assert.match(source, /"loss"[^\n]*text-\(--calendar-loss\)/u, path);
      assert.doesNotMatch(source, /"text-accent"|"text-error"/u, path);
    }
    assert.match(read("components/app/CalendarMonthGrid.tsx"), /cell\.tradingDay === today\s*\? "font-semibold text-\(--calendar-emerald\)"/u);
  });

  it("lays Calendar out without the old side rail or its row-alignment mode", () => {
    const layout = read("components/app/CalendarLayout.tsx");
    assert.doesNotMatch(layout, /rail|weekRows|subgrid|--calendar-tracks/u);
    assert.match(layout, /--calendar-wide/u, "Stats and the day rows still scale from it");
  });

  /* The grid shows this month's days; the read is wider so the weeks can be whole. */
  it("keeps a neighbouring month's money out of the calendar cells", () => {
    const monthGrid = read("components/app/CalendarMonthGrid.tsx");
    assert.match(monthGrid, /cell\.inMonth \? days\.get\(cell\.tradingDay\) : undefined/u);
  });

  /*
   * ─── Stats, as the page wires it ─────────────────────────────────────────────────
   *
   * Redesign E: three account-scoped reads, in parallel: the month on show, the month it is set
   * against (the one before unless the trader picks another), and the traded span for how far
   * back the choices go; the setup names only when needed. A month not read completely is held
   * back, so its figures are withheld rather than shown partial.
   */
  it("reads Stats from the two months and the traded span, once each", () => {
    assert.match(page, /readMonthTrades\(user\.uid, account\.id, bounds\.from, bounds\.to\)/u);
    assert.match(page, /readMonthTrades\(user\.uid, account\.id, againstBounds\.from, againstBounds\.to\)/u);
    assert.match(page, /readAccountTradedSpan\(user\.uid, account\.id\)/u);
    assert.match(page, /read\.some\(\(t\) => t\.setup\)\s*\?\s*new Map/u, "setup names only when a trade is filed under one");
    const stats = read("components/app/CalendarFaceOff.tsx");
    assert.doesNotMatch(stats, /@\/lib\/firestore/u, "no panel reads for itself");
  });

  it("sets the month only against an earlier month inside the window", () => {
    assert.match(page, /requestedAgainst < month && requestedAgainst >= shiftMonth\(month, -STATS_WINDOW\)/u);
    assert.match(page, /: previousMonth;/u, "the month before by default");
  });

  it("withholds a month that was not read completely", () => {
    assert.match(page, /if \(r\.status !== "complete"\) \{\s*return \{ name, year, held: true, count: 0, netMinor: null/u);
    const stats = read("components/app/CalendarFaceOff.tsx");
    assert.match(stats, /\) : held \? \(|held \? \(/u);
    assert.match(stats, /could not all be read/u);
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
    "components/app/CalendarStats.tsx",
    "components/app/CalendarFaceOff.tsx",
    "lib/trading/calendar-stats.ts",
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
