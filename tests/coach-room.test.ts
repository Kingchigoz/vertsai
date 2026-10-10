import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { FOCUS_AREAS } from "../lib/coach.ts";
import {
  ACTIVE_COMMITMENTS_MAX,
  COMMITMENT_MAX,
  CONVERSATION_KINDS,
  MESSAGE_MAX,
  awaitingReply,
  factSheetText,
  greeting,
  openingQuestion,
  previewOf,
  readCommitment,
  readCommitmentText,
  readConversation,
  readConversationSummary,
  readFactSheet,
  readMessageText,
  readSubject,
  subjectFromForm,
  titleFromText,
  weekStartOf,
  type CoachMessage,
  type Subject,
} from "../lib/coach-room.ts";

const at = "2026-10-04T12:00:00.000Z";
const message = (role: "trader" | "coach", text: string, origin = role === "trader" ? "trader" : "model"): CoachMessage =>
  ({ id: `${role}-${text.length}`, role, origin, text, at }) as CoachMessage;

describe("what a conversation is about", () => {
  it("reads exactly the eight kinds of subject, and nothing else", () => {
    assert.deepEqual([...CONVERSATION_KINDS], ["open", "trade", "day", "week", "focus", "prepare", "insight", "development"]);
    /* A development focus handed over from Development: its id and the evidence revision, nothing else. */
    assert.deepEqual(readSubject({ kind: "development", focusId: "f_1", stamp: "e3" }), { kind: "development", focusId: "f_1", stamp: "e3" });
    assert.equal(readSubject({ kind: "development", focusId: "../f", stamp: "e3" }), null);
    assert.equal(readSubject({ kind: "development", focusId: "f_1", stamp: "3" }), null);
    assert.equal(readSubject({ kind: "development", focusId: "f_1" }), null);
    /* An Insight handed over from Insights: a reference only (lib/firestore/coach-handoff). */
    assert.deepEqual(readSubject({ kind: "insight", scope: "all", ref: "abc_123" }), { kind: "insight", scope: "all", ref: "abc_123" });
    assert.deepEqual(readSubject({ kind: "open" }), { kind: "open" });
    assert.deepEqual(readSubject({ kind: "trade", tradeId: "abc_123" }), { kind: "trade", tradeId: "abc_123" });
    assert.deepEqual(readSubject({ kind: "day", accountId: "acc1", tradingDay: "2026-09-29" }), { kind: "day", accountId: "acc1", tradingDay: "2026-09-29" });
    assert.deepEqual(readSubject({ kind: "focus", focus: "exits" }), { kind: "focus", focus: "exits" });
    assert.equal(readSubject({ kind: "chat" }), null);
    assert.equal(readSubject(null), null);
    assert.equal(readSubject("open"), null);
  });

  it("refuses ids that could address another path, and dates that are not dates", () => {
    assert.equal(readSubject({ kind: "trade", tradeId: "../users/other" }), null);
    assert.equal(readSubject({ kind: "trade", tradeId: "a/b" }), null);
    assert.equal(readSubject({ kind: "trade", tradeId: "" }), null);
    assert.equal(readSubject({ kind: "day", accountId: "acc1", tradingDay: "2026-02-30" }), null);
    assert.equal(readSubject({ kind: "day", accountId: "acc1", tradingDay: "yesterday" }), null);
    assert.equal(readSubject({ kind: "focus", focus: "toString" }), null);
  });

  it("accepts a week only by its Monday", () => {
    assert.equal(weekStartOf("2026-10-01"), "2026-09-28");
    assert.equal(weekStartOf("2026-09-28"), "2026-09-28");
    assert.equal(weekStartOf("2026-10-04"), "2026-09-28", "Sunday belongs to the week that began on Monday");
    assert.ok(readSubject({ kind: "week", accountId: "a", weekStart: "2026-09-28" }));
    assert.equal(readSubject({ kind: "week", accountId: "a", weekStart: "2026-09-29" }), null);
  });

  it("reads a subject from a posted form, field by field", () => {
    const form = new FormData();
    form.set("kind", "day");
    form.set("accountId", "acc1");
    form.set("tradingDay", "2026-09-21");
    form.set("tradeId", "ignored");
    assert.deepEqual(subjectFromForm(form), { kind: "day", accountId: "acc1", tradingDay: "2026-09-21" });
  });
});

describe("what the trader writes", () => {
  it("keeps line breaks, trims, and refuses empty, oversized and control text", () => {
    assert.deepEqual(readMessageText("  first\r\nsecond  "), { ok: true, text: "first\nsecond" });
    assert.equal(readMessageText("   ").ok, false);
    assert.equal(readMessageText(42).ok, false);
    assert.equal(readMessageText("a\u0000b").ok, false);
    assert.equal(readMessageText("x".repeat(MESSAGE_MAX)).ok, true);
    assert.equal(readMessageText("x".repeat(MESSAGE_MAX + 1)).ok, false);
  });

  it("titles an open conversation by the trader's first words, cut at a word", () => {
    assert.equal(titleFromText("Why do I exit early?"), "Why do I exit early?");
    const long = "Why do I keep cutting winners short when I'm on an evaluation account and the market keeps going";
    const title = titleFromText(long);
    assert.ok(title.endsWith("…"));
    assert.ok([...title].length <= 61);
    assert.ok(long.startsWith(title.slice(0, -1)));
  });

  it("previews the last thing said on one line", () => {
    assert.equal(previewOf([message("trader", "one"), message("coach", "two\n\nthree")]), "two three");
    assert.equal(previewOf([]), "");
    assert.ok([...previewOf([message("coach", "word ".repeat(80))])].length <= 120);
  });

  it("knows a conversation is waiting on the coach only when the trader spoke last", () => {
    assert.equal(awaitingReply([]), false);
    assert.equal(awaitingReply([message("coach", "q", "written")]), false);
    assert.equal(awaitingReply([message("coach", "q", "written"), message("trader", "a")]), true);
    assert.equal(awaitingReply([message("trader", "a"), message("coach", "r")]), false);
  });
});

describe("what the coach says without the model", () => {
  /* Prepared questions ask; they never claim to have read the trader's trading. */
  const ANALYSIS = /\b(your (last|recent) trades? (were|was|show)|win rate|\d+%|I (noticed|analy[sz]ed|can see|looked at)|based on your)\b/i;
  const subjects: Subject[] = [
    { kind: "trade", tradeId: "t1" },
    { kind: "day", accountId: "a", tradingDay: "2026-09-29" },
    { kind: "week", accountId: "a", weekStart: "2026-09-28" },
    ...FOCUS_AREAS.map((area) => ({ kind: "focus", focus: area.id }) as Subject),
    { kind: "prepare" },
  ];

  it("opens every structured conversation with a question, in each coach's own voice", () => {
    for (const coachId of ["male", "female"] as const) {
      for (const subject of subjects) {
        const question = openingQuestion(coachId, subject)!;
        assert.ok(question.endsWith("?"), question);
        assert.doesNotMatch(question, ANALYSIS, question);
        assert.doesNotMatch(question, /—|–/, "no dashes as decoration");
      }
    }
    assert.notEqual(openingQuestion("male", subjects[0]), openingQuestion("female", subjects[0]));
  });

  it("lets the trader speak first in an open conversation", () => {
    assert.equal(openingQuestion("male", { kind: "open" }), null);
    assert.equal(openingQuestion("female", { kind: "open" }), null);
  });

  it("greets by name only, differently the first time", () => {
    for (const coachId of ["male", "female"] as const) {
      assert.match(greeting(coachId, "Ama", false), /Ama/);
      assert.notEqual(greeting(coachId, "Ama", false), greeting(coachId, "Ama", true));
      assert.doesNotMatch(greeting(coachId, "Ama", true), ANALYSIS);
    }
  });
});

describe("a stored conversation, read back", () => {
  const stored = {
    coachId: "female",
    subject: { kind: "trade", tradeId: "t1" },
    title: "GRML short, Tue 29 Sep",
    facts: { headline: "GRML short", sections: [{ title: "The trade", rows: [{ label: "Net result", value: "+$654.60", tone: "gain" }] }], gaps: [] },
    factsAt: at,
    messages: [
      { id: "1", role: "coach", origin: "written", text: "What were you seeing?", at },
      { id: "2", role: "trader", origin: "trader", text: "A breakdown.", at },
    ],
    createdAt: at,
    updatedAt: at,
  };

  it("keeps who said what, and where the coach's words came from", () => {
    const conversation = readConversation("c1", stored)!;
    assert.equal(conversation.coachId, "female");
    assert.deepEqual(conversation.messages.map((m) => [m.role, m.origin]), [["coach", "written"], ["trader", "trader"]]);
    assert.equal(conversation.facts?.sections[0].rows[0].tone, "gain");
  });

  it("drops a message whose author and origin disagree, rather than misattribute it", () => {
    const forged = { ...stored, messages: [{ id: "x", role: "trader", origin: "model", text: "hi", at }, { id: "y", role: "coach", origin: "trader", text: "hi", at }] };
    assert.deepEqual(readConversation("c1", forged)!.messages, []);
  });

  it("refuses a conversation with no coach or no readable subject", () => {
    assert.equal(readConversation("c1", { ...stored, coachId: "robot" }), null);
    assert.equal(readConversation("c1", { ...stored, subject: { kind: "trade", tradeId: "a/b" } }), null);
    assert.equal(readConversationSummary("c1", { ...stored, updatedAt: "never" }), null);
  });

  it("gives the coach the same fact sheet the screen shows, line for line", () => {
    const sheet = readFactSheet(stored.facts)!;
    const text = factSheetText({ ...sheet, gaps: ["This trade hasn't been reviewed in Vertsai yet."] });
    assert.match(text, /^GRML short/);
    assert.match(text, /The trade:\n- Net result: \+\$654\.60/);
    assert.match(text, /Not available:\n- This trade hasn't been reviewed/);
  });
});

describe("commitments", () => {
  it("are the trader's own words, short enough to keep", () => {
    assert.deepEqual(readCommitmentText("  No trades in   the first 15 minutes "), { ok: true, text: "No trades in the first 15 minutes" });
    assert.equal(readCommitmentText("").ok, false);
    assert.equal(readCommitmentText("x".repeat(COMMITMENT_MAX + 1)).ok, false);
    assert.equal(ACTIVE_COMMITMENTS_MAX, 3);
  });

  it("read back only with a known status", () => {
    const base = { text: "Hold winners to target", status: "active", conversationId: "c1", createdAt: at, updatedAt: at };
    assert.equal(readCommitment("k", base)?.status, "active");
    assert.equal(readCommitment("k", { ...base, status: "done" }), null);
    assert.equal(readCommitment("k", { ...base, conversationId: "../x" })?.conversationId, null);
  });
});
