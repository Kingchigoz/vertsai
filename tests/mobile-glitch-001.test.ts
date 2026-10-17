import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { DEFAULT_THEME, themeAfterSessionSync } from "../lib/theme.ts";

/*
 * MOBILE-GLITCH-001: on King's phone the theme flipped on its own and the mobile menu read as
 * frozen. These pin the fixes that hold whatever the device repro finds.
 */
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

describe("MOBILE-GLITCH-001 theme at session sync", () => {
  it("a failed preference read keeps the browser's current theme", () => {
    assert.equal(themeAfterSessionSync(undefined, "light"), "light");
    assert.equal(themeAfterSessionSync(undefined, "dark"), "dark");
  });
  it("a failed read with no valid cookie falls to the default", () => {
    assert.equal(themeAfterSessionSync(undefined, null), DEFAULT_THEME);
  });
  it("a successful read still wins over the cookie, so another user's cookie never survives", () => {
    assert.equal(themeAfterSessionSync("dark", "light"), "dark");
    assert.equal(themeAfterSessionSync("light", "dark"), "light");
    assert.equal(themeAfterSessionSync(null, "light"), DEFAULT_THEME, "never chose: default, as before");
  });
  it("the session route no longer writes the default when the read fails", () => {
    const route = read("app/api/auth/session/route.ts");
    assert.doesNotMatch(route, /setThemeCookie\(DEFAULT_THEME\)/u);
    assert.match(route, /catch \{\s*preference = undefined;\s*\}/u);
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
  });
});

describe("MOBILE-GLITCH-001 public site", () => {
  it("opts out of phone browsers' automatic dark mode", () => {
    assert.match(read("app/(marketing)/layout.tsx"), /export const viewport: Viewport = \{\s*colorScheme: "only light",\s*\};/u);
  });
  it("the mobile sheet closes on the tap of every link in it", () => {
    const src = read("components/site/SiteHeader.tsx");
    const start = src.indexOf('className="s-sheet lg:hidden"');
    const sheet = src.slice(start, src.indexOf("</nav>", start));
    const links = sheet.match(/<Link\b/gu)?.length ?? 0;
    assert.ok(links >= 5, `found ${links} links`);
    assert.equal(sheet.match(/<Link onClick=\{closeSheet\}/gu)?.length, links);
    assert.match(src, /function closeSheet\(\) \{\s*setSheetOpen\(false\);\s*\}/u);
  });
  it("the root layout comment states the real default", () => {
    assert.doesNotMatch(read("app/layout.tsx"), /cookie resolves to light/u);
  });
});
