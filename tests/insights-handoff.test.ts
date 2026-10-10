import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { FOCUS_MAX, readCalendarFocus } from "../lib/calendar-focus.ts";
import { KIND_LABELS, openingQuestion, readAccountScope, readSubject, subjectFromForm } from "../lib/coach-room.ts";
import { insightIdFromRef, insightRef } from "../lib/insights/handoff-ref.ts";

/*
 * Insights hands a finding to Coach and to Calendar by reference only. These are the contracts
 * that keep that safe: references that name exactly one finding, a Coach subject that accepts
 * nothing else, and a Calendar parameter that can only outline real days in the month shown.
 */

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

describe("Insight references", () => {
  it("round-trip every kind of finding id, and refuse anything else", () => {
    for (const id of ["shift.recent:latest:strength", "instrument.symbol:BRK/B:opportunity", "setup.edge:Ab12_-x:strength", "consistency.loss-concentration:worst-two:opportunity"]) {
      const ref = insightRef(id)!;
      assert.match(ref, /^[A-Za-z0-9_-]{1,128}$/u);
      assert.equal(insightIdFromRef(ref), id);
    }
    assert.equal(insightIdFromRef("not/safe"), null);
    assert.equal(insightIdFromRef("x".repeat(129)), null);
    assert.equal(insightRef("é"), null);
  });
});

describe("Coach accepts an Insight as a reference, never as content", () => {
  it("reads only safe ids for scope and ref", () => {
    assert.deepEqual(readSubject({ kind: "insight", scope: "account-abc", ref: "c2hpZnQ" }), { kind: "insight", scope: "account-abc", ref: "c2hpZnQ" });
    assert.equal(readSubject({ kind: "insight", scope: "../x", ref: "c2hpZnQ" }), null);
    assert.equal(readSubject({ kind: "insight", scope: "all" }), null);
    const form = new Map([["kind", "insight"], ["scope", "all"], ["ref", "abc"], ["title", "ignored"]]);
    assert.deepEqual(subjectFromForm({ get: (n: string) => form.get(n) ?? null }), { kind: "insight", scope: "all", ref: "abc" });
  });

  it("names the conversation, opens with a written question, and keeps the account scope", () => {
    assert.equal(KIND_LABELS.insight, "Insight");
    for (const coach of ["male", "female"] as const) assert.match(openingQuestion(coach, { kind: "insight", scope: "all", ref: "abc" })!, /Insight/u);
    assert.deepEqual(readAccountScope({ kind: "account", basis: "insight", account: { id: "a1", name: "Main" } }), { kind: "account", basis: "insight", account: { id: "a1", name: "Main" } });
  });

  it("resolves through the handoff layer from the stored report, with no model and no recomputation", () => {
    const handoff = read("lib/insights/coach-handoff.ts");
    assert.match(handoff, /readStoredInsights\(/u);
    assert.doesNotMatch(handoff, /from "@\/lib\/insights\/(interpret|provider|orchestrator|model|reservation)"|runInsights\(|listTrades\(|loadInsights\(/u);
    assert.match(read("lib/firestore/coach-context.ts"), /case "insight":(?:\s*case "[a-z-]+":)*\s*\{\s*const context = await resolveHandoff\(uid, subject\)/u);
    assert.match(read("lib/firestore/coach-conversations.ts"), /case "insight":\s*query = query\.where\("subject\.scope", "==", subject\.scope\)\.where\("subject\.ref", "==", subject\.ref\)/u);
  });
});

describe("Calendar focus", () => {
  it("outlines only real days inside the month shown, at most FOCUS_MAX", () => {
    assert.deepEqual(readCalendarFocus({ focus: "2026-10-06,2026-10-05,2026-09-30,2026-10-32,nope,2026-10-06" }, "2026-10").days, ["2026-10-06", "2026-10-05"]);
    const many = Array.from({ length: 20 }, (_, i) => `2026-10-${String(i + 1).padStart(2, "0")}`).join(",");
    assert.equal(readCalendarFocus({ focus: many }, "2026-10").days.length, FOCUS_MAX);
    assert.deepEqual(readCalendarFocus({}, "2026-10"), { days: [], back: null });
  });

  it("offers a way back only to a well-formed Insight address", () => {
    assert.equal(readCalendarFocus({ focus: "2026-10-06", insights: "all", insight: "c2hpZnQ" }, "2026-10").back, "/app/insights?account=all&insight=c2hpZnQ");
    assert.equal(readCalendarFocus({ focus: "2026-10-06", insights: "javascript:x", insight: "c2hpZnQ" }, "2026-10").back, null);
    assert.equal(readCalendarFocus({ insights: "all", insight: "c2hpZnQ" }, "2026-10").back, null);
  });
});
