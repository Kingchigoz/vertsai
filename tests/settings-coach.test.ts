import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { COACHES, STYLES, readCoachId, readStyle } from "../lib/coach.ts";

/*
 * Changing coach and coaching style from Settings (King, 2026-10-14), without going through Coach.
 * The saves are Coach's own stores; these tests hold them to the same rules Coach's actions keep.
 */
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const actions = read("app/app/settings/actions.ts");
const body = (name: string) => {
  const start = actions.indexOf(`export async function ${name}`);
  assert.ok(start >= 0, name);
  const next = actions.indexOf("\nexport ", start + 10);
  return actions.slice(start, next === -1 ? undefined : next);
};

describe("Settings: coach and style", () => {
  it("accepts only the coaches and styles Vertsai offers", () => {
    for (const c of COACHES) assert.equal(readCoachId(c.id), c.id);
    for (const s of STYLES) assert.equal(readStyle(s.id), s.id);
    for (const bad of ["", "coach", "theo", "Supportive", null, 1, "<script>"]) {
      assert.equal(readCoachId(bad), null);
      assert.equal(readStyle(bad), null);
    }
  });

  it("knows the trader only from the session, and writes only what it changes", () => {
    const coach = body("saveCoachChoiceAction");
    const style = body("saveCoachStyleAction");
    for (const [name, src] of [["coach", coach], ["style", style]] as const) {
      assert.match(src, /const uid = await requireUid\(\);/u, `${name}: session, never a submitted uid`);
      assert.doesNotMatch(src, /formData\.get\("uid"\)|userId/u, name);
      assert.match(src, /if \(!profile\.coachId/u, `${name}: only for a trader who already has a coach`);
      assert.doesNotMatch(src, /coach-model|generative|gemini|redirect\(/iu, `${name}: no model, and it stays on Settings`);
    }
    assert.match(coach, /readCoachId\(formData\.get\("coach"\)\)/u);
    assert.match(coach, /await chooseCoach\(uid, coachId\);/u);
    assert.match(style, /readStyle\(formData\.get\("style"\)\)/u);
    assert.match(style, /await saveCoachProfile\(uid, \{ style \}\);/u, "the style alone: rhythm, note and every other answer stay");
  });

  it("is chosen in place on Settings, and never sends the trader to Coach to change it", () => {
    const screen = read("app/app/settings/settings-screen.tsx");
    assert.match(screen, /<form action=\{saveCoachChoiceAction\}/u);
    assert.match(screen, /<form action=\{saveCoachStyleAction\}/u);
    assert.doesNotMatch(screen, /href="\/app\/ai-coach\/coach"|ai-coach\/setup\?stage=rhythm/u);
    /* A trader with no coach yet still sets one up in Coach. */
    assert.match(screen, /href="\/app\/ai-coach\/choose"/u);
  });
});
