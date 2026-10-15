import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, it } from "node:test";

import { FINANCE_TABS, financeComposition, financeEntryFrame, firstAction, type FinanceTab } from "../app/app/finance/finance-tabs.ts";
import { PRESENCE_COOKIE, UNKNOWN_PRESENCE, applyPresence, parsePresence, presenceFor, readCookie, serializePresence } from "../lib/presence.ts";
import { presenceTag, presenceTagFromSessionCookie } from "../lib/presence-identity.ts";
import { kindFrom, memoryFor, recordsFrom, withKinds, withRecords } from "../components/app/finance/presentation-memory.ts";

/*
 * Finance shows the screen that is actually coming, from the first frame.
 *
 * A trader is in one of four places: no account (A); accounts but no Finance record anywhere
 * (B); Finance under way but this account empty (C); this account with records (D). The
 * workspace decides which composition each is from what its layout read, and the entry
 * loading screen makes the same decision earlier from a presentation-only hint — neutral
 * wherever the hint does not know. These pin both decisions, the hint itself, where each
 * composition is drawn, and that the reads behind them are made once per request.
 */

const ROOT = new URL("..", import.meta.url).pathname;
const src = (path: string) => readFileSync(join(ROOT, path), "utf8");
const TABS = FINANCE_TABS.map((t) => t.id) as FinanceTab[];

describe("what the Finance workspace draws (financeComposition)", () => {
  it("A — no accounts: the first-run on every Finance address", () => {
    for (const tab of TABS) {
      for (const started of [false, true]) assert.equal(financeComposition({ hasAccounts: false, started, tab }), "hero", tab);
    }
  });

  it("B — accounts, nothing recorded anywhere: the first-run on Overview, the shell on every other tab", () => {
    assert.equal(financeComposition({ hasAccounts: true, started: false, tab: "overview" }), "hero");
    for (const tab of TABS.filter((t) => t !== "overview")) assert.equal(financeComposition({ hasAccounts: true, started: false, tab }), "shell", tab);
  });

  it("C and D — Finance under way: the shell everywhere, including an empty account's Overview", () => {
    for (const tab of TABS) assert.equal(financeComposition({ hasAccounts: true, started: true, tab }), "shell", tab);
  });

  it("an address that is not a tab draws itself", () => {
    assert.equal(financeComposition({ hasAccounts: true, started: true, tab: null }), "bare");
    assert.equal(financeComposition({ hasAccounts: false, started: false, tab: null }), "bare");
  });
});

describe("what Finance's entry loading screen draws (financeEntryFrame)", () => {
  it("is neutral whenever a fact it needs is unknown", () => {
    for (const tab of TABS) assert.equal(financeEntryFrame({ accounts: null, finance: true, tab }), "neutral", tab);
    assert.equal(financeEntryFrame({ accounts: true, finance: null, tab: "overview" }), "neutral");
    assert.equal(financeEntryFrame({ accounts: true, finance: true, tab: null }), "neutral");
  });

  it("A — the first-run itself, on every tab", () => {
    for (const tab of TABS) assert.equal(financeEntryFrame({ accounts: false, finance: null, tab }), "hero", tab);
  });

  it("B — the first-run, held, on Overview; the shell elsewhere", () => {
    assert.equal(financeEntryFrame({ accounts: true, finance: false, tab: "overview" }), "hero-pending");
    for (const tab of TABS.filter((t) => t !== "overview")) assert.equal(financeEntryFrame({ accounts: true, finance: false, tab }), "shell", tab);
  });

  it("does not need to know whether Finance has started to draw the shell on a tab that is the shell either way", () => {
    for (const tab of TABS.filter((t) => t !== "overview")) assert.equal(financeEntryFrame({ accounts: true, finance: null, tab }), "shell", tab);
  });

  it("C and D — the shell", () => {
    for (const tab of TABS) assert.equal(financeEntryFrame({ accounts: true, finance: true, tab }), "shell", tab);
  });

  it("never disagrees with the workspace when the hint is right", () => {
    for (const tab of TABS) {
      for (const [hasAccounts, started] of [[false, false], [true, false], [true, true]] as const) {
        const workspace = financeComposition({ hasAccounts, started, tab });
        const entry = financeEntryFrame({ accounts: hasAccounts, finance: hasAccounts ? started : null, tab });
        assert.equal(entry === "shell" ? "shell" : "hero", workspace, `${tab}, accounts ${hasAccounts}, started ${started}`);
      }
    }
  });
});

describe("the presence hint", () => {
  const tag = "0123456789abcdef";

  it("round-trips, and holds nothing but flags, a counter and a one-way tag", () => {
    const value = serializePresence({ tag, accounts: true, finance: false, setups: null, financeWrites: 41 });
    assert.equal(value, "1.0123456789abcdef.10.15");
    assert.deepEqual(parsePresence(value), { tag, accounts: true, finance: false, setups: null, financeWrites: 41 });
    assert.match(value, /^[0-9a-z.]+$/, "no characters a cookie would need to escape");
  });

  it("reads anything malformed, foreign or missing as unknown", () => {
    for (const raw of [undefined, null, "", "garbage", "2.0123456789abcdef.11.0", "1.not-hex.11.0", "1.0123456789abcdef.1.0", 7]) {
      assert.deepEqual(parsePresence(raw), UNKNOWN_PRESENCE, String(raw));
    }
    assert.deepEqual(parsePresence(`1.${tag}.x1.0`), { tag, accounts: null, finance: true, setups: null, financeWrites: 0 });
  });

  it("gives another trader's flags to nobody", () => {
    const theirs = parsePresence(`1.${tag}.11.3`);
    assert.deepEqual(presenceFor(theirs, "fedcba9876543210"), { ...UNKNOWN_PRESENCE, tag: "fedcba9876543210" });
    assert.deepEqual(applyPresence(theirs, "fedcba9876543210", { accounts: true }), { tag: "fedcba9876543210", accounts: true, finance: null, setups: null, financeWrites: 0 });
  });

  it("only a write moves the counter, and a deletion makes a flag unknown rather than false", () => {
    const now = parsePresence(`1.${tag}.11.3`);
    assert.equal(applyPresence(now, tag, { accounts: true, finance: true }).financeWrites, 3);
    assert.deepEqual(applyPresence(now, tag, { finance: null, financeWrite: true }), { tag, accounts: true, finance: null, setups: null, financeWrites: 4 });
  });

  it("carries whether the trader has setups as a third flag, and still reads a value written before it", () => {
    assert.equal(serializePresence({ tag, accounts: true, finance: true, setups: false, financeWrites: 2 }), "1.0123456789abcdef.110.2");
    assert.deepEqual(parsePresence("1.0123456789abcdef.110.2"), { tag, accounts: true, finance: true, setups: false, financeWrites: 2 });
    assert.deepEqual(parsePresence("1.0123456789abcdef.11.2"), { tag, accounts: true, finance: true, setups: null, financeWrites: 2 }, "two flags: setups unknown");
    assert.equal(serializePresence({ tag, accounts: true, finance: true, setups: null, financeWrites: 2 }), "1.0123456789abcdef.11.2", "unknown setups writes the original form");
    assert.deepEqual(parsePresence("1.0123456789abcdef.11011.2"), UNKNOWN_PRESENCE, "anything longer is not ours");
    /* A fourth flag (a current Development focus) is written only once known, with setups held as unknown before it. */
    assert.equal(serializePresence({ tag, accounts: true, finance: true, setups: null, development: true, financeWrites: 2 }), "1.0123456789abcdef.11x1.2");
    assert.deepEqual(parsePresence("1.0123456789abcdef.11x1.2"), { tag, accounts: true, finance: true, setups: null, development: true, financeWrites: 2 });
    const now = parsePresence("1.0123456789abcdef.11.2");
    assert.equal(applyPresence(now, tag, { setups: true }).setups, true);
    assert.equal(applyPresence(now, tag, { setups: true }).financeWrites, 2, "a setup is not a Finance write");
  });

  it("is found in a cookie string by name", () => {
    assert.equal(readCookie(`a=1; ${PRESENCE_COOKIE}=1.${tag}.11.0; b=2`, PRESENCE_COOKIE), `1.${tag}.11.0`);
    assert.equal(readCookie("a=1", PRESENCE_COOKIE), null);
  });

  it("is read by loading screens and written by pages and actions — never consulted for data, ownership or redirects", () => {
    const files = (dir: string): string[] =>
      readdirSync(join(ROOT, dir)).flatMap((name) => {
        const path = join(dir, name);
        return statSync(join(ROOT, path)).isDirectory() ? files(path) : /\.tsx?$/.test(name) ? [path] : [];
      });
    const readers = [...files("app"), ...files("components"), ...files("lib")]
      .filter((path) => /@\/lib\/presence(-server|-identity)?"|from "\.\/presence"/.test(src(path)))
      .map((path) => relative(ROOT, join(ROOT, path)))
      .sort();
    assert.deepEqual(readers, [
      "app/app/(home)/loading.tsx",
      "app/app/(home)/page.tsx",
      "app/app/accounts/actions.ts",
      "app/app/accounts/loading.tsx",
      "app/app/accounts/page.tsx",
      "app/app/calendar/loading.tsx",
      "app/app/calendar/page.tsx",
      "app/app/development/actions.ts",
      "app/app/development/loading.tsx",
      "app/app/development/page.tsx",
      "app/app/finance/(workspace)/layout.tsx",
      "app/app/finance/actions.ts",
      "app/app/finance/loading.tsx",
      "app/app/insights/loading.tsx",
      "app/app/insights/page.tsx",
      "app/app/playbook/actions.ts",
      "app/app/playbook/loading.tsx",
      "app/app/playbook/page.tsx",
      "app/app/trades/loading.tsx",
      "app/app/trades/page.tsx",
      "components/app/AccountsEntryLoading.tsx",
      "components/app/CalendarEntryLoading.tsx",
      "components/app/DevelopmentEntryLoading.tsx",
      "components/app/InsightsEntryLoading.tsx",
      "components/app/PlaybookEntryLoading.tsx",
      "components/app/PresenceStamp.tsx",
      "components/app/TradesEntryLoading.tsx",
      "components/app/finance/FinanceEntryLoading.tsx",
      "components/app/finance/FinanceLoadingShape.tsx",
      "components/app/home/HomeEntryLoading.tsx",
      "lib/presence-server.ts",
    ]);
    /* The session-cookie tag is server code: no client component may reach it. */
    const identityUsers = [...files("app"), ...files("components"), ...files("lib")].filter((path) => src(path).includes('"@/lib/presence-identity"')).map((path) => relative(ROOT, join(ROOT, path))).sort();
    assert.deepEqual(identityUsers, ["app/app/(home)/loading.tsx", "app/app/accounts/loading.tsx", "app/app/calendar/loading.tsx", "app/app/development/loading.tsx", "app/app/finance/loading.tsx", "app/app/insights/loading.tsx", "app/app/playbook/loading.tsx", "app/app/trades/loading.tsx", "lib/presence-server.ts"]);
    for (const path of identityUsers) assert.doesNotMatch(src(path), /^"use client"/);
    /* The layout only names whose browser it is; it never reads the hint. */
    assert.doesNotMatch(src("app/app/finance/(workspace)/layout.tsx"), /PRESENCE_COOKIE|parsePresence/);
  });
});

describe("each kind of account's first action", () => {
  const href = (tab: FinanceTab, extra: Record<string, string>) => `${tab}?${new URLSearchParams(extra)}`;

  it("evaluation: its evaluation, then a cost", () => {
    assert.deepEqual(firstAction("evaluation", href), {
      label: "Add evaluation",
      href: "evaluations?add=evaluation&from=overview",
      secondary: { label: "Record a cost", href: "transactions?add=transaction&from=overview" },
    });
  });

  it("funded: a payout, then a cost", () => {
    assert.equal(firstAction("funded", href).href, "payouts?add=payout&from=overview");
    assert.equal(firstAction("funded", href).secondary?.label, "Record a cost");
  });

  it("personal: deposits and withdrawals, never a payout", () => {
    const first = firstAction("cash", href);
    assert.deepEqual([first.label, first.secondary?.label], ["Add deposit", "Add withdrawal"]);
    assert.doesNotMatch(JSON.stringify(first), /payout/i);
  });
});

describe("where each composition is drawn", () => {
  const workspace = src("components/app/finance/FinanceWorkspace.tsx");
  const entry = src("components/app/finance/FinanceEntryLoading.tsx");
  const pages = ["page", "transactions/page", "payouts/page", "withdrawals/page", "evaluations/page", "allocation/page"].map((name) => ({
    name,
    source: src(`app/app/finance/(workspace)/${name}.tsx`),
  }));

  it("draws the first-run in the persistent workspace, with the page still rendered out of sight", () => {
    assert.match(workspace, /<FinanceFirstRun account=\{null\} first=\{\{ primary: \{ label: "Add an account", href: "\/app\/accounts\/new" \}, secondary: null \}\} \/>/, "A");
    assert.match(workspace, /first=\{\{ primary: \{ label: first\.label, href: first\.href \}, secondary: first\.secondary \}\}\s*accountSelect=\{accountSelect\}/, "B, led by the account's own first actions");
    assert.match(workspace, /<div hidden>\{children\}<\/div>/);
    for (const { name, source } of pages) assert.doesNotMatch(source, /FinanceFirstRun/, `${name} draws no first-run of its own`);
    for (const { name, source } of pages) assert.match(source, /if \(!isFinanceContext\(ctx\)\) return null;/, `${name}: no accounts is the workspace's first-run`);
  });

  it("draws no mountain behind either first-run, in the workspace or while loading", () => {
    const hero = workspace.slice(workspace.indexOf('if (composition === "hero"'), workspace.indexOf("const period = resolvePeriod"));
    assert.doesNotMatch(hero, /FinanceShell|WorkspaceMountain|WorkspaceBackdrop/);
    assert.doesNotMatch(entry, /WorkspaceMountain|WorkspaceBackdrop|WorkspaceLoadingBackdrop/);
    // Since the redesign (2026-10-14) the workspace's skeleton has no mountain either.
    assert.doesNotMatch(src("app/app/finance/loading.tsx"), /WorkspaceLoadingBackdrop|WorkspaceMountain/);
  });

  it("holds the first-run's action, and its account chooser's place, until the account is known", () => {
    assert.match(entry, /frame === "hero" \? \(\s*<FinanceFirstRun account=\{null\} first=\{\{ primary: \{ label: "Add an account", href: "\/app\/accounts\/new" \}, secondary: null \}\} \/>/);
    assert.match(entry, /<FinanceFirstRun account=\{\{ name: null, kind: null \}\} first=\{null\} accountSelect=\{<AccountSelectPlaceholder \/>\} \/>/);
    assert.match(entry, /className="border-line bg-surface w-full rounded-xl border px-3\.5 py-2 sm:w-60"/, "the chooser's own box");
    /* Unknown actions are placeholders; an action with no destination yet goes nowhere. */
    const hero = src("components/app/FinanceFirstRun.tsx");
    assert.match(hero, /<SkeletonLine className="h-12 w-40 rounded-full" \/>/);
    assert.match(hero, /<span aria-disabled="true" className=\{buttonClassName\(/);
  });

  it("decides the entry frame in the browser at the moment of the click, and from cookies alone", () => {
    assert.match(entry, /usePresenceRaw\(presence\)/);
    assert.match(src("components/app/PresenceStamp.tsx"), /useSyncExternalStore\(subscribe, currentRaw, \(\) => serverRaw\)/);
    const loading = src("app/app/finance/loading.tsx");
    assert.doesNotMatch(loading, /getSessionUser|getRequestSessionUser|firestore|presence-server/);
  });
});

describe("an empty account's Overview while it loads (C-2)", () => {
  const workspace = src("components/app/finance/FinanceWorkspace.tsx");
  const shape = src("components/app/finance/FinanceLoadingShape.tsx");
  const content = workspace.slice(workspace.indexOf("export function FinanceContentLoading"));

  it("draws nothing behind the first-run, which is already the screen that is coming", () => {
    assert.match(content, /if \(!shown\) return null;/);
  });

  it("draws the account's own card when it is known to be empty, the figures only when known to have records, and nothing otherwise", () => {
    assert.match(content, /if \(tab === "overview" && records !== true\)/);
    assert.match(content, /records === false && account && first \? <AccountEmpty accountName=\{account\.name\} kind=\{account\.capitalKind\} first=\{first\} \/> : null/);
    assert.match(content, /<FinanceLoadingLowerRow \/>/, "every other tab keeps the figures' footprint");
    assert.match(shape, /\{overview && records !== true \? null : \(/, "the entry skeleton makes the same choice on Overview");
  });

  it("is the same card the page draws, from the same first action", () => {
    const overview = src("app/app/finance/(workspace)/page.tsx");
    assert.match(overview, /<AccountEmpty\s+accountName=\{account\.name\}\s+kind=\{account\.capitalKind\}\s+first=\{firstAction\(account\.capitalKind, \(tab, extra\) => ctx\.href\(tab, \{ extra \}\)\)\}/);
    assert.match(workspace, /const first = firstAction\(account\.capitalKind, \(to, extra\) => financeHref\(to, \{ account: account\.id, period: period\.key, extra \}\)\);/);
  });

  it("believes what it remembers about an account's records only until the next Finance write", () => {
    const tag = "0123456789abcdef";
    const seen = JSON.stringify(withRecords(JSON.stringify(withKinds(null, tag, { a: "evaluation" }, "a")), tag, "a", false, 3));
    assert.equal(recordsFrom(memoryFor(seen, tag), "a", 3), false, "as of the write it was read at");
    assert.equal(recordsFrom(memoryFor(seen, tag), "a", 4), null, "not after another Finance write");
    const kept = JSON.stringify(withKinds(seen, tag, { a: "evaluation", b: "cash" }, "b"));
    assert.equal(recordsFrom(memoryFor(kept, tag), "a", 3), false, "remembering kinds keeps what is known about records");
    assert.doesNotMatch(shape, /localStorage|\.name\b|amountMinor/);
    const actions = src("app/app/finance/actions.ts");
    assert.match(actions, /await createEntry\([^)]*\);\s*\/\*[^*]*\*\/\s*await markPresence\(scope\.uid, \{ finance: true, financeWrite: true \}\);/);
    assert.match(actions, /await createEvaluation\([^)]*\);\s*await markPresence\(scope\.uid, \{ finance: true, financeWrite: true \}\);/);
    assert.match(actions, /await deleteEntry\([^)]*\);\s*\/\*[^*]*\*\/\s*await markPresence\(scope\.uid, \{ finance: null, financeWrite: true \}\);/);
    assert.match(actions, /await deleteEvaluation\([^)]*\);\s*await markPresence\(scope\.uid, \{ finance: null, financeWrite: true \}\);/);
  });
});

describe("Finance's reads, once per request", () => {
  it("the layout and the page ask the same questions through the request's own cache", () => {
    const layout = src("app/app/finance/(workspace)/layout.tsx");
    const context = src("app/app/finance/finance-context.ts");
    for (const read of ["getRequestAccounts(user.uid)", "getRequestScopePreference(user.uid)"]) {
      assert.ok(layout.includes(read), `layout: ${read}`);
      assert.ok(context.includes(read), `context: ${read}`);
    }
    /* The first run no longer depends on the theme (2026-10-14), so the layout no longer reads it. */
    assert.doesNotMatch(layout, /getRequestThemePreference|THEME_COOKIE/);
    assert.match(layout, /getRequestFinanceStarted\(user\.uid\)/);
    for (const [name, source] of [["layout", layout], ["context", context]] as const) {
      assert.doesNotMatch(source, /\blistAccounts\(|\bgetScopePreference\(|\bgetThemePreference\(|\bhasFinanceRecords\(/, `${name} reads nothing uncached`);
    }
  });

  it("Overview reuses the layout's answer about the other accounts, and otherwise counts only them", () => {
    const overview = src("app/app/finance/(workspace)/page.tsx");
    assert.match(overview, /accountHasRecords \|\| \(await financeStartedElsewhere\(ctx\.uid, account\.id\)\)/);
    assert.doesNotMatch(overview, /hasFinanceRecords\(|allAccounts/);
    const repo = src("lib/firestore/request-reads.ts");
    assert.match(repo, /const startedThisRender = cache\(\(uid: string\)/, "one slot per trader per render");
    assert.match(repo, /const answered = startedThisRender\(uid\)\.all;\s*if \(answered\) return answered;/);
    assert.match(repo, /accounts\.filter\(\(a\) => a\.id !== accountId\)/, "never counts the account it already read");
  });

  it("keeps nothing beyond the request", () => {
    const reads = src("lib/firestore/request-reads.ts");
    assert.match(reads, /import \{ cache \} from "react";/, "React's per-request cache, not a data cache");
    for (const name of ["getRequestAccounts = cache(listAccounts)", "getRequestScopePreference = cache(getScopePreference)", "getRequestThemePreference = cache(getThemePreference)"]) {
      assert.ok(reads.includes(`export const ${name};`), name);
    }
    assert.doesNotMatch(reads, /unstable_cache|"use cache"|revalidate|cacheLife/);
  });
});

/*
 * ─── Phase 1B: only the signed-in trader's own presentation state ────────────────────
 *
 * The hint and the skeleton memory are stamped with a one-way tag of the trader they belong
 * to. The entry loading screen tags the trader its session cookie names (unverified, for
 * presentation only); the workspace uses the tag of the trader the server verified. Anything
 * stamped by someone else, or anything at all when the current trader cannot be told, is
 * ignored and the frame is neutral. Nothing here can grant or select anything.
 */
describe("Finance presentation state belongs to one trader", () => {
  const A = "trader-a-uid";
  const B = "trader-b-uid";
  const jwt = (claims: object) => `e30.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.signature`;
  const hintOfA = serializePresence({ tag: presenceTag(A), accounts: true, finance: true, setups: null, financeWrites: 2 });
  const memoryOfA = JSON.stringify(withRecords(JSON.stringify(withKinds(null, presenceTag(A), { acctA: "funded" }, "acctA")), presenceTag(A), "acctA", true, 2));
  const entry = (raw: string, sessionTag: string | null) => {
    const known = presenceFor(parsePresence(raw), sessionTag);
    return financeEntryFrame({ accounts: known.accounts, finance: known.finance, tab: "overview" });
  };

  it("tags the trader a session cookie names, without carrying the uid", () => {
    assert.equal(presenceTagFromSessionCookie(jwt({ sub: A, user_id: A })), presenceTag(A));
    assert.notEqual(presenceTag(A), presenceTag(B));
    assert.match(presenceTag(A), /^[0-9a-f]{16}$/);
    assert.ok(!presenceTag(A).includes(A));
  });

  it("A — the same trader's hint is used", () => {
    assert.equal(entry(hintOfA, presenceTagFromSessionCookie(jwt({ sub: A }))), "shell");
  });

  it("B — another trader's hint is ignored: neutral", () => {
    assert.equal(entry(hintOfA, presenceTagFromSessionCookie(jwt({ sub: B }))), "neutral");
    const noAccountsOfA = serializePresence({ tag: presenceTag(A), accounts: false, finance: false, setups: null, financeWrites: 0 });
    assert.equal(entry(noAccountsOfA, presenceTag(B)), "neutral", "not even A's first-run");
  });

  it("C — when the current trader cannot be told, nothing is used: neutral", () => {
    for (const cookie of [undefined, null, "", "not-a-jwt", "a.b", "a.%%%.c", jwt({}), jwt({ sub: "" }), jwt({ sub: 42 }), jwt({ sub: "has spaces" }), "x".repeat(9000)]) {
      assert.equal(presenceTagFromSessionCookie(cookie as string | undefined), null, String(cookie).slice(0, 20));
    }
    assert.equal(entry(hintOfA, null), "neutral");
  });

  it("D — another trader's skeleton memory is ignored", () => {
    const asB = memoryFor(memoryOfA, presenceTag(B));
    assert.equal(asB, null);
    assert.equal(kindFrom(asB, "acctA"), null);
    assert.equal(kindFrom(asB, null), null, "not even the last account shown");
    assert.equal(recordsFrom(asB, "acctA", 2), null);
    assert.equal(memoryFor(memoryOfA, null), null, "nor when the trader cannot be told");
    assert.equal(memoryFor(JSON.stringify({ kinds: { acctA: "funded" }, last: "acctA" }), presenceTag(A)), null, "untagged memory from before belongs to nobody");
  });

  it("E — the same trader's skeleton memory still works", () => {
    const asA = memoryFor(memoryOfA, presenceTag(A));
    assert.equal(kindFrom(asA, "acctA"), "funded");
    assert.equal(kindFrom(asA, null), "funded", "the last account shown");
    assert.equal(recordsFrom(asA, "acctA", 2), true);
    const forB = withKinds(memoryOfA, presenceTag(B), { acctB: "cash" }, "acctB");
    assert.deepEqual(forB, { tag: presenceTag(B), kinds: { acctB: "cash" }, last: "acctB", records: {}, writes: -1 }, "B starts clean, inheriting nothing of A's");
  });

  it("F — the server's answer always decides the screen, and corrects the hint", () => {
    const workspace = src("components/app/finance/FinanceWorkspace.tsx");
    /* The composition comes from what the layout read, never from the hint. */
    assert.match(workspace, /const composition = financeComposition\(\{ hasAccounts: account !== null, started, tab \}\);/);
    assert.doesNotMatch(workspace, /parsePresence|presenceFor|PRESENCE_COOKIE|usePresenceRaw/);
    /* The verified trader's tag scopes the memory inside the workspace, and the hint is re-stamped from the server's facts. */
    assert.match(workspace, /<FinancePresenceTag\.Provider value=\{presenceTag\}>/);
    assert.match(workspace, /<PresenceStamp tag=\{presenceTag\} accounts=\{accounts\.length > 0\} finance=\{accounts\.length > 0 \? started : false\} \/>/);
    assert.match(src("app/app/finance/(workspace)/layout.tsx"), /presenceTag=\{presenceTag\(user\.uid\)\}/, "from the verified session user");
    assert.deepEqual(applyPresence(parsePresence(hintOfA), presenceTag(B), { accounts: false, finance: false }), { tag: presenceTag(B), accounts: false, finance: false, setups: null, financeWrites: 0 }, "B's own stamp replaces A's entirely");
    /* The unverified tag is used by the loading boundary only. */
    const loading = src("app/app/finance/loading.tsx");
    assert.match(loading, /sessionTag=\{presenceTagFromSessionCookie\(store\.get\(SESSION_COOKIE\)\?\.value\)\}/);
    assert.doesNotMatch(loading, /verifySessionCookie|getSessionUser|getRequestSessionUser|firestore/);
  });

  it("G — carries no financial value, name or identifier beyond a one-way tag", () => {
    assert.deepEqual(Object.keys(parsePresence(hintOfA)).sort(), ["accounts", "finance", "financeWrites", "setups", "tag"]);
    assert.match(hintOfA, /^1\.[0-9a-f]{16}\.[01x]{2,3}\.[0-9a-z]+$/);
    const memory = JSON.parse(memoryOfA) as Record<string, unknown>;
    assert.deepEqual(Object.keys(memory).sort(), ["kinds", "last", "records", "tag", "writes"]);
    for (const value of Object.values(memory.records as object)) assert.equal(typeof value, "boolean");
    for (const value of Object.values(memory.kinds as object)) assert.ok(["evaluation", "funded", "cash"].includes(value as string));
    const sources = ["lib/presence.ts", "lib/presence-identity.ts", "components/app/finance/presentation-memory.ts", "components/app/PresenceStamp.tsx"].map(src).join("\n");
    assert.doesNotMatch(sources, /amountMinor|balance|pnl|payout|withdrawal|allocation|\.name\b/i);
  });
});
