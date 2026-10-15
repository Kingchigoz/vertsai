import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

import { playbookEntryFrame } from "../app/app/playbook/playbook-loading.ts";
import { parsePresence, presenceFor, serializePresence } from "../lib/presence.ts";
import { presenceTag } from "../lib/presence-identity.ts";

/*
 * The Playbook shows the screen that is actually coming, from the first frame.
 *
 * The Playbook is the trader's own, never an account's, so what its loading screen may
 * assume is whether the trader has any setup — nothing about accounts. A trader with none
 * gets the first-run itself; one with setups gets the Playbook's own header, in its own
 * column under the mountain, exactly where it lands (the old frame's plain "Playbook" title
 * sat 51px higher, beside an account chooser the Playbook does not have). Measured in Chrome
 * at 390, 834 and 1440, and against production's own first-run.
 */

const ROOT = new URL("..", import.meta.url).pathname;
const src = (path: string) => readFileSync(join(ROOT, path), "utf8");

describe("what the Playbook's loading boundary draws (playbookEntryFrame)", () => {
  it("no setups: the first-run", () => {
    assert.equal(playbookEntryFrame({ setups: false, pathname: "/app/playbook" }), "first-run");
  });

  it("setups: the library's own header", () => {
    assert.equal(playbookEntryFrame({ setups: true, pathname: "/app/playbook" }), "library");
  });

  it("not known: neutral", () => {
    assert.equal(playbookEntryFrame({ setups: null, pathname: "/app/playbook" }), "neutral");
  });

  it("leaves a setup, a new setup and an edit form as they were, whatever the hint", () => {
    for (const pathname of ["/app/playbook/new", "/app/playbook/abc", "/app/playbook/abc/edit"]) {
      for (const setups of [true, false, null]) assert.equal(playbookEntryFrame({ setups, pathname }), "other", `${pathname} ${setups}`);
    }
  });

  it("decides from setups only — never from accounts", () => {
    const tag = presenceTag("trader-a");
    const noAccountsButSetups = serializePresence({ tag, accounts: false, finance: false, setups: true, financeWrites: 0 });
    assert.equal(playbookEntryFrame({ setups: presenceFor(parsePresence(noAccountsButSetups), tag).setups, pathname: "/app/playbook" }), "library");
    const accountsButNoSetups = serializePresence({ tag, accounts: true, finance: true, setups: false, financeWrites: 0 });
    assert.equal(playbookEntryFrame({ setups: presenceFor(parsePresence(accountsButNoSetups), tag).setups, pathname: "/app/playbook" }), "first-run");
    assert.doesNotMatch(src("components/app/PlaybookEntryLoading.tsx") + src("app/app/playbook/playbook-loading.ts"), /known\.accounts|accounts:/);
  });

  it("uses only the signed-in trader's own hint", () => {
    const hintOfA = serializePresence({ tag: presenceTag("trader-a"), accounts: true, finance: null, setups: false, financeWrites: 0 });
    const frame = (sessionTag: string | null) => playbookEntryFrame({ setups: presenceFor(parsePresence(hintOfA), sessionTag).setups, pathname: "/app/playbook" });
    assert.equal(frame(presenceTag("trader-a")), "first-run");
    assert.equal(frame(presenceTag("trader-b")), "neutral");
    assert.equal(frame(null), "neutral");
  });
});

describe("the Playbook loading frames", () => {
  const loading = src("app/app/playbook/loading.tsx");
  const entry = src("components/app/PlaybookEntryLoading.tsx");
  const page = src("app/app/playbook/page.tsx");
  const routeLoading = src("components/app/AppRouteLoading.tsx");
  const actions = src("app/app/playbook/actions.ts");

  it("decides in the browser at the click, from the signed-in trader's hint, reading cookies only", () => {
    assert.match(entry, /const known = presenceFor\(parsePresence\(usePresenceRaw\(presence\)\), sessionTag\);/);
    assert.match(loading, /sessionTag=\{presenceTagFromSessionCookie\(store\.get\(SESSION_COOKIE\)\?\.value\)\}/);
    assert.doesNotMatch(loading, /getSessionUser|getRequestSessionUser|verifySessionCookie|firestore|presence-server/);
  });

  it("no setups — draws the first-run itself, without the mountain", () => {
    assert.match(entry, /<PlaybookFirstRun theme=\{theme\} createHref="\/app\/playbook\/new" \/>/);
    assert.match(page, /<PlaybookFirstRun theme=\{theme\} createHref="\/app\/playbook\/new" \/>/, "the same component and action as the page");
    assert.doesNotMatch(entry, /WorkspaceMountain|WorkspaceBackdrop|WorkspaceLoadingBackdrop/);
  });

  it("setups — draws the Playbook's own header, in its own column, without the mountain (as the page)", () => {
    assert.match(loading, /library=\{\s*<div data-route-loading="Playbook">[\s\S]*?<AppPage className="pb-8">\s*<div className=\{SECTION_WIDTH\}>\s*<PlaybookHeader \/>/);
    assert.doesNotMatch(loading, /WorkspaceLoadingBackdrop/);
    assert.doesNotMatch(page, /WorkspaceBackdrop/);
    assert.match(page, /<AppPage className="pb-8">\s*<div className=\{SECTION_WIDTH\}>[\s\S]*?<PlaybookHeader \/>/, "the page's header is the same component");
    const library = loading.slice(loading.indexOf("library={"), loading.indexOf("other={"));
    assert.doesNotMatch(library, /FilterMenu|SetupCard|Skeleton|grid-cols/, "nothing below the header that depends on the setups");
  });

  it("keeps the setup, new-setup and edit frame — without an account chooser", () => {
    assert.match(loading, /other=\{<PlaybookLoading \/>\}/);
    /* Exactly PlaybookLoading's own body, from its declaration to its closing brace — nothing before or after it. */
    const start = routeLoading.indexOf("export function PlaybookLoading()");
    assert.ok(start >= 0, "PlaybookLoading still exists");
    const end = routeLoading.indexOf("\n}\n", start);
    assert.ok(end > start, "PlaybookLoading's body is found");
    const frame = routeLoading.slice(start, end + 2);
    assert.match(frame, /^export function PlaybookLoading\(\) \{\s*return \(\s*<LoadingRegion label="Playbook"/, "the frame is the Playbook's own");
    assert.match(frame, /<h1[^>]*>\s*Playbook\s*<\/h1>/, "its heading");
    assert.doesNotMatch(frame, /h-14 w-60|account/i, "the Playbook is the trader's own");
  });

  it("is told by the page and its actions what is true, from reads and writes that already happen", () => {
    assert.match(page, /<PresenceStamp tag=\{presenceTag\(user\.uid\)\} setups=\{false\} \/>\s*<PlaybookFirstRunScreen/);
    assert.match(page, /<PresenceStamp tag=\{presenceTag\(user\.uid\)\} setups \/>/);
    assert.equal(page.match(/listSetups\(/g)?.length, 1, "no new read");
    assert.match(actions, /setupId = await createSetup\([\s\S]*?await markPresence\(uid, \{ setups: true \}\);/);
    assert.match(actions, /await deleteSetup\(uid, setupId\);\s*\/\*[^*]*\*\/\s*await markPresence\(uid, \{ setups: null \}\);/);
  });
});
