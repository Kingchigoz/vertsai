import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

import { calendarEntryFrame, calendarGridWeeks, calendarTab, utcDay, weeksInMonth } from "../app/app/calendar/calendar-loading.ts";
import { monthOf as monthOfTradingDay } from "../lib/trading/calendar.ts";
import { computeTradingDay } from "../lib/trading/trading-day.ts";
import { parsePresence, presenceFor, serializePresence } from "../lib/presence.ts";
import { presenceTag } from "../lib/presence-identity.ts";
import { requestedCalendarAccount } from "../lib/calendar-account.ts";
import { APP_NAV, navHref } from "../lib/navigation.ts";

/*
 * Calendar shows the screen that is actually coming, from the first frame.
 *
 * A trader with no account gets the page's own "add an account" screen; one with accounts
 * gets the Calendar's own heading, tabs, weekday row and grid, with placeholders only for
 * what depends on the account (its chooser, the month controls, the month's result) and empty
 * days — never a populated-looking grid, a stats panel the page does not have, or a month's
 * numbers before the account's timezone says which month it is. Measured against the real
 * screen in Chrome at 390, 834 and 1440, and against production's own no-account screen.
 */

const ROOT = new URL("..", import.meta.url).pathname;
const src = (path: string) => readFileSync(join(ROOT, path), "utf8");

describe("what Calendar's loading boundary draws", () => {
  it("A — no account: the page's own no-account screen", () => {
    assert.equal(calendarEntryFrame(false), "no-account");
  });

  it("B — accounts: the Calendar itself", () => {
    assert.equal(calendarEntryFrame(true), "workspace");
  });

  it("C — not known: neutral, guessing neither", () => {
    assert.equal(calendarEntryFrame(null), "neutral");
  });

  it("uses only the signed-in trader's own hint", () => {
    const hintOfA = serializePresence({ tag: presenceTag("trader-a"), accounts: false, finance: null, setups: null, financeWrites: 0 });
    const frame = (sessionTag: string | null) => calendarEntryFrame(presenceFor(parsePresence(hintOfA), sessionTag).accounts);
    assert.equal(frame(presenceTag("trader-a")), "no-account");
    assert.equal(frame(presenceTag("trader-b")), "neutral");
    assert.equal(frame(null), "neutral");
  });

  it("marks the tab the address asks for, as the page does", () => {
    assert.equal(calendarTab(null), "calendar");
    assert.equal(calendarTab("calendar"), "calendar");
    assert.equal(calendarTab("stats"), "stats");
    assert.equal(calendarTab("notes"), "calendar");
  });

  it("gives the grid as many weeks as the month has, and nothing for a non-month", () => {
    assert.equal(weeksInMonth("2026-10"), 5); // starts Thursday, 31 days
    assert.equal(weeksInMonth("2026-08"), 6); // starts Saturday, 31 days
    assert.equal(weeksInMonth("2026-02"), 4); // starts Sunday, 28 days
    assert.equal(weeksInMonth("2026-13"), null);
    assert.equal(weeksInMonth("nonsense"), null);
    assert.equal(weeksInMonth(null), null);
    assert.equal(weeksInMonth("0099-05"), null, "a month the page refuses is not drawn either");
  });
});

/*
 * The page shows the month in the address, or else the month of the account's trading day: its
 * own timezone, moved a day on past an evening boundary. The loading screen knows neither, and
 * near a month's end the account may already be in the next month while the browser, the server
 * and UTC are not. Played against the page's own rule for accounts across the world's zones and
 * boundaries, at every hour around every month boundary of a year: the loading grid never draws a
 * week the page's month does not have, and draws them all whenever that is knowable.
 */
describe("Calendar's loading grid never guesses the account's month", () => {
  const ZONES = ["Etc/GMT+12", "Pacific/Honolulu", "America/New_York", "Europe/London", "Asia/Kolkata", "Asia/Tokyo", "Pacific/Kiritimati"];
  const BOUNDARIES = [0, 17 * 60, 18 * 60, 23 * 60 + 59];
  const pageMonth = (now: Date, zone: string, boundary: number) => monthOfTradingDay(computeTradingDay(now, zone, boundary))!;

  it("with a month in the address, draws exactly that month's weeks, as the page shows it", () => {
    assert.equal(calendarGridWeeks("2026-08", "2026-10-31"), 6);
    assert.equal(calendarGridWeeks("2026-02", "2026-10-31"), 4);
    assert.equal(calendarGridWeeks("2026-13", "2026-10-15"), weeksInMonth("2026-10"), "an address month the page rejects falls back like the page");
  });

  it("mid-month, every account is in the same month, so the grid is exact", () => {
    assert.equal(calendarGridWeeks(null, "2026-10-15"), 5);
    assert.equal(calendarGridWeeks(null, "2026-08-14"), 6);
  });

  it("at every hour around every month boundary, draws no week the account's month lacks", () => {
    for (let month = 0; month < 12; month++) {
      const edge = Date.UTC(2026, month + 1, 1);
      for (let hour = -72; hour <= 72; hour++) {
        const now = new Date(edge + hour * 3_600_000);
        const drawn = calendarGridWeeks(null, utcDay(now));
        let exact = true;
        for (const zone of ZONES) {
          for (const boundary of BOUNDARIES) {
            const weeks = weeksInMonth(pageMonth(now, zone, boundary))!;
            assert.ok(drawn <= weeks, `${now.toISOString()} ${zone} +${boundary}m: drew ${drawn}, page has ${weeks}`);
            if (drawn !== weeks) exact = false;
          }
        }
        if (Math.abs(hour) > 72 - 1) assert.ok(exact, `three days from a boundary every account agrees: ${now.toISOString()}`);
      }
    }
  });

  it("is the same in every browser and on the server: it depends on the instant, not the clock's zone", () => {
    assert.equal(utcDay(new Date("2026-10-31T23:30:00Z")), "2026-10-31");
    assert.equal(utcDay(new Date("2026-11-01T00:30:00+02:00")), "2026-10-31");
  });
});

describe("the Calendar loading frames", () => {
  const loading = src("app/app/calendar/loading.tsx");
  const entry = src("components/app/CalendarEntryLoading.tsx");
  const chrome = src("components/app/CalendarChrome.tsx");
  const page = src("app/app/calendar/page.tsx");
  const grid = src("components/app/CalendarMonthGrid.tsx");
  const stats = src("components/app/CalendarMonthStats.tsx");

  it("decides in the browser at the click, from the signed-in trader's hint, reading cookies only", () => {
    assert.match(entry, /const known = presenceFor\(parsePresence\(usePresenceRaw\(presence\)\), sessionTag\);/);
    assert.match(loading, /sessionTag=\{presenceTagFromSessionCookie\(store\.get\(SESSION_COOKIE\)\?\.value\)\}/);
    assert.doesNotMatch(loading, /getSessionUser|getRequestSessionUser|verifySessionCookie|firestore|presence-server/);
  });

  it("A — draws the page's own no-account screen, without the mountain", () => {
    assert.match(entry, /<CalendarNoAccount \/>/);
    assert.match(page, /<CalendarNoAccount \/>/, "the same component as the page");
    const noAccount = entry.slice(entry.indexOf('if (frame === "no-account")'), entry.indexOf("return (\n    <div data-route-loading=\"Calendar\" role=\"status\""));
    assert.doesNotMatch(noAccount, /WorkspaceBackdrop|WorkspaceMountain|WorkspaceLoadingBackdrop/);
    assert.match(loading, /workspace=\{\s*<WorkspaceLoadingBackdrop>/, "the mountain only with the Calendar itself");
  });

  it("B — draws the page's own heading, tabs and grid structure", () => {
    assert.match(chrome, /<header className=\{CALENDAR_HEADER\}>\s*<CalendarHeading \/>\s*<CalendarAccountSelect/, "the page's header");
    assert.match(entry, /<header className=\{CALENDAR_HEADER\}>\s*<CalendarHeading \/>/, "the same header");
    assert.match(entry, /<CalendarLayout tabs=\{tabs\} activeTab=\{tab\} toolbarInline=\{tab === "stats"\}/, "the page's own tabs and control row");
    assert.match(entry, /<AppPage className="flex flex-col gap-5 py-6">/);
    assert.match(page, /<AppPage className="flex flex-col gap-5 py-6">/);
    for (const shared of ["GRID_CARD", "ROW", "WEEKDAY_ROW", "WEEKDAY_CELL", "WEEK_HEADING", "DAY_CELL"]) {
      assert.match(grid, new RegExp(`export const ${shared} =`), `${shared} is the grid's own`);
      assert.match(entry, new RegExp(`\\b${shared}\\b`), `the skeleton uses ${shared}`);
    }
    assert.match(stats, /export const WEEK_BAND = /);
    assert.match(stats, /<div className=\{WEEK_BAND\}>/, "the real band uses it");
    assert.match(entry, /<div className=\{WEEK_BAND\}>/, "and so does the skeleton");
  });

  it("B — invents nothing: no day numbers, no figures, no stats panel", () => {
    const placeholder = entry.slice(entry.indexOf("function GridPlaceholder"));
    assert.match(placeholder, /<div key=\{weekday\} className=\{cn\(DAY_CELL, column < 6 && "border-r"\)\} \/>/, "empty days");
    /* Text reserved only for its width is invisible and inside an aria-hidden block: never shown, never announced. */
    const shown = entry.replace(/<span className="invisible[^"]*">[^<]*<\/span>/g, "");
    assert.doesNotMatch(shown, /tradingDay|netPnl|formatPnl|formatMoney|totals|\$\d/);
    assert.match(entry, /<div aria-hidden="true" className="motion-safe:animate-pulse flex flex-wrap items-center gap-x-3 gap-y-2">/, "the control row's reservations are hidden");
    assert.match(entry, /<div aria-hidden="true" className=\{GRID_CARD\}>/, "the grid's reservations are hidden");
    assert.doesNotMatch(entry, /22rem|Panel\b/, "no side panel the page does not have");
    assert.match(entry, /\{tab === "calendar" \? <GridPlaceholder weeks=\{weeks\} \/> : null\}/, "Stats holds nothing beneath its controls");
  });

  it("C — draws nothing when the state is not known", () => {
    assert.match(entry, /return \(\s*<div data-route-loading="Calendar" role="status" aria-live="polite">\s*<span className="sr-only">Loading Calendar…<\/span>\s*<\/div>\s*\);\s*\}/);
  });

  it("is told by the page what is true, from the read it already makes", () => {
    assert.match(page, /<PresenceStamp tag=\{presenceTag\(user\.uid\)\} accounts=\{false\} \/>\s*<CalendarNoAccount \/>/);
    assert.equal(page.match(/<PresenceStamp tag=\{presenceTag\(user\.uid\)\} accounts \/>/g)?.length, 2, "both tabs");
    assert.equal(page.match(/listAccounts\(/g)?.length, 1, "no new read");
  });
});

/*
 * Choosing Calendar in the navigation while already on Calendar for an account used to open the
 * trader's first account instead, because the link was always the bare section address. On
 * Calendar, its own link now keeps the account being viewed — read by Calendar's own rule, which
 * takes the first `account` in the address — and only the account: the month, tab and picker
 * start afresh, as entering Calendar always has. Desktop rail and phone menu draw it the same way.
 */
describe("the Calendar link in the navigation keeps the account Calendar is showing, and only that", () => {
  const calendar = APP_NAV.find((item) => item.href === "/app/calendar")!;
  const trades = APP_NAV.find((item) => item.href === "/app/trades")!;
  const accounts = [{ id: "acc-first" }, { id: "acc-x" }, { id: "acc-y" }];

  /* Next.js's search params for the page: a string, or an array when repeated. */
  const pageParams = (query: string) => {
    const params: Record<string, string | string[]> = {};
    for (const [key, value] of new URLSearchParams(query)) {
      const had = params[key];
      params[key] = had === undefined ? value : Array.isArray(had) ? [...had, value] : [had, value];
    }
    return params;
  };
  /* The account Calendar shows at an address (app/app/calendar/page.tsx). */
  const shownAt = (address: string) => {
    const requested = requestedCalendarAccount(pageParams(new URL(address, "https://vertsai.test").search).account) ?? "";
    return (accounts.find((candidate) => candidate.id === requested) ?? accounts[0]).id;
  };
  const linkFrom = (address: string, item = calendar) => {
    const url = new URL(address, "https://vertsai.test");
    return navHref(item, url.pathname, url.searchParams.getAll("account"));
  };

  it("the page reads the account by that rule", () => {
    assert.match(src("app/app/calendar/page.tsx"), /const requested = requestedCalendarAccount\(params\.account\) \?\? "";\s*const account = accounts\.find\(\(candidate\) => candidate\.id === requested\) \?\? accounts\[0\];/);
  });

  for (const address of [
    "/app/calendar?account=acc-x",
    "/app/calendar?account=acc-y&month=2025-03&tab=stats",
    "/app/calendar",
    "/app/calendar?account=",
    "/app/calendar?account=someone-elses",
    "/app/calendar?account=acc-x&account=acc-y",
    "/app/calendar?account=acc-y&account=acc-x",
    `/app/calendar?account=${encodeURIComponent("acc-x&month=2020-01")}`,
  ]) {
    it(`${address}: choosing Calendar again shows the same account`, () => {
      assert.equal(shownAt(linkFrom(address)), shownAt(address));
    });
  }

  it("on Calendar for an account: the link keeps that account", () => {
    assert.equal(linkFrom("/app/calendar?account=acc-x"), "/app/calendar?account=acc-x");
    assert.equal(linkFrom("/app/calendar/?account=acc-x"), "/app/calendar?account=acc-x");
  });

  it("bare Calendar stays bare, and so does an empty account", () => {
    assert.equal(linkFrom("/app/calendar"), "/app/calendar");
    assert.equal(linkFrom("/app/calendar?account="), "/app/calendar");
  });

  it("keeps the account only: the month, tab and picker start afresh", () => {
    assert.equal(linkFrom("/app/calendar?tab=stats&account=acc-x&month=2025-03&picker=2024"), "/app/calendar?account=acc-x");
    assert.equal(linkFrom("/app/calendar?tab=stats&month=2025-03"), "/app/calendar");
  });

  it("cannot be made to carry another parameter", () => {
    const href = linkFrom(`/app/calendar?account=${encodeURIComponent("x&month=2020-01")}`);
    const url = new URL(href, "https://vertsai.test");
    assert.equal(url.searchParams.get("month"), null);
    assert.equal(url.searchParams.get("account"), "x&month=2020-01");
  });

  it("from any other section, Calendar opens as it always did", () => {
    for (const address of ["/app/trades?account=acc-x", "/app/accounts/acc-x", "/app/finance?account=acc-x", "/app/insights?account=acc-x"]) {
      assert.equal(linkFrom(address), "/app/calendar", address);
    }
  });

  it("Trades' link is unchanged by Calendar's: bare from Calendar, and its own rule on the Trades list", () => {
    assert.equal(linkFrom("/app/calendar?account=acc-x", trades), "/app/trades");
    assert.equal(linkFrom("/app/trades?account=acc-x", trades), "/app/trades?account=acc-x");
    assert.equal(linkFrom("/app/trades?account=acc-x&account=acc-y", trades), "/app/trades", "Trades still reads a repeated account as none");
    assert.equal(linkFrom("/app/calendar?account=acc-x&account=acc-y"), "/app/calendar?account=acc-x", "Calendar still reads the first");
  });

  it("no other section's link changes on Calendar", () => {
    for (const item of APP_NAV.filter((each) => each !== calendar)) {
      assert.equal(linkFrom("/app/calendar?account=acc-x", item), item.href, item.label);
    }
  });

  it("the desktop rail and the phone menu draw every section's link by this one rule", () => {
    for (const path of ["components/layout/Sidebar.tsx", "components/layout/MobileNav.tsx"]) {
      const nav = src(path);
      assert.match(nav, /const accountParams = useSearchParams\(\)\.getAll\("account"\);/, path);
      assert.match(nav, /href=\{navHref\(item, pathname, accountParams\)\}/, path);
    }
  });
});
