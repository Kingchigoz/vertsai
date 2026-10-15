import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { DISPLAY_NAME_MAX, checkDisplayName, readDisplayName, tidyDisplayName } from "../lib/display-name.ts";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

describe("the name Vertsai shows a trader by", () => {
  it("tidies spaces before checking", () => {
    assert.equal(tidyDisplayName("  Curious   Trader "), "Curious Trader");
    assert.deepEqual(checkDisplayName("  Curious   Trader "), { ok: true, name: "Curious Trader" });
  });

  it("refuses an empty name, and one made only of spaces", () => {
    assert.deepEqual(checkDisplayName(""), { ok: false, message: "Enter a name." });
    assert.deepEqual(checkDisplayName("    "), { ok: false, message: "Enter a name." });
    assert.deepEqual(checkDisplayName(undefined), { ok: false, message: "Enter a name." });
    assert.deepEqual(checkDisplayName(42), { ok: false, message: "Enter a name." });
  });

  it("allows exactly 60 characters and refuses 61", () => {
    assert.equal(DISPLAY_NAME_MAX, 60);
    assert.equal(checkDisplayName("a".repeat(60)).ok, true);
    assert.deepEqual(checkDisplayName("a".repeat(61)), { ok: false, message: "Keep it to 60 characters." });
  });

  it("reads a bad stored value as no name, so the sign-in name is used", () => {
    assert.equal(readDisplayName(undefined), null);
    assert.equal(readDisplayName(""), null);
    assert.equal(readDisplayName("a".repeat(61)), null);
    assert.equal(readDisplayName(" Nora  Lee "), "Nora Lee");
  });

  it("is saved only for the signed-in trader, through the same rules", () => {
    const actions = read("app/app/settings/actions.ts");
    const block = actions.slice(actions.indexOf("export async function saveDisplayNameAction"));
    assert.match(block, /const uid = await requireUid\(\);/);
    assert.match(block, /checkDisplayName\(formData\.get\("name"\)\)/);
    assert.match(block, /setDisplayNamePreference\(uid, check\.name\)/);
    assert.doesNotMatch(block, /formData\.get\("uid"\)/);
  });

  it("is what Settings and Home show, falling back to the sign-in name", () => {
    assert.match(read("app/app/settings/page.tsx"), /const name = displayName \?\? user\?\.name \?\? null;/);
    assert.match(read("app/app/(home)/page.tsx"), /\(displayName \?\? user\.name\)/);
  });
});
