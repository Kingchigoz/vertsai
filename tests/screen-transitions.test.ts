import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { FIRST_RUN_SCREENS, parseFirstRunPlayed, serializeFirstRunPlayed } from "../lib/first-run.ts";

/*
 * King (2026-10-14): "we doing high end apps". A visited page comes back instantly and brings
 * itself up to date in the background; an empty screen's example never restarts between its
 * loading copy and its page, and plays once per visit (its last frame afterwards).
 */
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

describe("kept pages", () => {
  it("are kept as long as the refresher believes, and refreshed in the background", () => {
    const config = read("next.config.ts");
    const freshness = read("components/app/RouteFreshness.tsx");
    const seconds = Number(config.match(/staleTimes: \{ dynamic: (\d+) \}/u)?.[1]);
    const kept = Number(freshness.match(/export const KEPT_FOR_MS = ([\d_]+);/u)?.[1].replaceAll("_", ""));
    assert.ok(seconds > 0, "next.config.ts keeps visited pages");
    assert.equal(kept, seconds * 1000, "RouteFreshness and next.config.ts agree on how long a page is kept");
    assert.match(freshness, /router\.refresh\(\);/u);
    assert.match(freshness, /if \(freshness\.current\.consumeOnNavigate\(\)\) router\.refresh\(\);/u, "navigation only refreshes after another tab saves");
    assert.match(read("app/app/layout.tsx"), /<RouteFreshness \/>/u);
  });
});

describe("empty-screen examples", () => {
  it("read and write the played screens, ignoring anything unknown", () => {
    assert.deepEqual(parseFirstRunPlayed(undefined), []);
    assert.deepEqual(parseFirstRunPlayed("calendar.nonsense.home.calendar"), ["calendar", "home"]);
    assert.equal(serializeFirstRunPlayed(["finance", "calendar", "finance"]), "calendar.finance");
    assert.deepEqual(parseFirstRunPlayed(serializeFirstRunPlayed(FIRST_RUN_SCREENS)), [...FIRST_RUN_SCREENS].sort());
  });

  it("each run on the shared clock, so the page never restarts the loading copy's example", () => {
    const screens: Record<string, string> = {
      home: "components/app/home/HomeFirstRun.tsx",
      accounts: "components/app/AccountsFirstRun.tsx",
      trades: "components/app/trades/TradesFirstRun.tsx",
      calendar: "components/app/CalendarFirstRun.tsx",
      finance: "components/app/FinanceFirstRun.tsx",
      playbook: "components/app/PlaybookFirstRun.tsx",
      insights: "components/app/InsightsFirstRun.tsx",
      development: "components/app/DevelopmentFirstRun.tsx",
    };
    assert.deepEqual(Object.keys(screens).sort(), [...FIRST_RUN_SCREENS].sort());
    for (const [screen, path] of Object.entries(screens)) {
      const src = read(path);
      assert.match(src, new RegExp(`<FirstRunMotion screen="${screen}">`, "u"), path);
      assert.doesNotMatch(src, /function useCountUp|performance\.now\(\)/u, `${path} counts on the shared clock`);
    }
  });

  it("are drawn finished once played, from the server's first frame", () => {
    const layout = read("app/app/layout.tsx");
    assert.match(layout, /parseFirstRunPlayed\(jar\.get\(FIRST_RUN_COOKIE\)\?\.value\)/u);
    assert.match(layout, /<FirstRunProvider played=\{firstRunPlayed\}>\s*<PaidAccessGate locked=\{locked\} ended=\{ended\} lock=\{lock\} notice=\{notice\}>\s*\{children\}\s*<\/PaidAccessGate>\s*<\/FirstRunProvider>/u);
    assert.match(read("components/app/TransitionStyles.tsx"), /\[data-first-run\]\[data-played\] \*[\s\S]*?animation-duration: 0s !important;/u);
    assert.match(layout, /<TransitionStyles \/>/u, "drawn by the app shell, in the server's HTML");
    assert.doesNotMatch(read("app/globals.css"), /data-played|link-pending/u, "globals.css is pinned by a storage checkpoint");
  });

  it("play again after signing out", () => {
    assert.match(read("app/api/auth/session/route.ts"), /await clearThemeCookie\(\);[\s\S]*?\(await cookies\(\)\)\.delete\(FIRST_RUN_COOKIE\);/u);
  });
});
