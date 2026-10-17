import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { DEFAULT_THEME, readTheme, resolveTheme, themeAfterSessionSync, type Theme } from "../lib/theme.ts";

/*
 * MOBILE-GLITCH-001: on King's phone the theme flipped on its own and the mobile menu read as
 * frozen. These pin the fixes that hold whatever the device repro finds.
 */
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

describe("MOBILE-GLITCH-001 theme at session sync", () => {
  it("a failed preference read writes no cookie, so the browser keeps its theme", () => {
    assert.equal(themeAfterSessionSync(undefined), null);
  });
  it("a successful read always writes, so another account's cookie never survives", () => {
    assert.equal(themeAfterSessionSync("light"), "light");
    assert.equal(themeAfterSessionSync("dark"), "dark");
    assert.equal(themeAfterSessionSync(null), DEFAULT_THEME, "never chose: default, as before");
  });
  it("the route skips the write only on a failed read; a failed write still falls back", () => {
    const route = read("app/api/auth/session/route.ts");
    const sync = route.slice(route.indexOf("let preference"), route.indexOf("return NextResponse.json({ ok: true })"));
    assert.match(sync, /try \{\s*preference = await getThemePreference\(uid\);\s*\} catch \{[^}]*preference = undefined;\s*\}/u);
    assert.match(sync, /if \(next\) \{\s*try \{\s*await setThemeCookie\(next\);\s*\} catch \{[\s\S]*await setThemeCookie\(DEFAULT_THEME\);/u);
    assert.equal(sync.match(/getThemePreference\(/gu)?.length, 1, "the read is outside the write's catch");
    assert.ok(sync.indexOf("preference = undefined") < sync.indexOf("if (next)"), "read failure is handled before any write");
  });
});

describe("MOBILE-GLITCH-001 loading screens match the page", () => {
  const loadings = ["accounts", "insights", "playbook", "settings", "trades"].map((s) => `app/app/${s}/loading.tsx`);
  it("every themed loading boundary uses loadingTheme, never the bare cookie", () => {
    for (const p of [...loadings, "components/app/WorkspaceLoadingBackdrop.tsx"]) {
      const src = read(p);
      assert.match(src, /await loadingTheme\(\)/u, p);
      assert.doesNotMatch(src, /THEME_COOKIE|readTheme\(/u, p);
    }
  });
  it("loadingTheme takes the cookie first and then the shell's own precedence", () => {
    const src = read("components/app/workspace-theme.ts");
    assert.match(src, /if \(cookieTheme\) return cookieTheme;[\s\S]*return user \? await workspaceTheme\(user\.uid\) : null;/u);
    assert.match(src, /catch \{\s*return null;\s*\}/u, "a loading frame never throws");
    assert.match(src, /await getRequestSessionUser\(\)/u, "one cached verification per request, shared with the shell");
    assert.doesNotMatch(src, /\bgetSessionUser\b/u);
  });
});

describe("MOBILE-GLITCH-001 public site", () => {
  it("adds no second color-scheme source; site.css already declares the public site dark", () => {
    assert.doesNotMatch(read("app/(marketing)/layout.tsx"), /colorScheme|color-scheme/u);
    assert.match(read("components/site/site.css"), /html:has\(\.site\)\s*\{[^}]*color-scheme: dark/u);
  });
  it("the mobile sheet closes on the tap of every link in it", () => {
    const src = read("components/site/SiteHeader.tsx");
    const start = src.indexOf('className="s-sheet lg:hidden"');
    const sheet = src.slice(start, src.indexOf("</nav>", start));
    const links = sheet.match(/<Link\b/gu)?.length ?? 0;
    assert.ok(links >= 5, `found ${links} links`);
    assert.equal(sheet.match(/<Link onClick=\{closeSheet\}/gu)?.length, links);
    assert.match(src, /function closeSheet\(\) \{\s*setSheetOpen\(false\);\s*\}/u);
    // Closing no longer depends on the pathname changing, which a tap on the current page's
    // link or a hash- or query-only link never does; the scroll lock is released by the
    // sheetOpen effect's cleanup. The 390 browser check of both cases is Theo's retest.
    assert.match(src, /if \(!sheetOpen\) return;\s*const previous = document\.documentElement\.style\.overflow;[\s\S]*return \(\) => \{\s*document\.documentElement\.style\.overflow = previous;/u);
  });
  it("the root layout comment states the real default", () => {
    assert.doesNotMatch(read("app/layout.tsx"), /cookie resolves to light/u);
  });
});

/*
 * King's repro (Oct 16): signed in on mobile, the app opened dark, then turned light by itself
 * while moving between tabs; his stored preference is light. The first render after sign-in
 * must already be light, in the loading frame and in the page, with no later flip.
 */
describe("MOBILE-GLITCH-001 sign-in then first render, stored preference light", () => {
  const stored: Theme = "light";
  // The shell and loadingTheme share this precedence: the cookie, and the stored
  // preference only when no valid cookie is set (app/app/layout.tsx:60-63, workspace-theme.ts).
  const firstRender = (cookie: Theme | null) => resolveTheme(cookie, readTheme(cookie) ? null : stored);

  it("a successful preference read at sign-in writes light, so the first render is light", () => {
    const cookie = themeAfterSessionSync(stored);
    assert.equal(cookie, "light");
    assert.equal(firstRender(cookie), "light");
  });

  it("a failed read at sign-in on a fresh phone writes nothing, so the first render still uses the stored light", () => {
    const cookie = themeAfterSessionSync(undefined);
    assert.equal(cookie, null, "before the fix this wrote dark, which then outranked the stored light");
    assert.equal(firstRender(cookie), "light");
  });

  it("the old behaviour is what produced dark-then-light", () => {
    const oldCookie: Theme = DEFAULT_THEME; // pre-fix: a failed read wrote the default
    assert.equal(firstRender(oldCookie), "dark", "first render dark");
    assert.equal(firstRender(themeAfterSessionSync(stored)), "light", "next successful sync: light, the flip");
  });

  it("the shell and every loading frame use that same precedence", () => {
    assert.match(read("app/app/layout.tsx"), /resolveTheme\(\s*cookieTheme,\s*readTheme\(cookieTheme\) \? null : await getThemePreference\(user\.uid\),?\s*\)/u);
    assert.match(read("components/app/workspace-theme.ts"), /resolveTheme\(cookieTheme, readTheme\(cookieTheme\) \? null : await getThemePreference\(uid\)\)/u);
  });

  it("sign-in awaits the session (and its theme cookie) before navigating into the app", () => {
    assert.match(read("lib/auth/client.ts"), /await establishSession\(credential\);/u);
  });
});
