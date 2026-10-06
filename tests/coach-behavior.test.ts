import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { COACHES, RHYTHMS, STYLES, coachById, type CoachProfile, type StyleId } from "../lib/coach.ts";
import { STYLE_GUIDANCE, buildCoachPrompt, sharedWeekdays, systemInstruction } from "../lib/coach-ai.ts";
import type { CoachMessage, Conversation, FactSheet } from "../lib/coach-room.ts";

/*
 * How Coach is told to behave: cadence out of generation, the four communication styles, both
 * coaches, and unambiguous session references. Prompt inspection only; no model is called.
 * All evidence is synthetic.
 */

const at = "2026-10-06T12:00:00.000Z";
const base: CoachProfile = {
  coachId: "male",
  preferredName: "Sam",
  experience: "few-years",
  goal: "profitable",
  focus: ["discipline"],
  style: "direct",
  rhythm: "on-request",
  note: null,
  completedAt: at,
  updatedAt: null,
};

const week: FactSheet = {
  headline: "Synthetic sessions, 28 Sep to 5 Oct, SIM-50K (Evaluation)",
  sections: [
    {
      title: "Day by day",
      rows: [
        { label: "Mon 28 Sep", value: "8 trades, -$410.00", source: "computed" },
        { label: "Wed 30 Sep", value: "7 trades, -$295.00", source: "computed" },
        { label: "Mon 5 Oct", value: "2 trades, +$35.00", source: "computed" },
      ],
    },
  ],
  gaps: [],
};
const conversation: Pick<Conversation, "subject" | "facts" | "factsAt"> = { subject: { kind: "week", accountId: "sim", weekStart: "2026-09-28" }, facts: week, factsAt: at };
const messages: CoachMessage[] = [{ id: "m1", role: "trader", origin: "trader", text: "What's the pattern?", at }];

const system = (profile: Partial<CoachProfile> = {}, facts: Pick<Conversation, "subject" | "facts" | "factsAt"> = conversation) => {
  const p = { ...base, ...profile };
  return systemInstruction(coachById(p.coachId)!, p, facts, []);
};
/** What Vertsai shows: from the evidence header to the end of the evidence. */
const evidenceOf = (text: string) => text.slice(text.indexOf("WHAT VERTSAI SHOWS"), text.search(/\n\n(HOW TO COACH THEM|HOW YOU WORK)/));

describe("1. cadence decides when Coach is offered, never how it answers", () => {
  it("no cadence reaches the model, and every cadence produces the same instructions", () => {
    const prompts = RHYTHMS.map((rhythm) => system({ rhythm: rhythm.id }));
    for (const rhythm of RHYTHMS) {
      for (const prompt of prompts) {
        assert.ok(!prompt.includes(rhythm.clause), rhythm.clause);
        /* Labels are not checked: "Weekly" is also part of the conversation kind "Weekly reflection". */
      }
    }
    assert.doesNotMatch(prompts[0], /check in|cadence|rhythm/i);
    assert.equal(new Set(prompts).size, 1);
  });
});

describe("2–5. the four communication styles", () => {
  const expectations: Record<StyleId, RegExp[]> = {
    supportive: [/Name what they did well in their process/, /Then name the mistake plainly\. Encouraging, never soft or dishonest/, /calm and constructive.*one concrete next action/],
    direct: [/Name the main issue in your first sentence/, /minimal cushioning/, /Say plainly what should change/, /never insulting, aggressive or theatrical/],
    analytical: [/Lead with the evidence/, /what Vertsai shows, the pattern in it, and your interpretation/, /Explain why it matters/, /never present uncertainty as certainty/],
    challenging: [/Question excuses and weak reasoning/, /contradicts what Vertsai shows/, /ask the uncomfortable question/, /Never shame, mock or ridicule, and never claim more certainty/],
  };

  for (const style of STYLES) {
    it(`${style.label}: its own instructions, and no other style's`, () => {
      const prompt = system({ style: style.id });
      assert.match(prompt, new RegExp(`HOW TO COACH THEM: they chose ${style.label}\\. This decides how you say things, never what the facts are\\.`));
      for (const pattern of expectations[style.id]) assert.match(prompt, pattern, `${style.id}: ${pattern}`);
      for (const other of STYLES.filter((s) => s.id !== style.id)) {
        for (const line of STYLE_GUIDANCE[other.id]) assert.ok(!prompt.includes(line), `${style.id} must not carry ${other.id}`);
      }
    });
  }

  it("6. changing style never changes the evidence, the conversation or the rules about figures", () => {
    const prompts = STYLES.map((style) => system({ style: style.id }));
    assert.equal(new Set(prompts.map(evidenceOf)).size, 1);
    for (const prompt of prompts) {
      assert.match(prompt, /- Mon 28 Sep: 8 trades, -\$410\.00/);
      assert.match(prompt, /Only VERTSAI'S FIGURES are totals/);
    }
    const turns = STYLES.map((style) => {
      const built = buildCoachPrompt(coachById("male")!, { ...base, style: style.id }, { ...conversation, messages }, []);
      assert.ok(built.ok);
      return JSON.stringify([built.prompt.turns, built.evidence, built.omittedFactRows]);
    });
    assert.equal(new Set(turns).size, 1);
  });
});

describe("7. Theo and Nora both take the trader's chosen style, and stay themselves", () => {
  for (const coach of COACHES) {
    for (const style of STYLES) {
      it(`${coach.displayName}, ${style.label}`, () => {
        const prompt = system({ coachId: coach.id, style: style.id });
        assert.match(prompt, new RegExp(`^You are ${coach.displayName}, a trading coach\\.`));
        assert.match(prompt, new RegExp(`You stay ${coach.displayName}, with your own voice and belief\\. Their chosen style decides how direct, how probing and how challenging you are; where your usual manner and their style differ, follow their style\\.`));
        for (const line of STYLE_GUIDANCE[style.id]) assert.ok(prompt.includes(line));
      });
    }
  }
});

describe("8–9. sessions are named by the dates Vertsai supplied", () => {
  it("finds weekdays the evidence uses for more than one date", () => {
    assert.deepEqual(sharedWeekdays("Mon 28 Sep ... Wed 30 Sep ... Mon 5 Oct"), ["Mondays: Mon 28 Sep and Mon 5 Oct"]);
    assert.deepEqual(sharedWeekdays("Monday 28 Sep and again Mon 28 Sep"), []);
    assert.deepEqual(sharedWeekdays("Tue 29 Sep, Thu 1 Oct"), []);
  });

  it("8. two Mondays in the evidence: the prompt requires them by date, naming exactly the supplied dates", () => {
    assert.match(system(), /More than one session here falls on the same weekday \(Mondays: Mon 28 Sep and Mon 5 Oct\)\. Always name these by date, never by the weekday alone\./);
  });

  it("a single Monday adds no such note, but the general rule still applies", () => {
    const single: FactSheet = { ...week, sections: [{ title: "Day by day", rows: week.sections[0].rows.slice(0, 2) }] };
    const prompt = system({}, { ...conversation, facts: single });
    assert.doesNotMatch(prompt, /More than one session here falls on the same weekday/);
    assert.match(prompt, /Name a session, day or trade the way Vertsai does above: by its date or time/);
  });

  it("9. Coach is forbidden to invent a date, weekday or session, with or without evidence", () => {
    for (const facts of [conversation, { ...conversation, facts: null }]) {
      const prompt = system({}, facts);
      assert.match(prompt, /Never refer to one by a weekday alone, or as "yesterday" or "last week", unless Vertsai gives exactly that\. Never work out or invent a date, weekday or session that is not above\./);
    }
  });
});
