import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

import { accountsEntryFrame } from "../app/app/accounts/accounts-loading.ts";
import { parsePresence, presenceFor, serializePresence } from "../lib/presence.ts";
import { presenceTag } from "../lib/presence-identity.ts";

/*
 * Accounts shows the screen that is actually coming, from the first frame.
 *
 * On the Accounts list a trader either has no account (the illustrated first-run) or has
 * some (the workspace). The loading boundary chooses between them from the signed-in
 * trader's own presentation hint, and draws nothing when that is not known. The workspace's
 * loading frame is the destination's own header and column names with placeholders only for
 * what depends on the accounts, measured against the real screen in Chrome at 390, 834 and
 * 1440. An account and its edit form keep the skeleton they always had.
 */

const ROOT = new URL("..", import.meta.url).pathname;
const src = (path: string) => readFileSync(join(ROOT, path), "utf8");

describe("what Accounts' loading boundary draws (accountsEntryFrame)", () => {
  it("A — no account: the first-run", () => {
    assert.equal(accountsEntryFrame({ accounts: false, pathname: "/app/accounts" }), "first-run");
  });

  it("B — accounts: the workspace", () => {
    assert.equal(accountsEntryFrame({ accounts: true, pathname: "/app/accounts" }), "workspace");
    assert.equal(accountsEntryFrame({ accounts: true, pathname: "/app/accounts/" }), "workspace");
  });

  it("C — not known: neutral, guessing neither", () => {
    assert.equal(accountsEntryFrame({ accounts: null, pathname: "/app/accounts" }), "neutral");
  });

  it("leaves an account, its edit form and the new-account form as they were, whatever the hint", () => {
    for (const pathname of ["/app/accounts/abc", "/app/accounts/abc/edit", "/app/accounts/new"]) {
      for (const accounts of [true, false, null]) assert.equal(accountsEntryFrame({ accounts, pathname }), "other", `${pathname} ${accounts}`);
    }
  });

  it("uses only the signed-in trader's own hint", () => {
    const hintOfA = serializePresence({ tag: presenceTag("trader-a"), accounts: false, finance: false, setups: null, financeWrites: 0 });
    const frame = (sessionTag: string | null) =>
      accountsEntryFrame({ accounts: presenceFor(parsePresence(hintOfA), sessionTag).accounts, pathname: "/app/accounts" });
    assert.equal(frame(presenceTag("trader-a")), "first-run");
    assert.equal(frame(presenceTag("trader-b")), "neutral", "never another trader's first-run");
    assert.equal(frame(null), "neutral");
  });
});

describe("the Accounts loading frames", () => {
  const loading = src("app/app/accounts/loading.tsx");
  const entry = src("components/app/AccountsEntryLoading.tsx");
  const workspace = src("components/app/AccountsWorkspace.tsx");
  const page = src("app/app/accounts/page.tsx");
  const skeleton = workspace.slice(workspace.indexOf("export function AccountsWorkspaceSkeleton"));

  it("decides in the browser at the click, from the signed-in trader's hint, reading cookies only", () => {
    assert.match(entry, /const known = presenceFor\(parsePresence\(usePresenceRaw\(presence\)\), sessionTag\);/);
    assert.match(entry, /accountsEntryFrame\(\{ accounts: known\.accounts, pathname: usePathname\(\) \}\)/);
    assert.match(loading, /sessionTag=\{presenceTagFromSessionCookie\(store\.get\(SESSION_COOKIE\)\?\.value\)\}/);
    assert.doesNotMatch(loading, /getSessionUser|getRequestSessionUser|verifySessionCookie|firestore|presence-server/);
  });

  it("A — draws the first-run itself, without the workspace mountain", () => {
    assert.match(entry, /<AccountsFirstRun theme=\{theme\} createHref="\/app\/accounts\/new" \/>/);
    assert.match(page, /<AccountsFirstRun theme=\{theme\} createHref="\/app\/accounts\/new" \/>/, "the same component and action as the page");
    assert.doesNotMatch(entry, /WorkspaceMountain|WorkspaceBackdrop|WorkspaceLoadingBackdrop/);
    assert.match(entry, /if \(frame === "first-run" && theme\)/, "no theme cookie: neutral rather than a guessed desk");
  });

  it("B — draws the workspace's own header and cards, in the page's own column, under the mountain", () => {
    assert.match(loading, /workspace=\{\s*<WorkspaceLoadingBackdrop>\s*<AppPage>\s*<AccountsWorkspaceSkeleton \/>/);
    assert.match(page, /<AppPage>\s*<AccountsWorkspace\b/, "the page's frame is the skeleton's: the shared AppPage, like Trades");
    assert.match(skeleton, /<AccountsHeader newAccountHref="\/app\/accounts\/new" \/>/);
    const live = workspace.slice(workspace.indexOf("export function AccountsWorkspace("), workspace.indexOf("export function AccountsWorkspaceSkeleton"));
    assert.match(live, /<AccountsHeader newAccountHref=\{newAccountHref\} \/>/, "the workspace draws the very same header");
    /* Since the Accounts redesign (cards, not table columns), the placeholders sit in the cards' own grid. */
    const grid = "mt-6 grid gap-5 md:grid-cols-2 xl:grid-cols-3 min-[2200px]:grid-cols-4";
    assert.ok(live.includes(`className="${grid}"`), "the list's card grid");
    assert.ok(skeleton.includes(`className="motion-safe:animate-pulse ${grid}"`), "the skeleton's cards in the same grid");
  });

  it("B — holds only what depends on the accounts, and holds no user data", () => {
    /* Measured from the real tabs and controls (67, 114, 94, 104 and 109, 155 px). */
    assert.match(workspace, /const TAB_WIDTHS = \["w-\[4\.1875rem\]", "w-\[7\.125rem\]", "w-\[5\.875rem\]", "w-\[6\.5rem\]"\] as const;/);
    assert.match(workspace, /const CONTROL_WIDTHS = \["w-\[6\.8125rem\]", "w-\[9\.6875rem\]"\] as const;/);
    const code = skeleton.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    assert.doesNotMatch(code, /\baccounts\.|\baccount\.|performance|counts\[|formatCapital|tradingDays|\$\d/, "no account data, counts or figures");
  });

  it("C — draws nothing when the state is not known", () => {
    assert.match(entry, /return \(\s*<div data-route-loading="Accounts" role="status" aria-live="polite">\s*<span className="sr-only">Loading Accounts…<\/span>\s*<\/div>\s*\);\s*\}/);
  });

  it("keeps an account's and its edit form's original skeleton", () => {
    assert.match(loading, /other=\{\s*<WorkspaceLoadingBackdrop>\s*<AccountsLoading \/>\s*<\/WorkspaceLoadingBackdrop>/);
  });

  it("is told by the page what is true, from the read it already makes", () => {
    assert.match(page, /<PresenceStamp tag=\{presenceTag\(user\.uid\)\} accounts=\{false\} \/>\s*<AccountsFirstRun/);
    assert.match(page, /<PresenceStamp tag=\{presenceTag\(user\.uid\)\} accounts \/>/);
    assert.equal(page.match(/listAccounts\(/g)?.length, 1, "no new read");
  });
});
