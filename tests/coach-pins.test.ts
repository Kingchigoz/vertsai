import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { PINNED_MAX, readConversation, readConversationSummary } from "../lib/coach-room.ts";

/*
 * Pinning is conversation metadata for the history's presentation. It never reaches the
 * language model, App Check or anything the coach is given.
 */

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const body = (source: string, name: string) => {
  const start = source.indexOf(`export async function ${name}(`);
  assert.ok(start >= 0, name);
  const end = source.indexOf("\n}\n", start);
  return source.slice(start, end);
};

describe("pinning a conversation", () => {
  it("allows three at a time", () => {
    assert.equal(PINNED_MAX, 3);
  });

  it("is read from the conversation, and only `pinned: true` counts", () => {
    const base = { coachId: "male", subject: { kind: "open" }, title: "T", createdAt: "2026-10-01T00:00:00.000Z", updatedAt: "2026-10-02T00:00:00.000Z" };
    assert.equal(readConversationSummary("a", base)?.pinnedAt, null);
    assert.equal(readConversationSummary("a", { ...base, pinned: false, pinnedAt: null })?.pinnedAt, null);
    assert.equal(readConversationSummary("a", { ...base, pinned: true, pinnedAt: "2026-10-03T00:00:00.000Z" })?.pinnedAt, "2026-10-03T00:00:00.000Z");
    assert.equal(readConversationSummary("a", { ...base, pinned: true, pinnedAt: "nonsense" })?.pinnedAt, base.updatedAt, "a pin without a readable time still counts");
    assert.equal(readConversationSummary("a", { ...base, pinned: "yes", pinnedAt: "2026-10-03T00:00:00.000Z" })?.pinnedAt, null);
    assert.equal(readConversation("a", { ...base, pinned: true, pinnedAt: "2026-10-03T00:00:00.000Z" })?.pinnedAt, "2026-10-03T00:00:00.000Z");
  });

  it("never reaches the model, App Check or the reply path", () => {
    const action = body(read("app/app/ai-coach/conversation-actions.ts"), "pinConversationAction");
    for (const forbidden of ["runCoachReply", "dispatchCoachPrompt", "verifyCoachAppCheck", "appCheck", "replyDeps", "countReply", "reserveReply"]) {
      assert.ok(!action.includes(forbidden), `the pin action does not touch ${forbidden}`);
    }
    assert.match(action, /requireTrader\(\)/, "the trader comes from the verified session");
    assert.match(action, /setConversationPinned\(uid, conversationId, pinned\)/);

    for (const path of ["components/app/coach/room/ConversationList.tsx", "components/app/coach/room/ConversationView.tsx"]) {
      const source = read(path);
      const pinCode = path.endsWith("ConversationView.tsx") ? source.slice(source.indexOf("function PinConversation("), source.indexOf("function DeleteConversation(")) : source;
      assert.ok(!pinCode.includes("coachAppCheckToken"), `${path}: pinning mints no App Check token`);
      assert.ok(!pinCode.includes("sendMessageAction") && !pinCode.includes("requestReplyAction"), `${path}: pinning asks for no reply`);
    }
  });

  it("is never part of what the coach is given", () => {
    for (const path of ["lib/coach-ai.ts", "lib/coach-reply.ts"]) {
      assert.ok(!/pinned|pinnedAt/u.test(read(path)), `${path} does not mention pins`);
    }
  });

  it("is written beside the activity time, never to it", () => {
    const repository = read("lib/firestore/coach-conversations.ts");
    const pin = repository.slice(repository.indexOf("export async function setConversationPinned("), repository.indexOf("/**\n * Adds messages"));
    assert.ok(!pin.includes("updatedAt"), "pinning does not move the conversation in time");
  });
});
