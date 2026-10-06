import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { COACHES } from "../lib/coach.ts";

/*
 * Whose face the Coach room shows. The trader's current coach decides who a new conversation
 * starts with; an open conversation is always shown with the coach it was had with, on every
 * surface, including the rail the layout draws once and keeps.
 */

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const room = read("components/app/coach/room/CoachRoom.tsx");
const page = read("app/app/ai-coach/(workspace)/conversations/[id]/page.tsx");

describe("the open conversation's coach on every surface", () => {
  it("a conversation page marks the room with its own coach, from the conversation, never the profile", () => {
    assert.match(page, /data-conversation-coach=\{conversation\.coachId\}/);
    assert.match(page, /const coach = coachById\(conversation\.coachId\)!/);
    assert.match(page, /coachName=\{coach\.displayName\}/);
    assert.match(page, /composerPrompt\(coach\.id, conversation\.subject\)/);
    assert.doesNotMatch(page, /coachById\(profile\.coachId\)/);
  });

  it("the rail carries a head for every coach, the trader's own marked current", () => {
    assert.match(room, /<div data-coach-room/);
    assert.match(room, /COACHES\.map\(\(c\) => \(\s*<RailHead key=\{c\.id\} coach=\{c\} current=\{c\.id === coach\.id\} \/>/);
    assert.match(room, /data-rail-coach=\{coach\.id\} data-current=\{current \? "" : undefined\}/);
    assert.doesNotMatch(room, /aria-label=\{`\$\{coach\.displayName\}, your coach`\}/, "the rail is not labelled with the profile coach");
  });

  it("shows the current coach by default and the open conversation's coach while one is open", () => {
    /* The rules, in order: equal specificity, so the last that matches wins. */
    const rules = [
      "[data-coach-room] [data-rail-coach]:not([data-current]) { display: none; }",
      "[data-coach-room]:has([data-conversation-coach]) [data-rail-coach] { display: none; }",
      ...COACHES.map((c) => `[data-coach-room]:has([data-conversation-coach="${c.id}"]) [data-rail-coach="${c.id}"] { display: flex; }`),
    ];
    assert.match(room, /const ROOM_IDENTITY = \[/);
    for (const rule of rules.slice(0, 2)) assert.ok(room.includes(rule), rule);
    assert.match(room, /\[data-coach-room\]:has\(\[data-conversation-coach="\$\{c\.id\}"\]\) \[data-rail-coach="\$\{c\.id\}"\] \{ display: flex; \}/);

    /* The same cascade, evaluated: which head is visible for each room state. */
    const visible = (current: string, open: string | null) =>
      COACHES.map((c) => c.id).filter((id) => {
        let shown = true;
        if (id !== current) shown = false;
        if (open !== null) shown = false;
        if (open === id) shown = true;
        return shown;
      });
    for (const profile of COACHES) {
      assert.deepEqual(visible(profile.id, null), [profile.id], "no conversation open: the trader's coach");
      for (const conversation of COACHES) {
        assert.deepEqual(visible(profile.id, conversation.id), [conversation.id], `${profile.id} profile, ${conversation.id} conversation`);
      }
    }
  });
});
