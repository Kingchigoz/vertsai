import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

import { newTradeHref, tradesEntryFrame } from "../app/app/trades/trades-loading.ts";
import { APP_NAV, navHref } from "../lib/navigation.ts";
import { requestedTradesAccount } from "../lib/trades-account.ts";
import { parsePresence, presenceFor, serializePresence } from "../lib/presence.ts";
import { presenceTag } from "../lib/presence-identity.ts";

/*
 * Trades shows the screen that is actually coming, from the first frame — and never a trade
 * row before the trades are read.
 *
 * The page's header is the same whatever the trader has, so every Trades frame starts with
 * it, in place. A trader known to have no account then gets the page's own "no accounts yet"
 * block; one known to have accounts gets the header's two actions and nothing below, because
 * the filters (which list the trader's accounts, and size to them) and the trades — or the
 * first-trade prompt — are only known once read. Measured against the real screen in Chrome
 * at 390, 834 and 1440, and against production's own no-account screen.
 */

const ROOT = new URL("..", import.meta.url).pathname;
const src = (path: string) => readFileSync(join(ROOT, path), "utf8");

describe("what Trades' loading boundary draws (tradesEntryFrame)", () => {
  it("A — no account: the no-account frame", () => {
    assert.equal(tradesEntryFrame({ accounts: false, pathname: "/app/trades" }), "no-account");
  });

  it("B — accounts: the workspace frame", () => {
    assert.equal(tradesEntryFrame({ accounts: true, pathname: "/app/trades" }), "workspace");
    assert.equal(tradesEntryFrame({ accounts: true, pathname: "/app/trades/" }), "workspace");
  });

  it("C — not known: neutral", () => {
    assert.equal(tradesEntryFrame({ accounts: null, pathname: "/app/trades" }), "neutral");
  });

  it("leaves a trade, its edit form and the importer as they were, whatever the hint", () => {
    for (const pathname of ["/app/trades/abc123", "/app/trades/abc123/edit", "/app/trades/import"]) {
      for (const accounts of [true, false, null]) assert.equal(tradesEntryFrame({ accounts, pathname }), "other", `${pathname} ${accounts}`);
    }
  });

  it("uses only the signed-in trader's own hint", () => {
    const hintOfA = serializePresence({ tag: presenceTag("trader-a"), accounts: false, finance: null, setups: null, financeWrites: 0 });
    const frame = (sessionTag: string | null) => tradesEntryFrame({ accounts: presenceFor(parsePresence(hintOfA), sessionTag).accounts, pathname: "/app/trades" });
    assert.equal(frame(presenceTag("trader-a")), "no-account");
    assert.equal(frame(presenceTag("trader-b")), "neutral");
    assert.equal(frame(null), "neutral");
  });
});

/*
 * Add trade, clicked while a filtered Trades list is still loading, used to open New Trade with
 * no account in the address, so New Trade chose the trader's first account instead of the one
 * the list was filtered to. Played through New Trade's own choice (the requested account when it
 * is one of the trader's active accounts, else the first): the loading screen's Add trade and the
 * finished page's choose the same account for every filter an address can carry.
 */
describe("Add trade keeps the account the Trades list is filtered to, before and after it loads", () => {
  const accounts = [
    { id: "acc-first", status: "active" },
    { id: "acc-filtered", status: "active" },
    { id: "acc-archived", status: "archived" },
  ];
  /* The list's own check (app/app/trades/page.tsx): an account filter is kept only if it is the trader's. */
  const listFilter = (requested: string | null) => (accounts.some((account) => account.id === requested) ? requested : "");
  /* New Trade's own choice (app/app/trades/new/page.tsx), from the address it is opened at. */
  const newTradeChooses = (href: string) => {
    const requested = new URL(href, "https://vertsai.test").searchParams.get("account") ?? "";
    const active = accounts.filter((account) => account.status === "active");
    return (active.find((account) => account.id === requested) ?? active[0]).id;
  };

  it("New Trade still chooses that way", () => {
    const newTrade = src("app/app/trades/new/page.tsx");
    assert.match(newTrade, /\(account\) => account\.status === "active",/);
    assert.match(newTrade, /const preselected = accounts\.find\(\(account\) => account\.id === requested\) \?\? accounts\[0\];/);
  });

  /*
   * From the address itself, as each side receives it: the list's page gets Next.js's search params
   * (a string, or an array when repeated); its loading screen reads URLSearchParams.getAll.
   */
  const pageParams = (query: string) => {
    const params: Record<string, string | string[]> = {};
    for (const [key, value] of new URLSearchParams(query)) {
      const had = params[key];
      params[key] = had === undefined ? value : Array.isArray(had) ? [...had, value] : [had, value];
    }
    return params;
  };
  /* The list's page: the requested account, kept only if it is the trader's (app/app/trades/page.tsx). */
  const pageAddTrade = (query: string) => newTradeHref(listFilter(requestedTradesAccount(pageParams(query).account)) || null);
  /* Its loading screen (components/app/TradesEntryLoading.tsx). */
  const loadingAddTrade = (query: string) => newTradeHref(requestedTradesAccount(new URLSearchParams(query).getAll("account")));

  const ADDRESSES = [
    "account=acc-filtered",
    "account=acc-first",
    "account=acc-archived",
    "account=someone-elses",
    "account=",
    "",
    "account=acc-filtered&account=acc-first",
    "account=acc-filtered&account=acc-filtered",
    `account=${encodeURIComponent("acc-filtered&account=acc-first")}`,
    `account=${encodeURIComponent("a b/c?d")}`,
    "account=acc-filtered&capital=cash&market=stocks",
  ];

  for (const query of ADDRESSES) {
    it(`/app/trades?${query}: Add trade chooses the same account while loading as once loaded`, () => {
      assert.equal(newTradeChooses(loadingAddTrade(query)), newTradeChooses(pageAddTrade(query)));
    });
  }

  it("a repeated account is no account, before and after the list loads: Add trade is plain New Trade both times", () => {
    for (const query of ["account=acc-filtered&account=acc-first", "account=acc-filtered&account=acc-filtered"]) {
      assert.equal(loadingAddTrade(query), "/app/trades/new", query);
      assert.equal(pageAddTrade(query), "/app/trades/new", query);
    }
  });

  it("one account: the filtered account, before and after", () => {
    assert.equal(loadingAddTrade("account=acc-filtered"), "/app/trades/new?account=acc-filtered");
    assert.equal(pageAddTrade("account=acc-filtered"), "/app/trades/new?account=acc-filtered");
  });

  it("both sides read the address by that one rule", () => {
    assert.match(src("app/app/trades/page.tsx"), /const requestedAccount = requestedTradesAccount\(params\.account\);/);
    assert.match(src("components/app/TradesEntryLoading.tsx"), /const requestedAccount = requestedTradesAccount\(useSearchParams\(\)\.getAll\("account"\)\);/);
  });

  it("a filtered list's Add trade opens New Trade on the filtered account, even before the list is read", () => {
    assert.equal(newTradeChooses(newTradeHref("acc-filtered")), "acc-filtered");
    assert.equal(newTradeHref("acc-filtered"), "/app/trades/new?account=acc-filtered");
    assert.equal(newTradeHref(null), "/app/trades/new");
  });

  it("carries only the account: an address cannot smuggle another parameter into New Trade", () => {
    assert.equal(new URL(newTradeHref("x&attempt=forged"), "https://vertsai.test").searchParams.get("attempt"), null);
    const smuggled = loadingAddTrade(`account=${encodeURIComponent("x&attempt=forged")}`);
    assert.equal(new URL(smuggled, "https://vertsai.test").searchParams.get("attempt"), null);
    assert.equal(new URL(smuggled, "https://vertsai.test").searchParams.get("account"), "x&attempt=forged");
  });
});

/*
 * Choosing Trades in the navigation while already on a Trades list filtered to an account used to
 * widen it to every account, because the link was always the bare section address. On the list,
 * Trades' own link now keeps the account the list is filtered to — read by the list's own rule —
 * in the desktop rail and the phone menu alike; everywhere else it is the bare list, as before.
 */
describe("the Trades link in the navigation keeps the filtered list's account, and only there", () => {
  const trades = APP_NAV.find((item) => item.href === "/app/trades")!;
  const calendar = APP_NAV.find((item) => item.href === "/app/calendar")!;
  const linkFrom = (address: string, item = trades) => {
    const url = new URL(address, "https://vertsai.test");
    return navHref(item, url.pathname, url.searchParams.getAll("account"));
  };

  it("on the list filtered to an account: Trades stays on that account", () => {
    assert.equal(linkFrom("/app/trades?account=acc-filtered"), "/app/trades?account=acc-filtered");
    assert.equal(linkFrom("/app/trades/?account=acc-filtered"), "/app/trades?account=acc-filtered");
  });

  it("on the list for all accounts: Trades stays on all accounts", () => {
    assert.equal(linkFrom("/app/trades"), "/app/trades");
    assert.equal(linkFrom("/app/trades?account="), "/app/trades");
  });

  it("a repeated account, which the list shows as all accounts, stays all accounts", () => {
    assert.equal(linkFrom("/app/trades?account=acc-filtered&account=acc-first"), "/app/trades");
  });

  it("keeps the account only: the list's other filters are not carried", () => {
    assert.equal(linkFrom("/app/trades?account=acc-filtered&capital=cash&status=open"), "/app/trades?account=acc-filtered");
  });

  it("cannot be made to carry another parameter", () => {
    const href = linkFrom(`/app/trades?account=${encodeURIComponent("x&deleted=1")}`);
    assert.equal(new URL(href, "https://vertsai.test").searchParams.get("deleted"), null);
    assert.equal(new URL(href, "https://vertsai.test").searchParams.get("account"), "x&deleted=1");
  });

  it("from a trade, New Trade, the importer or another section, Trades is the list of all accounts, as it was", () => {
    for (const address of ["/app/trades/abc123?account=acc-filtered", "/app/trades/abc123/edit", "/app/trades/new?account=acc-filtered", "/app/trades/import?account=acc-filtered", "/app/calendar?account=acc-filtered", "/app/accounts/acc-filtered"]) {
      assert.equal(linkFrom(address), "/app/trades", address);
    }
  });

  it("no other section's link changes", () => {
    for (const item of APP_NAV.filter((each) => each !== trades)) {
      assert.equal(linkFrom("/app/trades?account=acc-filtered", item), item.href, item.label);
    }
    /* Calendar keeps its own account on Calendar, by its own rule (tests/calendar-loading-state). */
    assert.equal(linkFrom("/app/calendar?account=acc-filtered", calendar), "/app/calendar?account=acc-filtered");
  });

  it("the desktop rail and the phone menu both draw every section's link this way", () => {
    const rail = src("components/layout/Sidebar.tsx");
    assert.match(rail, /const accountParams = useSearchParams\(\)\.getAll\("account"\);/);
    assert.match(rail, /href=\{navHref\(item, pathname, accountParams\)\}/);
    assert.doesNotMatch(rail, /href=\{item\.href\}/);
    const phone = src("components/layout/MobileNav.tsx");
    assert.match(phone, /const accountParams = useSearchParams\(\)\.getAll\("account"\);/);
    assert.match(phone, /href=\{navHref\(item, pathname, accountParams\)\}/);
    assert.doesNotMatch(phone, /href=\{item\.href\}/);
  });
});

describe("the Trades loading frames", () => {
  const loading = src("app/app/trades/loading.tsx");
  const entry = src("components/app/TradesEntryLoading.tsx");
  const page = src("app/app/trades/page.tsx");

  it("decides in the browser at the click, from the signed-in trader's hint, reading cookies only", () => {
    assert.match(entry, /const known = presenceFor\(parsePresence\(usePresenceRaw\(presence\)\), sessionTag\);/);
    assert.match(loading, /sessionTag=\{presenceTagFromSessionCookie\(store\.get\(SESSION_COOKIE\)\?\.value\)\}/);
    assert.doesNotMatch(loading, /getSessionUser|getRequestSessionUser|verifySessionCookie|firestore|presence-server/);
  });

  it("always draws the page's own header in the page's own column, and its actions only for a trader with an account", () => {
    assert.match(entry, /<div data-route-loading="Trades" className=\{TRADES_COLUMN\}>/);
    assert.match(page, /<div className=\{TRADES_COLUMN\}>/);
    assert.match(entry, /<TradesHeader addTradeHref=\{frame === "workspace" \? newTradeHref\(requestedAccount\) : null\} \/>/);
    assert.match(entry, /const requestedAccount = requestedTradesAccount\(useSearchParams\(\)\.getAll\("account"\)\);/);
    /* With no account the welcome is the whole screen, heading included, so the page draws no header then; the loading frame matches (no header for "no-account"). */
    assert.match(page, /\{accounts\.length === 0 \? null : <TradesHeader addTradeHref=\{newTradeHref\(accountFilter\)\} \/>\}/, "the page's header is the same component, linked the same way");
    assert.match(entry, /\{frame === "no-account" \? null : <TradesHeader/);
  });

  it("A — draws the page's own no-account block", () => {
    assert.match(entry, /\{frame === "no-account" \? <TradesNoAccount \/> : null\}/);
    assert.match(page, /\{accounts\.length === 0 \? \(\s*<TradesNoAccount \/>/);
  });

  /*
   * Changed 2026-10-08 by the product owner's Trades UI directive: the list's loading frame
   * now draws the arriving geometry (tabs, toolbar, rows as placeholder bars) and carries
   * the workspace mountain like Calendar, Playbook and Finance. What it still must never do
   * is draw a figure, a real filter control or real data before they are read.
   */
  it("never draws a real filter, a row's data or a figure before they are read", () => {
    assert.doesNotMatch(entry, /TradeFilters|TradeTable|TradeListSelection|TradesFilters|TradesListView|grid-cols|\$\d|pnl/i);
    assert.match(entry, /<TradesListSkeleton view=\{view\} \/>/, "the workspace frame draws placeholder geometry only");
  });

  it("carries the workspace mountain from the theme cookie, never guessed", () => {
    assert.match(loading, /theme=\{readTheme\(store\.get\(THEME_COOKIE\)\?\.value\)\}/);
    assert.match(entry, /<WorkspaceBackdrop theme=\{theme\}>/);
    assert.match(page, /<WorkspaceBackdrop theme=\{theme\}>/);
  });

  it("keeps a trade's, its edit form's and the importer's original skeleton", () => {
    assert.match(loading, /other=\{<TradesLoading \/>\}/);
  });

  it("is told by the page what is true, from the read it already makes", () => {
    assert.match(page, /<PresenceStamp tag=\{presenceTag\(user\.uid\)\} accounts=\{accounts\.length > 0\} \/>/);
    assert.equal(page.match(/listAccounts\(/g)?.length, 1, "no new read");
  });
});
