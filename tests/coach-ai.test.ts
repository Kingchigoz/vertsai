import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";

import { coachById, type CoachProfile } from "../lib/coach.ts";
import * as ai from "../lib/coach-ai.ts";
import type { CoachMessage, Conversation } from "../lib/coach-room.ts";

const { HISTORY_WINDOW, geminiRequest, modelTurns, readGeminiResponse, systemInstruction, tidyReply } = ai;

const profile: CoachProfile = {
  coachId: "female",
  preferredName: "Ama",
  experience: "few-years",
  goal: "funded",
  focus: ["exits", "patience"],
  style: "analytical",
  rhythm: "end-of-day",
  note: "I trade the New York open.",
  completedAt: "2026-10-01T00:00:00.000Z",
  updatedAt: null,
};
const conversation: Pick<Conversation, "subject" | "facts" | "factsAt"> = {
  subject: { kind: "trade", tradeId: "t1" },
  facts: { headline: "GRML short, Tue 29 Sep, MAX50", sections: [{ title: "The trade", rows: [{ label: "Net result", value: "+$654.60" }] }], gaps: ["This trade hasn't been reviewed in Vertsai yet."] },
  factsAt: "2026-10-05T00:13:00.000Z",
};
const msg = (role: "trader" | "coach", text: string, i = 0): CoachMessage => ({ id: `${role}${i}`, role, origin: role === "trader" ? "trader" : "written", text, at: "2026-10-05T00:00:00.000Z" });

describe("what the coach's model is told", () => {
  const system = systemInstruction(coachById("female")!, profile, conversation, [{ text: "Hold winners to target" }]);

  it("is the trader's own coach, working from their own brief", () => {
    assert.match(system, /You are Nora/);
    assert.match(system, /Name: Ama\./);
    assert.match(system, /Wants help with exits and patience\./);
    assert.match(system, /Coaching style they asked for: Analytical\./);
    assert.match(system, /"I trade the New York open\."/);
    assert.match(system, /- Hold winners to target/);
  });

  it("is given Vertsai's facts exactly as the trader sees them, and told they are Vertsai's", () => {
    assert.match(system, /WHAT VERTSAI SHOWS \(computed by Vertsai/);
    assert.match(system, /- Net result: \+\$654\.60/);
    assert.match(system, /This trade hasn't been reviewed in Vertsai yet\./);
  });

  it("is forbidden to compute or invent figures, give signals, or claim to have seen more", () => {
    assert.match(system, /Never calculate, estimate or invent one/);
    assert.match(system, /Do not give trade signals, price predictions/);
    assert.match(system, /Never claim to have seen trades, charts, screenshots or history that are not above/);
    assert.match(system, /Evaluation capital is simulated/);
    assert.match(system, /Never use em dashes/);
  });
});

describe("the conversation as the model reads it", () => {
  it("always starts with the trader, alternates, and keeps only the recent window", () => {
    const turns = modelTurns([msg("coach", "What were you seeing?"), msg("trader", "A breakdown.", 1), msg("trader", "And I was calm.", 2)]);
    assert.deepEqual(turns.map((t) => t.role), ["user", "model", "user"]);
    assert.equal(turns[2].text, "A breakdown.\n\nAnd I was calm.");
    const long = Array.from({ length: HISTORY_WINDOW + 10 }, (_, i) => msg(i % 2 ? "coach" : "trader", `m${i}`, i));
    assert.ok(modelTurns(long).length <= HISTORY_WINDOW + 1);
    assert.equal(modelTurns(long).at(-1)!.text, `m${HISTORY_WINDOW + 9}`);
  });

  it("is sent as a Gemini request with the instructions apart from the turns", () => {
    const body = geminiRequest("system text", [{ role: "user", text: "hi" }]);
    assert.deepEqual(body.systemInstruction, { parts: [{ text: "system text" }] });
    assert.deepEqual(body.contents, [{ role: "user", parts: [{ text: "hi" }] }]);
    assert.ok(body.generationConfig.maxOutputTokens <= 1000);
  });
});

describe("what comes back", () => {
  it("is the reply text, or a plain reason there is none", () => {
    assert.deepEqual(readGeminiResponse({ candidates: [{ content: { parts: [{ text: "What did you plan?" }] }, finishReason: "STOP" }] }), { ok: true, text: "What did you plan?" });
    assert.deepEqual(readGeminiResponse({ promptFeedback: { blockReason: "SAFETY" } }), { ok: false, reason: "blocked" });
    assert.deepEqual(readGeminiResponse({ candidates: [{ finishReason: "SAFETY" }] }), { ok: false, reason: "blocked" });
    assert.deepEqual(readGeminiResponse({ candidates: [] }), { ok: false, reason: "empty" });
    assert.deepEqual(readGeminiResponse("nonsense"), { ok: false, reason: "failed" });
  });

  it("never includes the model's own thinking", () => {
    const result = readGeminiResponse({ candidates: [{ content: { parts: [{ text: "plan…", thought: true }, { text: "Here's my answer." }] } }] });
    assert.deepEqual(result, { ok: true, text: "Here's my answer." });
  });

  it("is held to the house style: no em dashes, no markdown emphasis or headings", () => {
    assert.equal(tidyReply("## Thoughts\nYou held it — **well** done."), "Thoughts\nYou held it, well done.");
  });
});

/* The adapter itself, run against a stand-in fetch: no key and no network involved. */
function provider(env: Record<string, string | undefined>) {
  const exports = {};
  const source = readFileSync(new URL("../lib/coach-provider.ts", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  const modules: Record<string, unknown> = { "server-only": {}, "@/lib/coach-ai": ai };
  runInNewContext(outputText, {
    exports,
    require: (name: string) => {
      assert.ok(name in modules, `unexpected import ${name}`);
      return modules[name];
    },
    process: { env },
    AbortSignal,
    JSON,
    console: { error: () => {} },
  });
  return exports as typeof import("../lib/coach-provider.ts");
}

describe("the model adapter", () => {
  it("does nothing and says so when no key is configured", async () => {
    const p = provider({});
    assert.equal(p.coachModelConfigured(), false);
    let called = false;
    const result = await p.generateCoachReply("s", [{ role: "user", text: "hi" }], (async () => {
      called = true;
      return new Response("{}");
    }) as typeof fetch);
    /* Made inside the sandbox, so compared as plain data. */
    assert.deepEqual({ ...result }, { ok: false, reason: "unconfigured" });
    assert.equal(called, false);
  });

  it("sends the key in a header, never in the address, to the configured model", async () => {
    const p = provider({ GEMINI_API_KEY: "test-key", GEMINI_MODEL: "gemini-test-1" });
    let url = "";
    let headers: Record<string, string> = {};
    const result = await p.generateCoachReply("s", [{ role: "user", text: "hi" }], (async (input: string, init: RequestInit) => {
      url = input;
      headers = init.headers as Record<string, string>;
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "Tell me more." }] } }] }));
    }) as unknown as typeof fetch);
    assert.deepEqual(result, { ok: true, text: "Tell me more." });
    assert.equal(url, "https://generativelanguage.googleapis.com/v1beta/models/gemini-test-1:generateContent");
    assert.equal(headers["x-goog-api-key"], "test-key");
    assert.doesNotMatch(url, /test-key/);
  });

  it("refuses an odd model name and reports a failed request without its body", async () => {
    const p = provider({ GEMINI_API_KEY: "k", GEMINI_MODEL: "../../evil" });
    let url = "";
    const result = await p.generateCoachReply("s", [], (async (input: string) => {
      url = input;
      return new Response("echoed prompt", { status: 500 });
    }) as unknown as typeof fetch);
    assert.match(url, /models\/gemini-2\.5-flash:generateContent$/);
    assert.deepEqual({ ...result }, { ok: false, reason: "failed" });
  });
});
