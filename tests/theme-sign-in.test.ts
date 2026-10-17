import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { DEFAULT_THEME, resolveTheme } from "../lib/theme.ts";

/*
 * King's rule (2026-10-14): "dark for anytime they sign in but once they save it it stays that
 * way till they change it". Everyone starts dark; a theme chosen in Settings is kept on the
 * account and used at every later sign-in, on any browser, until they change it.
 */
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

describe("the theme at sign-in", () => {
  it("is dark for anyone who has not chosen, and their own choice once they have", () => {
    assert.equal(DEFAULT_THEME, "dark");
    assert.equal(resolveTheme(undefined, null), "dark");
    assert.equal(resolveTheme(undefined, "light"), "light", "a saved choice on a new browser");
    assert.equal(resolveTheme("light", null), "light", "this browser, after choosing");
  });

  it("is set from the account at every sign-in and forgotten at sign-out", () => {
    const route = read("app/api/auth/session/route.ts");
    assert.match(route, /preference = await getThemePreference\(uid\);[\s\S]*const next = themeAfterSessionSync\(preference\);\s*if \(next\) \{\s*try \{\s*await setThemeCookie\(next\);/u);
    assert.match(route, /await clearSession\(\);\s*await clearThemeCookie\(\);/u, "the next person never inherits it");
  });

  it("is saved only when the trader chooses it in Settings", () => {
    for (const path of ["app/app/settings/actions.ts", "app/api/auth/session/route.ts"]) {
      const src = read(path);
      const saves = src.match(/setThemePreference\(/gu)?.length ?? 0;
      assert.equal(saves, path.includes("settings") ? 1 : 0, path);
    }
    assert.match(read("app/app/settings/actions.ts"), /const theme = readTheme\(formData\.get\("theme"\)\);\s*if \(!theme\) return;\s*await setThemePreference\(uid, theme\);/u);
  });
});
